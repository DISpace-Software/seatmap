using System.Globalization;
using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Tenancy;

namespace SeatMap.Api.Application.Pickup;

// The job holds a reference and an attempt counter only. UpdatedAtUtc is its
// next eligible delivery time (or a finite worker lease after a crash).
public sealed class PickupConfirmationOutbox(AppDbContext db, TimeProvider time, TenantBrandingService branding,
    EmailService mail, ILogger<PickupConfirmationOutbox> logger)
{
    private const string Prefix = "pickup:acceptance-mail:v1:";
    private static readonly int[] RetrySeconds = [15, 30, 60, 120, 240];
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    internal static AppSetting NewTask(Guid id, DateTime now) =>
        new() { Key = Prefix + id.ToString("N"), Value = "0", UpdatedAtUtc = now };

    internal static Task CancelAsync(AppDbContext context, Guid id, CancellationToken ct)
    {
        var key = Prefix + id.ToString("N");
        return context.AppSettings.Where(x => x.Key == key).ExecuteDeleteAsync(ct);
    }

    public async Task DeliverDueAsync(CancellationToken ct)
    {
        var now = time.GetUtcNow().UtcDateTime;
        var due = await db.AppSettings.AsNoTracking().Where(x => x.Key.StartsWith(Prefix) && x.UpdatedAtUtc <= now)
            .OrderBy(x => x.UpdatedAtUtc).ThenBy(x => x.Id).Take(20).ToListAsync(ct);
        foreach (var job in due)
        {
            ct.ThrowIfCancellationRequested();
            try { await DeliverAsync(job, ct); }
            catch (Exception error) when (!ct.IsCancellationRequested)
            {
                logger.LogWarning("Pickup mail job {Job} will be rechecked ({Error}).", job.Id, error.GetType().Name);
            }
        }
    }

    private async Task DeliverAsync(AppSetting job, CancellationToken ct)
    {
        var id = Guid.ParseExact(job.Key[Prefix.Length..], "N");
        var now = time.GetUtcNow().UtcDateTime;
        var attempt = int.Parse(job.Value, CultureInfo.InvariantCulture) + 1;
        var token = attempt.ToString(CultureInfo.InvariantCulture);
        var tasks = db.AppSettings.Where(x => x.Id == job.Id && x.Key == job.Key);
        var claimed = await tasks.Where(x => x.Value == job.Value && x.UpdatedAtUtc <= now)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.Value, token)
                .SetProperty(x => x.UpdatedAtUtc, now.AddMinutes(1)), ct);
        if (claimed == 0) return;
        var lease = tasks.Where(x => x.Value == token);
        var activeKey = PickupOrderService.Key(id, "accepted");
        var orders = db.AppSettings.Where(x => x.Key == activeKey);
        var value = await orders.AsNoTracking().Select(x => x.Value).SingleOrDefaultAsync(ct);
        var order = value == null ? null : PickupOrderService.Parse(value);
        if (order is not { EmailStatus: "queued", Receipt.Status: "accepted" or "ready" } ||
            string.IsNullOrWhiteSpace(order.Email) || !order.Receipt.EmailRequested)
        {
            await lease.ExecuteDeleteAsync(ct);
            return;
        }

        // Do not hold the restaurant lock over the network. A stable provider
        // key lets an interrupted attempt safely resume from the same document.
        var brand = await branding.GetAsync();
        var local = TimeZoneInfo.ConvertTime(time.GetUtcNow(), TimeZoneInfo.FindSystemTimeZoneById(brand.TimeZoneId));
        var expired = local.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) != order.Receipt.Date;
        var sent = false;
        if (!expired && branding.NotificationsEnabled && attempt <= RetrySeconds.Length + 1)
        {
            var (subject, html) = Letter(brand, order);
            sent = await mail.TrySendTransactionalAsync(order.Email, subject, html,
                $"pickup-accepted-{branding.TenantId}-{id:N}");
        }
        if (!sent && !expired && attempt <= RetrySeconds.Length)
        {
            var retry = time.GetUtcNow().UtcDateTime.AddSeconds(RetrySeconds[attempt - 1]);
            await lease.ExecuteUpdateAsync(s => s.SetProperty(x => x.UpdatedAtUtc, retry), ct);
            return;
        }

        // Re-read under the same lock as admin actions. Never revert a concurrent
        // transition, resurrect an archived order or overwrite a later lease.
        await using var tx = await PickupWrite.BeginAsync(db, ct);
        if (await lease.ExecuteDeleteAsync(ct) == 1)
        {
            var latest = await orders.AsNoTracking().Select(x => x.Value).SingleOrDefaultAsync(ct);
            if (latest != null && PickupOrderService.Parse(latest) is { EmailStatus: "queued" } current)
            {
                var result = JsonSerializer.Serialize(current with { EmailStatus = sent ? "sent" : "failed" }, Json);
                await orders.ExecuteUpdateAsync(s => s.SetProperty(x => x.Value, result), ct);
            }
            if (!sent) logger.LogWarning("Pickup confirmation unsuccessful. Tenant={Tenant}, Order={Order}",
                branding.TenantId, id);
        }
        await tx.CommitAsync(ct);
    }

    private static (string Subject, string Html) Letter(TenantBrandingSettings brand, StoredPickup order)
    {
        var receipt = order.Receipt;
        string T(string bg, string en, string ru) => order.Language switch { "en" => en, "ru" => ru, _ => bg };
        var title = T("Поръчката ви е приета", "Your pickup order is confirmed", "Ваш заказ принят");
        var collection = T("Вземете от ресторанта", "Collect at the restaurant", "Заберите в ресторане");
        var payment = T("За плащане на място", "Pay at pickup", "К оплате при получении");
        var address = T(brand.AddressBg, brand.AddressEn, brand.AddressRu);
        var amount = (receipt.TotalMinor / 100m).ToString("F2", CultureInfo.InvariantCulture);
        if (order.Language != "en") amount = amount.Replace('.', ',');
        var date = DateOnly.ParseExact(receipt.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        var name = string.Join(' ', brand.Name.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        var subject = $"{name} · {title} #{receipt.Number}";
        // No guest-supplied free text, notes, phone numbers or receipt tokens.
        var html = $"""
            <div style="font:16px/1.5 Arial,sans-serif;background:#f7f3ed;color:#2c2319;padding:24px">
              <div style="max-width:510px;margin:auto;background:#ffffff;padding:26px;border-radius:18px">
                <strong style="color:#805120">{WebUtility.HtmlEncode(name)}</strong>
                <h2>{title}</h2>
                <p style="font-size:21px;font-weight:bold">#{receipt.Number} · {date:dd.MM.yyyy} · {receipt.Time}</p>
                <p>{collection}<br>{WebUtility.HtmlEncode(string.IsNullOrWhiteSpace(address) ? brand.AddressBg : address)}</p>
                <p>{payment} <strong>{amount} €</strong></p>
                <p>{WebUtility.HtmlEncode(brand.Phone)}</p>
              </div>
            </div>
            """;
        return (subject, html);
    }
}

public sealed class PickupConfirmationWorker(IServiceScopeFactory scopes, IOptions<TenantResolutionOptions> tenancy,
    ILogger<PickupConfirmationWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(8));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            var tenants = tenancy.Value.Tenants.Where(x => x.IsActive && x.NotificationsEnabled);
            await Parallel.ForEachAsync(tenants, new ParallelOptions
            {
                CancellationToken = stoppingToken, MaxDegreeOfParallelism = 4
            }, async (tenant, ct) =>
            {
                try
                {
                    await using var scope = scopes.CreateAsyncScope();
                    scope.ServiceProvider.GetRequiredService<CurrentTenant>().Resolve(tenant);
                    await scope.ServiceProvider.GetRequiredService<PickupConfirmationOutbox>().DeliverDueAsync(ct);
                }
                catch (Exception error) when (!ct.IsCancellationRequested)
                {
                    logger.LogWarning("Pickup queue unavailable for {Tenant} ({Error})", tenant.Id, error.GetType().Name);
                }
            });
        }
    }
}
