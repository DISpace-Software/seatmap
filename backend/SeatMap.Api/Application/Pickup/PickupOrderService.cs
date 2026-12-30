using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using static SeatMap.Api.Application.Pickup.PickupProblem;

namespace SeatMap.Api.Application.Pickup;

public sealed partial class PickupOrderService(AppDbContext db, PickupCatalogService catalog, TimeProvider time,
    AuditService audit, PushNotificationService? notifications = null, ILogger<PickupOrderService>? logger = null)
{
    // One versioned document per order in the tenant's existing key/value store.
    // Moving the key and writing the receipt is atomic. Point reads use the unique
    // Key index, and pending summaries don't fetch the documents (or lunch photos).
    private const string Pending = "pickup:order:v1:pending:";
    private const string Active = "pickup:order:v1:active:";
    private const string Closed = "pickup:order:v1:closed:";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    internal static string Key(Guid id, string status) => (status switch
    {
        "pending" => Pending, "accepted" or "ready" => Active, "completed" or "declined" => Closed,
        _ => throw new InvalidOperationException("Unknown order status")
    }) + id.ToString("N");

    private IQueryable<AppSetting> Match(Guid id)
    {
        var suffix = id.ToString("N");
        return db.AppSettings.Where(x => x.Key == Pending + suffix || x.Key == Active + suffix || x.Key == Closed + suffix);
    }

    internal static StoredPickup Parse(string value) =>
        JsonSerializer.Deserialize<StoredPickup>(value, Json) ?? throw new InvalidDataException("Invalid pickup document");

    private static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    private static Guid ReceiptId(string token) =>
        new(SHA256.HashData(Encoding.ASCII.GetBytes("pickup:" + token)).AsSpan(0, 16));

    private static bool IsLunch(PickupItem item) => item.Key.StartsWith("lunch:", StringComparison.Ordinal);

    private static string? OptionalEmail(string? value)
    {
        if (value == null) return null;
        if (value.Any(char.IsControl)) throw Invalid("INVALID_EMAIL");
        var email = value.Trim();
        if (email.Length == 0) return null;
        // Accept a single mailbox only, without display names or recipient lists.
        if (email.Length > 254 || email.Any(char.IsWhiteSpace) ||
            !MailAddress.TryCreate(email, out var mailbox) || mailbox.Address != email ||
            mailbox.User.Length > 64 || mailbox.User.StartsWith('.') || mailbox.User.EndsWith('.') ||
            mailbox.User.Contains("..") || !mailbox.Host.Contains('.') ||
            mailbox.Host.Split('.').Any(part => part.Length is 0 or > 63 || part.StartsWith('-') || part.EndsWith('-') ||
                part.Any(c => !char.IsLetterOrDigit(c) && c != '-')))
            throw Invalid("INVALID_EMAIL");
        return email;
    }

    private static PickupRequest Validate(PickupRequest input)
    {
        var name = input.GuestName?.Trim();
        var phone = input.Phone?.Trim();
        var note = input.Note?.Trim() ?? "";
        var lunch = input.LunchItems ?? [];
        if (input.RequestId == Guid.Empty || !LunchMenu.ValidDate(input.Date) || input.Time?.Length != 5 ||
            name is not { Length: >= 2 and <= 80 } || name.Any(char.IsControl) ||
            phone is not { Length: >= 7 and <= 32 } || phone.Count(char.IsAsciiDigit) is < 7 or > 15 ||
            phone.Any(c => !char.IsAsciiDigit(c) && !" +-.()".Contains(c)) || phone.LastIndexOf('+') > 0 ||
            note.Length > 400 || input.DiscountPercent is not (>= 0 and <= 50) || input.TotalMinor is not >= 0 ||
            input.Items == null || input.Items.Length + lunch.Length is < 1 or > 40 || lunch.Length > 12 ||
            input.Items.Any(x => x == null || x.Key is not { Length: > 0 and <= 20 } || x.Quantity is < 1 or > 20) ||
            lunch.Any(x => x == null || x.Name?.Trim() is not { Length: >= 2 and <= 100 } ||
                           x.Name.Any(char.IsControl) || x.Quantity is < 1 or > 20) ||
            lunch.Select(x => x.Name.Trim()).Distinct(StringComparer.OrdinalIgnoreCase).Count() != lunch.Length ||
            input.Items.Select(x => x.Key).Distinct().Count() != input.Items.Length)
            throw Invalid();

        var email = OptionalEmail(input.Email);
        if (input.Language is not (null or "bg" or "en" or "ru")) throw Invalid("INVALID_LANGUAGE");
        return input with
        {
            GuestName = name, Phone = phone, Note = note,
            Email = email, Language = email == null ? null : input.Language ?? "bg",
            LunchItems = lunch.Select(x => x with { Name = x.Name.Trim() }).ToArray(),
            LunchRevision = lunch.Length > 0 || input.Items.Any(IsLunch) ? input.LunchRevision : null
        };
    }

    private static OrderLine[] Quote(PickupRequest request, PickupCatalog current)
    {
        if (!current.PickupEnabled) throw Conflict("PICKUP_DISABLED");
        if (request.Email != null && !current.EmailConfirmationEnabled) throw Conflict("ORDER_EMAIL_UNAVAILABLE");
        if (current.Date != request.Date || !current.Slots.Contains(request.Time)) throw Conflict("SLOT_UNAVAILABLE");
        if (current.DiscountPercent != request.DiscountPercent) throw Conflict("PRICE_CHANGED");

        var dishes = current.Menu.ToDictionary(x => $"menu:{x.Id}", x => (x.Name, x.PriceMinor));
        var fromList = request.Items.Any(IsLunch);
        var fromPhoto = request.LunchItems is { Length: > 0 };
        if (fromList || fromPhoto)
        {
            // A revision identifies both the prices and the order mode. Never
            // accept a free-text substitute for a reviewed dish, or vice versa.
            if (current.Lunch is not { Revision.Length: > 0 } lunch || lunch.Revision != request.LunchRevision ||
                (fromList && lunch.Dishes.Length == 0) || (fromPhoto && lunch.Dishes.Length > 0))
                throw Conflict("ITEM_UNAVAILABLE");
            if (string.CompareOrdinal(request.Time, current.LunchStart) < 0 ||
                string.CompareOrdinal(request.Time, current.LunchEnd) >= 0) throw Conflict("SLOT_UNAVAILABLE");
            foreach (var dish in lunch.Dishes)
                dishes.Add($"lunch:{dish.Id}", (dish.Name, dish.PriceMinor));
        }

        var lines = new List<OrderLine>();
        foreach (var item in request.Items)
        {
            if (!dishes.TryGetValue(item.Key, out var dish)) throw Conflict("ITEM_UNAVAILABLE");
            if (item.PriceMinor != dish.PriceMinor) throw Conflict("PRICE_CHANGED");
            lines.Add(new(item.Key, dish.Name, dish.PriceMinor, item.Quantity));
        }
        if (request.LunchItems is { Length: > 0 } photoItems)
            lines.AddRange(photoItems.Select((x, i) => new OrderLine($"lunch:{i}", x.Name, null, x.Quantity)));
        return lines.ToArray();
    }

    internal async Task<PickupReceipt> PlaceAsync(PickupRequest input, CancellationToken ct)
    {
        var request = Validate(input);
        // A random guest secret is an idempotency key and a receipt credential.
        // Never put it in a URL, a staff DTO or the stored order.
        var token = request.RequestId.ToString("N");
        var id = ReceiptId(token);
        var fingerprint = Hash(JsonSerializer.Serialize(request, Json));
        PickupReceipt receipt;
        await using (var transaction = await PickupWrite.BeginAsync(db, ct))
        {
            var previous = await Match(id).AsNoTracking().Select(x => x.Value).SingleOrDefaultAsync(ct);
            if (previous != null)
            {
                var saved = Parse(previous);
                if (saved.RequestHash != fingerprint || saved.TokenHash != Hash(token)) throw Conflict("REQUEST_CONFLICT");
                return saved.Receipt;
            }

            receipt = await StoreAsync(request, id, token, fingerprint, null, ct);
            await transaction.CommitAsync(ct);
        }

        await NotifyAsync(receipt);
        return receipt;
    }

    private async Task<PickupReceipt> StoreAsync(PickupRequest request, Guid id, string token, string fingerprint,
        PackingList? group, CancellationToken ct)
    {
        var current = await catalog.GetAsync("bg", true, ct);
        var lines = Quote(request, current);
        var now = time.GetUtcNow().UtcDateTime;
        var receipt = new PickupReceipt(id, "", now, request.Date, request.Time, "pending", lines, current.DiscountPercent)
        {
            EmailRequested = request.Email != null
        };
        if (request.TotalMinor != receipt.TotalMinor) throw Conflict("PRICE_CHANGED");

        await ArchiveClosedAsync(now, ct);
        var row = new AppSetting { Key = Key(id, "pending"), UpdatedAtUtc = now };
        db.AppSettings.Add(row);
        await db.SaveChangesAsync(ct);
        receipt = receipt with { Number = $"P{row.Id:D4}" };
        row.Value = JsonSerializer.Serialize(new StoredPickup(receipt, request.GuestName,
            request.Phone, request.Note!, Hash(token), fingerprint)
        {
            Group = group, Email = request.Email ?? "", Language = request.Language ?? "bg"
        }, Json);
        await db.SaveChangesAsync(ct);
        return receipt;
    }

    private async Task NotifyAsync(PickupReceipt receipt)
    {
        // An unavailable notification service must never turn a committed order into a failed checkout.
        if (notifications != null)
        {
            try { await notifications.NotifyNewPickupAsync(receipt.Number, receipt.Time); }
            catch (Exception ex) { logger?.LogWarning("Pickup notification unavailable ({Type})", ex.GetType().Name); }
        }

    }

    // Clear private fields from old, closed pickup documents on subsequent
    // checkouts. Never touch unresolved orders, even if they are overdue. Keep
    // quantities, unit prices and totals, not free-text lunch names or credentials.
    private async Task ArchiveClosedAsync(DateTime now, CancellationToken ct)
    {
        var cutoff = now.AddDays(-30);
        var expired = await db.AppSettings.Where(x => x.Key.StartsWith(Closed) && x.UpdatedAtUtc < cutoff)
            .OrderBy(x => x.UpdatedAtUtc).Take(20).ToListAsync(ct);
        foreach (var row in expired)
        {
            var saved = Parse(row.Value);
            var receipt = saved.Receipt;
            row.Key = $"pickup:archive:v1:{row.Id}";
            row.Value = JsonSerializer.Serialize(new
            {
                saved.AcceptedAtUtc, saved.ReadyAtUtc, saved.ClosedAtUtc, saved.DeclineReason, GroupSize = saved.Group?.People.Length ?? 0,
                receipt.Number, receipt.CreatedAtUtc, receipt.Date, receipt.Time, receipt.Status,
                receipt.DiscountPercent, receipt.DiscountMinor, receipt.SubtotalMinor, receipt.TotalMinor, receipt.NeedsPricing,
                items = receipt.Items.Select(x => new { x.Key, x.PriceMinor, x.Quantity })
            }, Json);
        }
    }

    internal async Task<PickupReceipt> StatusAsync(Guid? id, string? token, CancellationToken ct)
    {
        if (!Guid.TryParse(token, out var secret) || secret == Guid.Empty) throw Missing();
        var expectedId = ReceiptId(secret.ToString("N"));
        if (id.HasValue && id != expectedId) throw Missing();
        var value = await Match(expectedId).AsNoTracking().Select(x => x.Value).SingleOrDefaultAsync(ct);
        if (value == null) throw Missing();
        var order = Parse(value);
        if (!CryptographicOperations.FixedTimeEquals(Convert.FromHexString(order.TokenHash),
            SHA256.HashData(Encoding.ASCII.GetBytes(secret.ToString("N"))))) throw Missing();
        return order.Receipt;
    }

    internal async Task<object> StaffOrderAsync(Guid id, CancellationToken ct)
    {
        var value = await Match(id).AsNoTracking().Select(x => x.Value).SingleOrDefaultAsync(ct);
        return value == null ? throw Missing() : Parse(value).ForStaff();
    }

    // Both formats carry the scheduled restaurant-local date. Only closed documents
    // have contacts. Never expose a stored document or its credential fields directly.
    private sealed record ArchiveRow(string Number, DateTime CreatedAtUtc, string Date, string Time,
        string Status, OrderLine[] Items, int DiscountMinor, int TotalMinor, bool NeedsPricing,
        DateTime? AcceptedAtUtc, DateTime? ReadyAtUtc, DateTime? ClosedAtUtc, string? DeclineReason, int GroupSize = 0);

    internal async Task<object> HistoryAsync(DateOnly from, DateOnly to, CancellationToken ct)
    {
        if (from == default || to < from || to.DayNumber - from.DayNumber >= 366)
            throw Invalid("INVALID_PERIOD");
        var start = from.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
        var end = to.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
        // CASE guards unrelated AppSettings values (which need not be JSON).
        var rows = db.Database.IsNpgsql()
            ? db.AppSettings.FromSqlInterpolated($"""
                SELECT * FROM "AppSettings" WHERE CASE
                  WHEN "Key" LIKE 'pickup:order:v1:closed:%' THEN "Value"::jsonb->'receipt'->>'date'
                  WHEN "Key" LIKE 'pickup:archive:v1:%' THEN "Value"::jsonb->>'date'
                END BETWEEN {start} AND {end}
                """)
            : db.AppSettings.FromSqlInterpolated($"""
                SELECT * FROM "AppSettings" WHERE CASE
                  WHEN "Key" LIKE 'pickup:order:v1:closed:%' THEN json_extract("Value",'$.receipt.date')
                  WHEN "Key" LIKE 'pickup:archive:v1:%' THEN json_extract("Value",'$.date')
                END BETWEEN {start} AND {end}
                """);
        var cutoff = time.GetUtcNow().UtcDateTime.AddDays(-30);
        var history = new List<object>();
        await foreach (var row in rows.AsNoTracking().AsAsyncEnumerable().WithCancellation(ct))
        {
            if (row.Key.StartsWith(Closed, StringComparison.Ordinal))
            {
                var order = Parse(row.Value);
                var r = order.Receipt;
                if (row.UpdatedAtUtc >= cutoff)
                {
                    history.Add(new {
                        r.Number, r.CreatedAtUtc, r.Date, r.Time, r.Status, r.Items, r.DiscountMinor,
                        r.TotalMinor, r.NeedsPricing, GroupSize = order.Group?.People.Length ?? 0, order.GuestName, order.Phone, order.Email,
                        order.AcceptedAtUtc, order.ReadyAtUtc, order.ClosedAtUtc, order.DeclineReason
                    });
                    continue;
                }
                history.Add(new ArchiveRow(r.Number, r.CreatedAtUtc, r.Date, r.Time, r.Status,
                    r.Items.Select(x => x with { Name = "" }).ToArray(), r.DiscountMinor, r.TotalMinor,
                    r.NeedsPricing, order.AcceptedAtUtc, order.ReadyAtUtc, order.ClosedAtUtc, order.DeclineReason, order.Group?.People.Length ?? 0));
            }
            else
                history.Add(JsonSerializer.Deserialize<ArchiveRow>(row.Value, Json)
                    ?? throw new InvalidDataException("Invalid pickup archive"));
        }
        return history;
    }

    internal async Task<object> QueueAsync(bool summary, CancellationToken ct)
    {
        var rows = db.AppSettings.AsNoTracking();
        if (summary)
        {
            var keys = await rows.Where(x => x.Key.StartsWith(Pending)).OrderBy(x => x.Id)
                .Select(x => x.Key).ToListAsync(ct);
            var pendingIds = new List<Guid>(keys.Count);
            foreach (var key in keys)
                if (Guid.TryParseExact(key.AsSpan(Pending.Length), "N", out var id)) pendingIds.Add(id);
            return new { pending = pendingIds.Count, pendingIds };
        }
        var today = (await catalog.GetSettingsAsync(ct)).Today;
        var since = time.GetUtcNow().UtcDateTime.AddDays(-2);
        var values = await rows.Where(x => x.Key.StartsWith(Pending) || x.Key.StartsWith(Active) ||
                (x.Key.StartsWith(Closed) && x.UpdatedAtUtc >= since))
            .Select(x => x.Value).ToListAsync(ct);
        return values.Select(Parse).Where(x => x.Receipt.Date == today || x.Receipt.Status is not ("completed" or "declined"))
            .OrderBy(x => x.Receipt.Date).ThenBy(x => x.Receipt.Time).ThenBy(x => x.Receipt.CreatedAtUtc)
            .Select(x => x.ForStaff()).ToList();
    }

    private static PickupReceipt Transition(PickupReceipt receipt, PickupUpdate update)
    {
        if (receipt.Status != update.ExpectedStatus || (receipt.Status, update.Status) is not
            (("pending", "accepted" or "declined") or ("accepted", "ready" or "declined") or ("ready", "completed" or "declined")))
            throw Conflict("ORDER_CHANGED");

        var result = receipt with { Status = update.Status };
        if (update.Status != "accepted" || !receipt.NeedsPricing)
        {
            if (update.LunchPrices is { Length: > 0 }) throw Invalid("INVALID_PRICES");
            return result;
        }
        var prices = update.LunchPrices;
        if (!update.ConfirmedByPhone || prices == null || prices.Length != receipt.Items.Count(x => x.PriceMinor == null) ||
            prices.Any(x => x == null || string.IsNullOrEmpty(x.Key) || x.PriceMinor is < 1 or > 100000) ||
            prices.Select(x => x.Key).Distinct().Count() != prices.Length)
            throw Invalid("INVALID_PRICES");

        var lookup = prices.ToDictionary(x => x.Key, x => x.PriceMinor);
        return result with
        {
            Items = receipt.Items.Select(x => x.PriceMinor.HasValue ? x :
                lookup.TryGetValue(x.Key, out var price) ? x with { PriceMinor = price } : throw Invalid("INVALID_PRICES")).ToArray()
        };
    }

    internal async Task<object> UpdateAsync(Guid id, PickupUpdate request, HttpContext http, CancellationToken ct)
    {
        await using var transaction = await PickupWrite.BeginAsync(db, ct);
        var row = await Match(id).SingleOrDefaultAsync(ct) ?? throw Missing();
        var order = Parse(row.Value);
        var receipt = Transition(order.Receipt, request);
        var now = time.GetUtcNow().UtcDateTime;
        if (request.DeclineReason != null && (receipt.Status != "declined" ||
            request.DeclineReason is not ("guest" or "unavailable" or "capacity" or "duplicate" or "other")))
            throw Invalid("INVALID_DECLINE_REASON");
        var saved = order with
        {
            Receipt = receipt,
            AcceptedAtUtc = receipt.Status == "accepted" ? now : order.AcceptedAtUtc,
            ReadyAtUtc = receipt.Status == "ready" ? now : order.ReadyAtUtc,
            ClosedAtUtc = receipt.Status is "completed" or "declined" ? now : null,
            DeclineReason = request.DeclineReason
        };
        if (receipt.Status == "accepted" && receipt.EmailRequested && !string.IsNullOrEmpty(order.Email))
        {
            // AuditService saves both documents in the same transaction. The
            // HTTP response never waits for the email provider.
            db.AppSettings.Add(PickupConfirmationOutbox.NewTask(receipt.Id, now));
            saved = saved with { EmailStatus = "queued" };
        }
        else if (receipt.Status is "declined" or "completed" && order.EmailStatus == "queued")
        {
            await PickupConfirmationOutbox.CancelAsync(db, id, ct);
            saved = saved with { EmailStatus = "cancelled" };
        }
        row.Key = Key(id, receipt.Status);
        row.Value = JsonSerializer.Serialize(saved, Json);
        row.UpdatedAtUtc = now;
        await audit.RecordAsync(http, "pickup-status", "PickupOrder", id.ToString(),
            new { order.Receipt.Status, order.Receipt.TotalMinor },
            new { receipt.Status, receipt.TotalMinor, receipt.DiscountMinor,
                confirmedByPhone = order.Receipt.NeedsPricing && receipt.Status == "accepted" });
        await transaction.CommitAsync(ct);
        return saved.ForStaff();
    }
}
