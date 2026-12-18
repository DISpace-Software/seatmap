using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services;

// Reuse the two isolated SQLite databases and loopback HTTP host in BookingServiceChecks.
internal static class HallCalendarChecks
{
    private static void Check(bool success, string message)
    {
        if (!success) throw new Exception($"Hall calendar: {message}");
    }

    public static async Task RunAsync(HttpClient client, AppDbContext alpha, AppDbContext beta)
    {
        const string calendar = "/api/restaurant-closure";
        const string bookings = "/api/reservations";
        const string block = bookings + "/block";
        foreach (var role in AdminRoleAccess.AllRoles)
            alpha.AdminSessions.Add(new AdminSession
            {
                AdminUser = new AdminUser { Name = role, Email = $"{role}@example.test", Role = role },
                TokenHash = AdminAuthService.HashToken("hall-test-" + role), ExpiresAtUtc = DateTime.UtcNow.AddMinutes(10)
            });
        await alpha.SaveChangesAsync();

        async Task<JsonElement> Send(HttpMethod method, string path, object? body = null, string role = "Owner",
            HttpStatusCode expected = HttpStatusCode.OK, string tenant = "alpha")
        {
            using var request = new HttpRequestMessage(method, path);
            request.Headers.Add("X-Tenant-Id", tenant);
            if (role != "") request.Headers.Add("X-Admin-Token", "hall-test-" + role);
            if (path == bookings) request.Headers.Add("X-SeatMap-Live-Revision", "snapshot");
            if (body != null) request.Content = JsonContent.Create(body);
            using var response = await client.SendAsync(request);
            Check(response.StatusCode == expected, $"{role} {method} {path}: expected {expected}, got {response.StatusCode}");
            return expected is HttpStatusCode.OK or HttpStatusCode.Conflict
                ? await response.Content.ReadFromJsonAsync<JsonElement>() : default;
        }

        static string Revision(JsonElement response) => response.GetProperty("revision").GetString()!;
        var original = Revision(await Send(HttpMethod.Get, calendar));
        var other = Revision(await Send(HttpMethod.Get, calendar, tenant: "beta"));
        Check(!string.IsNullOrEmpty(original) && original != other, "identical defaults must have tenant-scoped revisions");
        var period = new RestaurantClosurePeriod(new(2099, 1, 1), new(2099, 1, 2), "Winter break");
        var settings = new RestaurantClosureSettings(true, new(2025, 1, 1), new(2025, 1, 2), "First")
            { AdditionalPeriods = [period], Revision = original };
        var saved = await Send(HttpMethod.Put, calendar, settings, "Administrator");
        var revision = Revision(saved);
        Check(revision != original && revision == Revision(await Send(HttpMethod.Get, "/api/v1/restaurants/alpha/closure")),
            "GET and PUT must agree across both routes");
        var rotated = settings.ForDisplay(period.StartDate) with { Revision = revision };
        Check(Revision(await Send(HttpMethod.Put, calendar, rotated, "Developer")) == revision,
            "rotating the displayed period alone must not change the calendar revision");

        var before = await alpha.AppSettings.AsNoTracking().SingleAsync(s => s.Key == "restaurant-closure");
        foreach (var stale in new[] { original, other, "" })
        {
            var conflict = await Send(HttpMethod.Put, calendar, settings with
                { Message = "Stale edit", AdditionalPeriods = [], Revision = stale }, expected: HttpStatusCode.Conflict);
            Check(conflict.GetProperty("code").GetString() == "CLOSURE_CHANGED", "stale calendar must be recognizable");
        }
        var after = await alpha.AppSettings.AsNoTracking().SingleAsync(s => s.Key == "restaurant-closure");
        Check(before.Value == after.Value && before.UpdatedAtUtc == after.UpdatedAtUtc &&
            !after.Value.Contains("Revision", StringComparison.OrdinalIgnoreCase), "failed updates must not write or persist client revisions");
        foreach (var edit in new[]
        {
            settings with { Enabled = false }, settings, settings with { Message = "Reworded" },
            settings with { Message = "Reworded", EndDate = new(2025, 1, 3) }, settings,
            settings with { AdditionalPeriods = [period with { Message = "Changed" }] },
            settings with { AdditionalPeriods = [period with { Message = "Changed", StartDate = new(2098, 12, 31) }] }
        })
        {
            var next = Revision(await Send(HttpMethod.Put, calendar, edit with { Revision = revision }));
            Check(next != revision, "revision must include dates, messages and enabled state across all periods");
            revision = next;
        }
        var legacy = await Send(HttpMethod.Put, calendar, settings with { Revision = null, AdditionalPeriods = null });
        Check(legacy.GetProperty("additionalPeriods").GetArrayLength() == 1, "older clients must retain additional periods");

        var hall = new { reservedDate = "2026-11-04", area = "indoor", times = new[] { "18:15", "20:45" },
            tableIds = new[] { "1", "2" }, note = "Local event" };
        await Send(HttpMethod.Post, block, hall, "Administrator");
        var rows = (await Send(HttpMethod.Get, bookings)).GetProperty("items").EnumerateArray().ToArray();
        var entry = rows.Single(x => x.GetProperty("guestName").GetString() == "Admin block");
        var id = entry.GetProperty("id").GetInt32();
        var unblock = $"{bookings}/blocks/{id}/unblock";
        Check(entry.GetProperty("status").GetString() == "Approved" && entry.GetProperty("createdByAdmin").GetBoolean() &&
            entry.GetProperty("phone").GetString() == "admin" && entry.GetProperty("tableIds").GetArrayLength() == 2 &&
            entry.GetProperty("notes").GetString() == hall.note, "dashboard snapshot must include the complete active block");
        var audits = await alpha.AuditLogs.CountAsync();
        var duplicate = await Send(HttpMethod.Post, block, hall with { tableIds = ["2", " 1 ", "2"], note = "Duplicate" },
            expected: HttpStatusCode.Conflict);
        Check(duplicate.GetProperty("code").GetString() == "HALL_BLOCK_EXISTS", "reject reordered duplicates");
        foreach (var role in new[] { "", "Waiter", "Kitchen", "Bar" })
        {
            var denied = role == "" ? HttpStatusCode.Unauthorized : HttpStatusCode.Forbidden;
            await Send(HttpMethod.Post, block, hall, role, denied);
            await Send(HttpMethod.Patch, unblock, null, role, denied);
            await Send(HttpMethod.Put, calendar, settings, role, denied);
        }
        foreach (var action in new[] { "approve", "arrive", "no-show", "tables", "note", "release", "cancel", "" })
            await Send(HttpMethod.Patch, $"{bookings}/{id}" + (action == "" ? "" : "/" + action),
                new { tableIds = new[] { "1" }, guestCount = 2, internalNote = "Forbidden" }, "Waiter", HttpStatusCode.Forbidden);
        Check(await alpha.AuditLogs.CountAsync() == audits && await alpha.Reservations.CountAsync(x =>
            x.GuestName == "Admin block" && x.Status == "Approved" && x.Notes == hall.note) == 1,
            "duplicates and denied changes must not change the block or write an audit entry");
        var guest = rows.Single(x => !x.GetProperty("createdByAdmin").GetBoolean()).GetProperty("id").GetInt32();
        await Send(HttpMethod.Patch, $"{bookings}/{guest}/note", new { internalNote = "Normal visit" }, "Waiter");
        await Send(HttpMethod.Post, block, hall with { tableIds = ["1"] }, "Developer");
        await Send(HttpMethod.Post, block, hall with { times = ["17:00"] });
        await Send(HttpMethod.Patch, unblock, role: "Developer");
        await Send(HttpMethod.Post, block, hall);
        await Send(HttpMethod.Post, block, hall, expected: HttpStatusCode.Unauthorized, tenant: "beta");
        await Send(HttpMethod.Put, calendar, settings, expected: HttpStatusCode.Unauthorized, tenant: "beta");
        Check(!await beta.Reservations.AnyAsync(x => x.GuestName == "Admin block") &&
            !await beta.AppSettings.AnyAsync(x => x.Key == "restaurant-closure"), "another restaurant must remain untouched");
        Console.WriteLine("PASS: closure revisions, stale editor conflicts, exact hall duplicates, role and tenant checks over HTTP.");
    }
}
