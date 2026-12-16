using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services.Tenancy;

namespace SeatMap.Api.Services.Reservations;

// One short-lived task per pending reservation. Success, cancellation or expiry removes
// the encrypted payload. A failed process leaves a finite lease for the next worker.
public sealed class ConfirmationMail
{
    public int ReservationId { get; set; }
    public string ProtectedToken { get; set; } = "";
    public DateTime DueUtc { get; set; }
    public int Attempts { get; set; }
}

public sealed class ConfirmationOutbox(
    AppDbContext db, TenantBrandingService branding, IReservationBookingNotifications notifications,
    IDataProtectionProvider protection, TimeProvider clock, ILogger<ConfirmationOutbox> logger)
{
    private static readonly int[] DelaySeconds = [30, 60, 120, 300, 600, 900];

    private IDataProtector For(Reservation reservation) => protection.CreateProtector(
        "SeatMap.BookingConfirmation.v1", branding.TenantId, reservation.Id.ToString(),
        reservation.Email ?? "", reservation.EmailConfirmationTokenHash ?? "");

    public async Task EnqueueAsync(Reservation reservation, string token)
    {
        if (db.Database.CurrentTransaction == null || reservation.Id <= 0)
            throw new InvalidOperationException("Enqueue during booking persistence.");
        var task = new ConfirmationMail
        {
            ReservationId = reservation.Id,
            ProtectedToken = For(reservation).Protect(token),
            DueUtc = clock.GetUtcNow().UtcDateTime
        };
        db.ConfirmationMails.Add(task);
        await db.SaveChangesAsync();
        db.Entry(task).State = EntityState.Detached;
    }

    public async Task DeliverDueAsync(CancellationToken ct)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var ids = await db.ConfirmationMails.AsNoTracking().Where(x => x.DueUtc <= now)
            .OrderBy(x => x.DueUtc).ThenBy(x => x.ReservationId)
            .Select(x => x.ReservationId).Take(20).ToListAsync(ct);
        foreach (var id in ids)
        {
            ct.ThrowIfCancellationRequested();
            await DeliverAsync(id, ct);
        }
    }

    public async Task<bool> DeliverAsync(int id, CancellationToken ct = default)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var rows = db.ConfirmationMails.Where(x => x.ReservationId == id);
        var task = await rows.AsNoTracking().SingleOrDefaultAsync(x => x.DueUtc <= now, ct);
        if (task == null) return false;
        // The original attempt count is the compare-and-swap fence. Never re-read and
        // accidentally adopt a newer worker's lease after a process pause.
        var previous = task.Attempts;
        var claimed = await rows.Where(x => x.Attempts == previous && x.DueUtc <= now)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(x => x.DueUtc, now.AddMinutes(2))
                .SetProperty(x => x.Attempts, previous + 1), ct);
        if (claimed == 0) return false;
        var attempt = previous + 1;
        var lease = rows.Where(x => x.Attempts == attempt);
        var reservation = await db.Reservations.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id, ct);
        if (reservation == null || reservation.Status != "AwaitingEmailConfirmation" ||
            reservation.EmailConfirmedAtUtc != null || reservation.EmailConfirmationExpiresAtUtc is not { } expires ||
            expires <= now || !branding.NotificationsEnabled ||
            ReservationTimeRules.IsPast(reservation.ReservedDate, reservation.ReservedTime,
                ReservationTimeRules.GetRestaurantNow(await branding.GetAsync(), clock)))
        {
            await lease.ExecuteDeleteAsync(ct);
            return false;
        }

        try
        {
            var token = For(reservation).Unprotect(task.ProtectedToken);
            var hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
            if (!hash.Equals(reservation.EmailConfirmationTokenHash, StringComparison.OrdinalIgnoreCase))
                throw new CryptographicException("Confirmation no longer matches.");
            await notifications.SendConfirmationAsync(reservation, token);
        }
        catch (Exception error) when (!ct.IsCancellationRequested)
        {
            if (attempt > DelaySeconds.Length)
            {
                logger.LogError("Booking email exhausted. Tenant={Tenant}, Reservation={Id}, Error={Error}",
                    branding.TenantId, id, error.GetType().Name);
                await using var transaction = await db.Database.BeginTransactionAsync(ct);
                if (await lease.ExecuteDeleteAsync(ct) == 1)
                {
                    db.AuditLogs.Add(new AuditLog
                    {
                        AdminName = "System", Action = "confirmation-mail-exhausted",
                        Entity = "Reservation", EntityId = id.ToString(),
                        AfterJson = System.Text.Json.JsonSerializer.Serialize(new { attempts = attempt }),
                        CreatedAtUtc = clock.GetUtcNow().UtcDateTime
                    });
                    await db.SaveChangesAsync(ct);
                }
                await transaction.CommitAsync(ct);
            }
            else
            {
                var due = now.AddSeconds(DelaySeconds[attempt - 1]);
                await lease.ExecuteUpdateAsync(s => s.SetProperty(x => x.DueUtc, due), ct);
                logger.LogWarning("Booking email pending. Tenant={Tenant}, Reservation={Id}, Attempt={Attempt}, Error={Error}",
                    branding.TenantId, id, attempt, error.GetType().Name);
            }
            return false;
        }

        await lease.ExecuteDeleteAsync(ct);
        return true;
    }
}

public sealed class ConfirmationMailWorker(IServiceScopeFactory scopes, IOptions<TenantResolutionOptions> options,
    ILogger<ConfirmationMailWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(15));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            var tenants = options.Value.Tenants.Where(x => x.RunsConfirmationWorker);
            await Parallel.ForEachAsync(tenants, new ParallelOptions
            {
                MaxDegreeOfParallelism = 4, CancellationToken = stoppingToken
            }, async (tenant, ct) =>
            {
                try
                {
                    await using var scope = scopes.CreateAsyncScope();
                    scope.ServiceProvider.GetRequiredService<CurrentTenant>().Resolve(tenant);
                    await scope.ServiceProvider.GetRequiredService<ConfirmationOutbox>().DeliverDueAsync(ct);
                }
                catch (Exception error) when (!ct.IsCancellationRequested)
                {
                    logger.LogError(error, "Confirmation outbox failed for tenant {Tenant}", tenant.Id);
                }
            });
        }
    }
}
