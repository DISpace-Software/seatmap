using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using SeatMap.Api.Controllers;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Reservations;
using SeatMap.Api.Services.Tenancy;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services.Customers;

internal static class CustomerIdentityChecks
{
    private static void Check(bool success, string message)
    {
        if (!success) throw new InvalidOperationException(message);
    }

    internal static async Task RunAsync()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:");
        await connection.OpenAsync();
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var anna = new CustomerProfile { GuestName = "Anna", Phone = "0888-123-456", Email = "Anna@Example.test" };
        var bob = new CustomerProfile { GuestName = "Bob", Phone = "+359 887 456 123", Email = "bob@example.test" };
        db.CustomerProfiles.AddRange(anna, bob);
        await db.SaveChangesAsync();
        var index = await CustomerIdentity.LoadAsync(db);
        Check(index.Resolve("+359 (888) 123456", null) == anna.Id &&
              index.Resolve("00359888123456", " ANNA@example.test ") == anna.Id, "BG phone and email normalization failed");
        Check(index.Resolve("admin", "") == null && index.Resolve("0000000", "") == null &&
              index.Resolve("+49 888123456", null) == null, "Placeholder or foreign phone matched a customer");
        Check(index.IsAmbiguous(anna.Phone, bob.Email) && index.Resolve(anna.Phone, bob.Email) == null,
            "Conflicting contacts must stay unassigned");
        Check(index.Resolve(bob.Phone, bob.Email, anna.Id) == anna.Id &&
              index.Resolve(bob.Phone, bob.Email, 99999) == null, "Explicit owner was lost or reassigned");
        var duplicate = new CustomerIdentity([anna, bob, new() { Id = 123, Phone = "+359 888 123 456" }]);
        Check(duplicate.IsAmbiguous(anna.Phone, null) && duplicate.Resolve(anna.Phone, null) == null,
            "Shared phone must not pick the first profile");
        Check(db.Database.GetMigrations().Contains("20261218000100_CustomerHistory"), "Missing customer history migration");

        var clock = new TestClock();
        var now = clock.GetUtcNow().UtcDateTime;
        Reservation Visit() => new()
        {
            GuestName = "Anna", Phone = "00359 888 123 456", Email = "anna@example.test", GuestCount = 2,
            Status = "Approved", ReservedDate = new(2026, 12, 18), ReservedTime = "18:50"
        };
        var ambiguous = Visit();
        ambiguous.Email = bob.Email;
        await CustomerIdentityWriter.LinkConfirmedAsync(db, ambiguous, now);
        Check(ambiguous.CustomerProfileId == null && anna.ReservationCount == 0 && bob.ReservationCount == 0,
            "A booking with contacts from different profiles changed an existing guest");

        var current = Visit();
        anna.IsVip = true;
        anna.StaffNote = "private note";
        anna.MarketingConsent = true;
        anna.ReservationCount = 4;
        await CustomerIdentityWriter.LinkConfirmedAsync(db, current, now);
        await CustomerIdentityWriter.LinkConfirmedAsync(db, current, now);
        Check(current.CustomerProfileId == anna.Id && anna.ReservationCount == 5 &&
              !anna.IsRegularCustomer && !current.IsRegularCustomer, "Five bookings cannot grant regular status");

        var historical = Visit();
        historical.Status = "Cancelled";
        historical.IsNoShow = true;
        historical.ReservedDate = historical.ReservedDate.AddDays(-7);
        var earlier = Visit();
        earlier.Status = "Cancelled";
        earlier.IsNoShow = true;
        earlier.ReservedDate = earlier.ReservedDate.AddDays(-89);
        var trash = Visit();
        trash.IsDeleted = true;
        var token = GuestReservationService.CreateToken();
        current.GuestManagementTokenHash = GuestReservationService.HashToken(token);
        db.Reservations.AddRange(current, historical, earlier, trash);
        await db.SaveChangesAsync();

        var tenant = new CurrentTenant();
        tenant.Resolve(new TenantDefinition { Id = "casa-di-fratelli", Name = "Casa", Slug = "casa-di-fratelli" });
        var brand = new TenantBrandingService(db, tenant, new ConfigurationBuilder().Build(), NullLogger<TenantBrandingService>.Instance);
        var controller = new ReservationsController(db, null!, null!, new(db), null!, new(db), new(db), tenant, brand, null!, clock: clock)
        { ControllerContext = new() { HttpContext = new DefaultHttpContext() } };
        void Role(string role) => controller.HttpContext.Items["AdminUser"] = new AdminPrincipal(1, "Staff", "test@example.test", role);
        Role("Owner");
        foreach (var modify in new Action<Reservation>[]
        {
            r => r.IsArrived = true, r => r.HasCompletedVisit = true, r => r.IsWalkIn = true, r => r.IsNoShow = true,
            r => r.Status = "Released", r => r.Status = "Cancelled", r => r.Status = "AwaitingEmailConfirmation",
            r => r.Status = "Pending", // No confirmation or owner yet.
            r => r.ReservedTime = "18:51", r => r.ReservedDate = r.ReservedDate.AddDays(1), r => r.ReservedTime = "invalid",
            r => { r.CreatedByAdmin = true; r.Phone = "admin"; r.GuestName = "Admin block"; r.GuestCount = 0; }
        })
        {
            var stale = Visit();
            modify(stale);
            db.Reservations.Add(stale);
            await db.SaveChangesAsync();
            Check(await controller.MarkNoShow(stale.Id) is ConflictObjectResult { StatusCode: 409 } && stale.DeleteReason == null,
                "Invalid or early no-show accepted");
            db.Reservations.Remove(stale);
            await db.SaveChangesAsync();
        }
        Check(await controller.MarkNoShow(current.Id) is OkObjectResult && current.IsNoShow &&
              await controller.MarkNoShow(current.Id) is ConflictObjectResult &&
              await controller.Cancel(current.Id) is ConflictObjectResult &&
              await controller.Approve(current.Id) is ConflictObjectResult, "A stale action changed a no-show");
        await new GuestReservationService(db, brand, clock).CancelAsync(current.Id, token);
        Check((await db.Reservations.AsNoTracking().SingleAsync(x => x.Id == current.Id)).DeleteReason == "Marked as no-show by admin",
            "Guest cancellation overwrote a no-show");

        foreach (var role in new[] { "Owner", "Administrator", "Developer", "Waiter", "Kitchen", "Bar" })
        {
            Role(role);
            var result = (OkObjectResult)await controller.GetAll();
            var json = JsonSerializer.SerializeToElement(result.Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
            var item = json[0];
            Check(!json.ToString().Contains("private note") && !item.TryGetProperty("customerProfileId", out _) &&
                  !item.TryGetProperty("signal", out _), "Private note, profile ID or internal signal leaked");
            if (role is "Owner" or "Administrator" or "Developer")
                Check(item.GetProperty("isVip").GetBoolean() && !item.GetProperty("isRegularCustomer").GetBoolean() &&
                      item.GetProperty("frequentNoShow").GetBoolean() && item.GetProperty("recentNoShows").GetInt32() == 3,
                      "Admin indicators must reflect recent no-shows and actual visits");
            else
                Check(!item.TryGetProperty("isVip", out _) && !item.TryGetProperty("isRegularCustomer", out _) &&
                      !item.TryGetProperty("recentNoShows", out _) && !item.TryGetProperty("frequentNoShow", out _),
                      "Non-manager role received CRM indicators");
        }

        var edited = Visit();
        db.Reservations.Add(edited);
        await db.SaveChangesAsync();
        edited.Phone = "0888111111";
        edited.Email = "corrected@example.test";
        await CustomerIdentityWriter.EditAsync(db, edited, "Anna", anna.Phone!, anna.Email, now);
        await db.SaveChangesAsync();
        Check(edited.CustomerProfileId == anna.Id && anna.Phone == edited.Phone && anna.Email == edited.Email &&
              !anna.MarketingConsent && anna.ReservationCount == 5 &&
              await db.Reservations.IgnoreQueryFilters().AsNoTracking().CountAsync(x => x.CustomerProfileId == anna.Id) == 5,
              "Correcting a contact lost legacy/trash history, inflated bookings or transferred consent");

        edited.GuestName = "Bob";
        edited.Phone = bob.Phone!;
        edited.Email = bob.Email;
        await CustomerIdentityWriter.EditAsync(db, edited, "Anna", anna.Phone!, anna.Email, now);
        await db.SaveChangesAsync();
        Check(edited.CustomerProfileId == bob.Id && !bob.IsVip && bob.StaffNote == "" &&
              anna.StaffNote == "private note", "Changing the guest mixed CRM profiles");
        Role("Owner");
        var pending = Visit();
        pending.Area = "indoor";
        pending.Tables = [new() { TableCode = "1" }];
        pending.ReservedDate = pending.ReservedDate.AddDays(1);
        pending.Status = "AwaitingEmailConfirmation";
        pending.GuestManagementTokenHash = GuestReservationService.HashToken(token);
        pending.EmailConfirmationTokenHash = "outstanding";
        pending.MarketingConsent = true;
        db.Reservations.Add(pending);
        await db.SaveChangesAsync();

        SeatMap.Api.Dtos.UpdateReservationRequest Edit(string name, string phone, string email) => new()
        {
            GuestName = name, Phone = phone, Email = email, GuestCount = pending.GuestCount, Area = pending.Area,
            ReservedDate = pending.ReservedDate, ReservedTime = pending.ReservedTime, TableIds = ["1"]
        };
        Check(await controller.UpdateReservation(pending.Id, Edit(pending.GuestName, pending.Phone, "new@example.test"))
              is OkObjectResult && pending.Status == "Approved" && pending.GuestManagementTokenHash == null &&
              pending.EmailConfirmationTokenHash == null && pending.CustomerProfileId.HasValue && !pending.MarketingConsent,
              "Correcting a pending email left the original guest link or consent active");

        var guest = new GuestReservationService(db, brand, clock);
        pending.GuestManagementTokenHash = GuestReservationService.HashToken(token);
        pending.IsArrived = true;
        pending.OrderAccessToken = "active-order";
        await db.SaveChangesAsync();
        var replacement = Edit("Bob", bob.Phone!, bob.Email!);
        Check(await controller.UpdateReservation(pending.Id, replacement) is ConflictObjectResult &&
              pending.GuestName == "Anna" && pending.OrderAccessToken == "active-order", "Seated party transferred to a different guest");
        pending.IsArrived = false;
        pending.OrderAccessToken = null;
        pending.HasCompletedVisit = true;
        await db.SaveChangesAsync();
        Check(await controller.UpdateReservation(pending.Id, replacement) is ConflictObjectResult &&
              pending.GuestName == "Anna", "Completed visit transferred to another guest");
        pending.HasCompletedVisit = false;
        await db.SaveChangesAsync();
        Check(await controller.UpdateReservation(pending.Id, replacement) is OkObjectResult &&
              pending.CustomerProfileId == bob.Id && pending.GuestManagementTokenHash == null &&
              (await guest.CancelAsync(pending.Id, token)).Kind == ReservationBookingResultKind.NotFound &&
              pending.Status == "Approved", "A replaced guest retained management access");

        Console.WriteLine("PASS: Customer identity, contact corrections, role isolation and transactional no-show guards.");
    }

    private sealed class TestClock : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => new(2026, 12, 18, 17, 0, 0, TimeSpan.Zero); // 19:00 Sofia
    }
}
