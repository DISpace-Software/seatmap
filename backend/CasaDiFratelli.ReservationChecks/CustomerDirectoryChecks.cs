using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using SeatMap.Api.Controllers;
using SeatMap.Api.Data;
using SeatMap.Api.Filters;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Customers;
using SeatMap.Api.Services.Tenancy;

internal static class CustomerDirectoryChecks
{
    // At 22:10 UTC the restaurant in Sofia has already crossed midnight.
    private sealed class Clock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(2026, 12, 17, 22, 10, 0, TimeSpan.Zero);
    }

    private static void Check(bool success, string message)
    {
        if (!success) throw new InvalidOperationException("Customer directory: " + message);
    }

    private static JsonElement Json(IActionResult action) =>
        JsonSerializer.SerializeToElement(((OkObjectResult)action).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));

    private static JsonElement Find(JsonElement list, int id) =>
        list.EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == id);

    internal static async Task RunAsync()
    {
        var controllerType = typeof(CustomersController);
        var roles = controllerType.CustomAttributes.Single(a => a.AttributeType == typeof(AdminAuthorizeAttribute))
            .ConstructorArguments.Single().Value as IEnumerable<CustomAttributeTypedArgument>;
        Check(roles!.Select(x => (string)x.Value!).ToHashSet().SetEquals(
            [AdminRoleAccess.Owner, AdminRoleAccess.Administrator, AdminRoleAccess.Developer]), "restrict access to CRM roles");
        Check(controllerType.GetCustomAttribute<ResponseCacheAttribute>()?.NoStore == true, "prevent caching private CRM data");

        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var tenant = new CurrentTenant();
        tenant.Resolve(new TenantDefinition { Id = "casa-di-fratelli", Name = "Casa di Fratelli", Slug = "casa-di-fratelli" });
        var branding = new TenantBrandingService(db, tenant, new ConfigurationBuilder().Build(), NullLogger<TenantBrandingService>.Instance);
        var controller = new CustomersController(db, new AuditService(db), branding, new Clock())
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };
        controller.HttpContext.Items["AdminUser"] = new AdminPrincipal(1, "Test", "crm@example.test", AdminRoleAccess.Owner);

        var today = new DateOnly(2026, 12, 18);
        const string phone = "0888123456", international = "+359 888 123 456", email = "a@example.test";
        const string otherPhone = "0888123457", otherEmail = "b@example.test";
        db.CustomerProfiles.AddRange(
            new CustomerProfile { Id = 1, Phone = phone, Email = email, GuestName = "A", ReservationCount = 99, IsRegularCustomer = true },
            new CustomerProfile { Id = 2, Phone = otherPhone, Email = otherEmail, GuestName = "B" });
        var lastSent = new DateTime(2026, 1, 1, 12, 0, 0, DateTimeKind.Utc);
        foreach (var date in new[] { lastSent, lastSent.AddYears(-1) })
            db.MarketingMessageLogs.Add(new MarketingMessageLog
            {
                CustomerKey = email, CampaignKey = "birthday", SentAtUtc = date, SentForDate = DateOnly.FromDateTime(date)
            });

        Reservation Add(int delta, string status = "Approved", int? owner = 1)
        {
            var row = new Reservation
            {
                ReservedDate = today.AddDays(delta), ReservedTime = "19:00", GuestCount = 2, GuestName = "A",
                Phone = international, CustomerProfileId = owner, Status = status, InternalNote = "secret-internal",
                GuestManagementTokenHash = "secret-guest", OrderAccessToken = "secret-order"
            };
            db.Reservations.Add(row);
            return row;
        }

        var legacy = Add(-1, owner: null);
        legacy.IsArrived = true;
        legacy.Tables = [new() { TableCode = "5" }, new() { TableCode = "1" }];
        var released = Add(-2, "Released");
        released.HasCompletedVisit = true;
        var reassignedContact = Add(-3);
        reassignedContact.IsArrived = true;
        reassignedContact.Phone = otherPhone;
        reassignedContact.Email = otherEmail;
        var completed = Add(-4);
        completed.HasCompletedVisit = completed.IsArrived = true;
        foreach (var delta in new[] { 0, -89, -90 })
        {
            var absent = Add(delta, "Cancelled");
            absent.ReservedTime = "00:05";
            absent.DeleteReason = "Cancelled by admin";
            absent.IsNoShow = true;
        }

        Add(-5, "Cancelled").DeleteReason = "Cancelled by guest";
        Add(-6, "Cancelled").DeletedByAdminUserId = 1;
        var deleted = Add(-7, owner: null);
        deleted.IsDeleted = deleted.IsArrived = true;
        deleted.DeleteReason = "secret-trash";
        Add(-8);
        Add(-9, "Released");
        Add(-10, "Cancelled");
        Add(1);
        Add(2, "Pending");
        Add(3, "AwaitingEmailConfirmation", owner: null);
        Add(4, "Pending", owner: null);
        var walkIn = Add(-11);
        walkIn.IsWalkIn = walkIn.IsArrived = true;
        var block = Add(-12);
        block.IsArrived = block.CreatedByAdmin = true;
        block.Phone = "admin";
        var ambiguous = Add(-13, owner: null);
        ambiguous.Email = otherEmail;
        ambiguous.IsArrived = true;
        Add(-14, owner: 999).IsArrived = true;
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var list = Json(await controller.Get());
        var first = Find(list, 1);
        var second = Find(list, 2);
        var histories = first.GetProperty("reservations").EnumerateArray().ToArray();
        int Count(string name) => first.GetProperty(name).GetInt32();
        int Outcomes(string name) => histories.Count(x => x.GetProperty("outcome").GetString() == name);
        Check(histories.Length == 15 && Count("reservationCount") == 15, "exclude walk-ins, blocks and uncertain identities");
        Check(Count("visits") == 4 && Outcomes("visit") == 4 && !first.GetProperty("isRegularCustomer").GetBoolean(),
            "arrival and completion count once, stale flags do not determine regular status");
        Check(Count("noShows") == 3 && Outcomes("noShow") == 3 && Count("recentNoShows") == 2 &&
            !first.GetProperty("frequentNoShow").GetBoolean(), "two recent no-shows and one on day -90 cannot trigger an alert");
        Check(Count("guestCancellations") == 1 && Count("adminCancellations") == 1 && Count("deletedCount") == 1 &&
            Outcomes("guestCancelled") == 1 && Outcomes("adminCancelled") == 1 && Outcomes("deleted") == 1,
            "attribute explicit cancellations and recoverable trash once");
        Check(Outcomes("unknown") == 3 && Outcomes("unconfirmed") == 1 && Outcomes("upcoming") == 1 &&
            Count("attendanceRate") == 57, "unmarked visits, releases and cancellations cannot distort attendance");
        Check(second.GetProperty("reservationCount").GetInt32() == 0 &&
            second.GetProperty("attendanceRate").ValueKind == JsonValueKind.Null, "do not reassign explicit history by contact");
        Check(first.GetProperty("birthdayEmailLastSentAtUtc").GetDateTime() == lastSent, "preserve birthday campaign history");
        Check(Find(first.GetProperty("reservations"), legacy.Id).GetProperty("tableIds")[0].GetString() == "1" &&
            !list.GetRawText().Contains("secret-"), "preserve tables without secrets or free-text deletion reasons");

        const string privateNote = "private-note";
        var saved = Json(await controller.UpdateCrm(1, new(true, $"  {privateNote}  ", 0)));
        Check(saved.GetProperty("crmRevision").GetInt32() == 1 && saved.GetProperty("staffNote").GetString() == privateNote,
            "trim notes and increment the revision");
        Check(await controller.UpdateCrm(1, new(false, "stale", 0)) is ConflictObjectResult, "stale update must conflict");
        Check(await controller.UpdateCrm(1, new(false, null, null)) is BadRequestObjectResult &&
            await controller.UpdateCrm(1, new(null, new string('x', 1001), 1)) is BadRequestObjectResult &&
            await controller.UpdateCrm(1, new(null, "\0", 1)) is BadRequestObjectResult &&
            await controller.UpdateCrm(999, new(null, "", 1)) is NotFoundObjectResult, "reject malformed or missing records");

        var audit = await db.AuditLogs.AsNoTracking().SingleAsync();
        Check(audit.Action == "update-crm" && audit.AdminUserId == 1 && !JsonSerializer.Serialize(audit).Contains(privateNote),
            "audit staff changes without copying free text");
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TRIGGER reject_customer_audit BEFORE INSERT ON "AuditLogs"
            BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END;
            """);
        try
        {
            await controller.UpdateCrm(1, new(false, "unsaved", 1));
            throw new InvalidOperationException("Expected audit failure");
        }
        catch (DbUpdateException) { db.ChangeTracker.Clear(); }
        await db.Database.ExecuteSqlRawAsync("DROP TRIGGER reject_customer_audit");
        var profile = await db.CustomerProfiles.AsNoTracking().SingleAsync(x => x.Id == 1);
        Check(profile.IsVip && profile.CrmRevision == 1 && profile.StaffNote == privateNote &&
            !JsonSerializer.Serialize(profile).Contains(privateNote), "audit failures must roll back, generic model JSON stays private");

        Add(-15).IsArrived = true;
        Add(-16, "Cancelled").IsNoShow = true;
        await db.SaveChangesAsync();
        var after = Find(Json(await controller.Get()), 1);
        Check(after.GetProperty("recentNoShows").GetInt32() == 3 && after.GetProperty("frequentNoShow").GetBoolean() &&
            after.GetProperty("attendanceRate").GetInt32() == 56, "alert at three no-shows in 90 local dates, rate over all visits");
        var lookup = Json(await controller.Lookup(new("00359888123456", null)));
        Check(lookup.GetProperty("matched").GetBoolean() && lookup.GetProperty("visits").GetInt32() == 5 &&
            lookup.GetProperty("noShows").GetInt32() == 4 && lookup.GetProperty("recentNoShows").GetInt32() == 3 &&
            lookup.GetProperty("isRegularCustomer").GetBoolean() && lookup.GetProperty("frequentNoShow").GetBoolean() &&
            lookup.GetProperty("isVip").GetBoolean() && lookup.EnumerateObject().Count() == 7,
            "minimal lookup returns exact live signals at five visits");
        Check(!Json(await controller.Lookup(new(phone, otherEmail))).GetProperty("matched").GetBoolean() &&
            !Json(await controller.Lookup(new("0888123", null))).GetProperty("matched").GetBoolean(),
            "no contact hints for partial or conflicting matches");
        var signals = CustomerDirectory.BuildSignals(await db.CustomerProfiles.AsNoTracking().ToListAsync(),
            await db.Reservations.AsNoTracking().ToListAsync(), today);
        Check(signals.Resolve(phone, null) is { IsVip: true, Visits: 5, RecentNoShows: 3, FrequentNoShow: true, IsRegularCustomer: true } &&
            signals.Resolve(otherPhone, null) is { Visits: 0 }, "reservation indicators agree with customer lookup");

        Check(await controller.Create(new() { GuestName = "A", Phone = phone, Email = otherEmail }) is ConflictObjectResult,
            "conflicting manual merge must not write");
        Check(await controller.Create(new() { GuestName = "Other", Phone = international, Email = "different@example.test" })
            is ConflictObjectResult, "shared phone cannot silently rename a profile");
        Check((await db.CustomerProfiles.AsNoTracking().SingleAsync(x => x.Id == 1)).GuestName == "A", "preserve original name");
        Check(await controller.Archive(1, 0) is ConflictObjectResult, "stale archive refused");
        Check(await controller.Archive(1, 1) is NoContentResult, "archive customer");
        Check(!await db.CustomerProfiles.AnyAsync(x => x.Id == 1) && Json(await controller.ArchiveList()).GetArrayLength() == 1, "archive isolation");
        Check(await controller.Restore(1, 2) is NoContentResult, "restore customer");
        Check(Find(Json(await controller.Get()), 1).GetProperty("staffNote").GetString() == privateNote, "restore private note");
        Check(await controller.Archive(1, 3) is NoContentResult, "archive again");
        db.ChangeTracker.Clear();
        var recycled = Json(await controller.Create(new() { GuestName = "New owner", Phone = phone }));
        Check(await controller.Restore(1, 4) is ConflictObjectResult, "cannot restore over recycled number");
        var newOwner = Find(Json(await controller.Get()), recycled.GetProperty("id").GetInt32());
        Check(newOwner.GetProperty("reservationCount").GetInt32() == 0 && !newOwner.GetProperty("isVip").GetBoolean(),
            "a recycled phone must not inherit linked, legacy or deleted bookings");
        Console.WriteLine("PASS: customer history, attendance, private signals, stale writes, atomic auditing and recycled contacts.");
    }
}
