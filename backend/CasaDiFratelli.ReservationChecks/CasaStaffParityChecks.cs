using System.Text.Json;
using SeatMap.Api.Controllers;
using SeatMap.Api.Data;
using SeatMap.Api.Dtos;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.FloorPlans;
using SeatMap.Api.Services.Reservations;
using SeatMap.Api.Services.Tenancy;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;

internal static class CasaStaffParityChecks
{
    private static void Check(bool condition, string message) { if (!condition) throw new Exception(message); }
    private static async Task Reject(Func<Task> action, string message)
    { try { await action(); } catch (ArgumentException) { return; } throw new Exception(message); }

    public static async Task RunAsync()
    {
        await using var connection = new SqliteConnection("Data Source=:memory:"); await connection.OpenAsync();
        await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options);
        await db.Database.EnsureCreatedAsync();
        var tenant = new CurrentTenant(); tenant.Resolve(new() { Id = "casa-di-fratelli", Name = "Casa", Slug = "casa-di-fratelli" });
        var plans = new FloorPlanService(db, tenant);
        var snapshotJson = await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "Fixtures", "casa-layout-2026-11-03.json"));
        await db.Database.ExecuteSqlRawAsync("CREATE TABLE \"TableLayouts\" (\"Id\" integer PRIMARY KEY, \"LayoutJson\" text NOT NULL)");
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO \"TableLayouts\" VALUES (1, {snapshotJson})");
        var initial = await plans.GetAsync();
        Check(initial.StaffCombinationMode == "same-zone", "Legacy Casa must expose its staff seating policy");
        Check(initial.Tables.Any(t => t.Id == "29а") && !initial.Tables.Any(t => t.Id == "29a"), "Fixture must preserve Cyrillic table ID, not replace it with a Latin lookalike");
        Check((await plans.SelectAsync(["29", "29а"], "indoor", 8)).Error != null, "Untrusted/default selection must retain configured combinations");
        Check((await plans.SelectAsync(["29", "29а"], "indoor", 8, publicBooking: true, allowStaffCombinations: true)).Error != null, "A staff flag must not loosen public table selection");
        foreach (var ids in new string[][] { ["29", "42"], ["29", "missing"], ["29", "29A"] })
            Check((await plans.SelectAsync(ids, null, 8, allowCapacityOverride: true, allowStaffCombinations: true)).Error != null,
                "Staff policy must reject cross-zone, unknown and different-script IDs");

        var config = new ConfigurationBuilder().Build();
        var brand = new TenantBrandingService(db, tenant, config, NullLogger<TenantBrandingService>.Instance);
        await brand.SaveAsync(new() { Name = "Casa", WalkInOpeningTime = "00:00", WalkInLatestTime = "23:59" });
        var zones = new SeasonalZoneService(db, plans);
        var booking = new ReservationBookingService(db, new(db), new(db, tenant), zones, brand, new NoNotifications(), TimeProvider.System, NullLogger<ReservationBookingService>.Instance);
        var staff = new AdminPrincipal(7, "Local test", "local@example.test", "Owner");
        var day = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(2);
        CreateReservationRequest Request(params string[] ids) => new() {
            GuestName = "Local parity check", Phone = "local-only", Email = "", GuestCount = 8,
            ReservedDate = day, ReservedTime = "19:00", Area = "indoor", TableIds = ids.ToList(), CreatedByAdmin = true
        };
        Check((await booking.CreateAsync(Request("29", "29а"))).Kind == ReservationBookingResultKind.Unauthorized,
            "Forged staff flag must not grant combination privileges");
        var single = Request("29"); single.GuestCount = 6;
        Check((await booking.CreateAsync(single, staff)).Kind == ReservationBookingResultKind.Success, "Create on table 29 failed");
        var reservation = await db.Reservations.Include(r => r.Tables).SingleAsync();
        var controller = new ReservationsController(db, null!, config, new(db), null!, new(db), new(db), tenant, brand, booking)
        { ControllerContext = new() { HttpContext = new DefaultHttpContext() } };
        controller.HttpContext.Items["AdminUser"] = staff;
        // Daily public holds intentionally do not prevent staff seating.
        db.PublicTableHolds.Add(new() { ReservedDate = day, TableIdsJson = "[\"29а\"]" }); await db.SaveChangesAsync();
        Check(await controller.UpdateTables(reservation.Id, new() { Area = "indoor", TableIds = ["29", "29А"], ExpectedTableIds = [" 29 "], GuestCount = 8 }) is OkObjectResult,
            "Staff move 29 -> 29 + Cyrillic 29а must work and canonicalize letter case");
        Check(reservation.Tables.Select(t => t.TableCode).SequenceEqual(["29", "29а"]), "Move must preserve exact configured IDs");
        var countBefore = await db.AuditLogs.CountAsync();
        var stale = await controller.UpdateTables(reservation.Id,
            new() { Area = "indoor", TableIds = ["29"], ExpectedTableIds = ["29", "29A"] });
        Check(stale is ConflictObjectResult { StatusCode: 409 } && JsonSerializer.SerializeToElement(
            ((ConflictObjectResult)stale).Value).GetProperty("code").GetString() == "RESERVATION_TABLES_CHANGED",
            "A Latin lookalike is not the selected Cyrillic table");
        var edit = new UpdateReservationRequest {
            GuestName = "Edited parity check", Phone = "local-only", Email = "", GuestCount = 9,
            ReservedDate = day, ReservedTime = "19:00", Area = "indoor", TableIds = ["29", "29А"],
            ExpectedTableIds = ["29"]
        };
        Check(await controller.UpdateReservation(reservation.Id, edit) is ConflictObjectResult &&
            reservation.GuestName == single.GuestName && reservation.GuestCount == 8 &&
            await db.AuditLogs.CountAsync() == countBefore, "Stale full edit must not persist any changes");
        edit.ExpectedTableIds = ["29А", " 29 ", "29"];
        Check(await controller.UpdateReservation(reservation.Id, edit) is OkObjectResult,
            "Full edit must accept unordered, deduplicated and case-insensitive selected tables");
        Check(await controller.Approve(reservation.Id) is OkObjectResult, "Approve rejected existing staff combination");
        Check(await controller.MarkArrived(reservation.Id) is OkObjectResult, "Arrive rejected existing staff combination");
        Check((await booking.CreateAsync(Request("29а"), staff)).Kind == ReservationBookingResultKind.Conflict,
            "Cyrillic table 29а in a merged reservation must block overlapping bookings");
        Check(await controller.UpdateTables(reservation.Id, new() { Area = "all", TableIds = ["29", "42"] }) is BadRequestObjectResult,
            "Staff move cannot merge zones");
        Check(reservation.Tables.Select(t => t.TableCode).SequenceEqual(["29", "29а"]), "Rejected move changed the reservation");
        await zones.SetClosedAsync("indoor", true);
        Check(await controller.UpdateTables(reservation.Id, new() { Area = "indoor", TableIds = ["29", "29а"] }) is BadRequestObjectResult,
            "Staff combination policy bypassed seasonal closure");
        await zones.SetClosedAsync("indoor", false);
        var savedPlan = await plans.SaveAsync(initial);
        Check(savedPlan.StaffCombinationMode == "same-zone" && (await plans.GetAsync()).Tables.SequenceEqual(initial.Tables),
            "Saving the legacy plan must retain policy, IDs, capacities and geometry");
        foreach (var changed in new[] {
            savedPlan with { Tables = savedPlan.Tables.Select(t => t.Id == "29а" ? t with { IsActive = false } : t).ToList() },
            savedPlan with { Tables = savedPlan.Tables.Select(t => t.Id == "29а" ? t with { Id = "29a" } : t).ToList() },
            savedPlan with { StaffCombinationMode = "configured" }
        }) await Reject(() => plans.SaveAsync(changed), "Future merged reservation must protect table identity/activity and staff policy");
        reservation.CreatedByAdmin = false; // Public-origin reservations retain their attribution after a staff move.
        await db.SaveChangesAsync();
        await Reject(() => plans.SaveAsync(savedPlan with { Tables = savedPlan.Tables.Select(t => t.Id == "29а" ? t with { IsActive = false } : t).ToList() }),
            "Staff-arranged public-origin booking above nominal capacity must still protect its table");
        reservation.CreatedByAdmin = true;
        db.Reservations.Add(new() { GuestName = "Public-origin local check", Phone = "local-only", GuestCount = 6, Area = "indoor",
            ReservedDate = day, ReservedTime = "19:00", Status = "Approved", Tables = [new() { TableCode = "28" }] });
        await db.SaveChangesAsync();
        await Reject(() => plans.SaveAsync(savedPlan with { Tables = savedPlan.Tables.Select(t => t.Id == "28" ? t with { Seats = 5 } : t).ToList() }),
            "New capacity reductions must still protect valid public-origin bookings");
        reservation.Status = "Cancelled"; reservation.IsDeleted = true; await db.SaveChangesAsync();
        var maintenance = new MaintenanceController(db, new(db), null!, new(db), plans)
        { ControllerContext = new() { HttpContext = new DefaultHttpContext() } };
        Check(await maintenance.RestoreReservation(reservation.Id) is ForbidResult, "Restore without staff session must fail");
        maintenance.HttpContext.Items["AdminUser"] = staff;
        Check(await maintenance.RestoreReservation(reservation.Id) is OkObjectResult, "Restore must accept permitted staff combinations");
        var createCombined = Request("24", "24A"); createCombined.ReservedDate = day.AddDays(1);
        Check((await booking.CreateAsync(createCombined, staff)).Kind == ReservationBookingResultKind.Success, "Staff creation must also support configured Latin-suffix tables");

        // Invoke the action filter so walk-in hours come from this disposable fixture.
        await ((Microsoft.AspNetCore.Mvc.Filters.IAsyncActionFilter)controller).OnActionExecutionAsync(
            new(new Microsoft.AspNetCore.Mvc.ActionContext(controller.HttpContext, new(), new()), [], new Dictionary<string, object?>(), controller),
            () => Task.FromResult(new Microsoft.AspNetCore.Mvc.Filters.ActionExecutedContext(new(controller.HttpContext, new(), new()), [], controller)));
        Check(await controller.CreateWalkIn(new() { Area = "indoor", TableIds = ["29", "29А"], GuestCount = 8 }) is OkObjectResult,
            "Walk-in must retain staff combination policy");
        Check(await controller.CreateWalkIn(new() { Area = "indoor", TableIds = ["29а"], GuestCount = 2 }) is ConflictObjectResult,
            "Arrived walk-in on Cyrillic table must block another walk-in");
        controller.HttpContext.Items.Remove("AdminUser");
        Check(await controller.CreateWalkIn(new() { Area = "indoor", TableIds = ["24", "24a"], GuestCount = 8 }) is UnauthorizedObjectResult,
            "Walk-in must require authentication");
        Console.WriteLine("PASS: Casa 29 → 29+29а create/move/edit/approve/arrive/restore/walk-in parity, exact IDs, conflicts, closures, public limits, authentication and future map protection.");

        await SequentialBookingsAsync(db, booking, controller, staff, day.AddDays(2));

        // Shared machinery does not import Casa's manual policy into Cofein.
        var cofeinTenant = new CurrentTenant(); cofeinTenant.Resolve(new() { Id = "cofein", Name = "Cofein", Slug = "cofein" });
        await using var cofeinConnection = new SqliteConnection("Data Source=:memory:"); await cofeinConnection.OpenAsync();
        await using var cofeinDb = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(cofeinConnection).Options);
        await cofeinDb.Database.EnsureCreatedAsync();
        var cofeinPlans = new FloorPlanService(cofeinDb, cofeinTenant);
        var cofeinPlan = await cofeinPlans.SaveAsync((await cofeinPlans.GetAsync()) with {
            Zones = [new("hall", "Hall")], Tables = [new("T01", "hall", 20, 20, 4, false, false, true), new("T02", "hall", 60, 20, 4, false, false, true)]
        });
        Check(cofeinPlan.StaffCombinationMode == "configured" && (await cofeinPlans.SelectAsync(["T01", "T02"], "hall", 8, allowStaffCombinations: true)).Error != null,
            "Cofein must retain its explicit no-combination policy");
        await cofeinPlans.SaveAsync(cofeinPlan with { Combinations = [["T01", "T02"]] });
        Check((await cofeinPlans.SelectAsync(["T01", "T02"], "hall", 8, allowStaffCombinations: true)).Error == null,
            "Another restaurant's own configured combination must work");
        var cofeinBrand = new TenantBrandingService(cofeinDb, cofeinTenant, config, NullLogger<TenantBrandingService>.Instance);
        var cofeinBooking = new ReservationBookingService(cofeinDb, new(cofeinDb), new(cofeinDb, cofeinTenant),
            new(cofeinDb, cofeinPlans), cofeinBrand, new NoNotifications(), TimeProvider.System, NullLogger<ReservationBookingService>.Instance);
        var cofeinRequest = Request("T01");
        cofeinRequest.GuestCount = 2;
        cofeinRequest.Area = "hall";
        Check((await cofeinBooking.CreateAsync(cofeinRequest, staff)).Kind == ReservationBookingResultKind.Success,
            "Cofein control booking failed");
        cofeinRequest.ReservedTime = "21:00";
        Check((await cofeinBooking.CreateAsync(cofeinRequest, staff)).Kind == ReservationBookingResultKind.Conflict &&
            await cofeinDb.Reservations.CountAsync() == 1, "Casa's shorter staff spacing must not apply to Cofein");
        Console.WriteLine("PASS: shared staff combination policy is restaurant-specific; Cofein stays configured-only and public selection stays strict.");
    }

    private static async Task SequentialBookingsAsync(AppDbContext db, ReservationBookingService booking,
        ReservationsController controller, AdminPrincipal staff, DateOnly day)
    {
        CreateReservationRequest Visit(string time, params string[] tables) => new()
        {
            GuestName = "Local turnover check", Phone = "local-only", GuestCount = 2, Area = "indoor",
            ReservedDate = day, ReservedTime = time, TableIds = tables.ToList(), CreatedByAdmin = true
        };
        var offer = new SeatMap.Api.Services.Waitlist.WaitlistEntry { Date = day, Guests = 2, Area = "indoor" };
        offer.OfferTables(["28"], "17:00", DateTime.UtcNow, 10);
        db.WaitlistEntries.Add(offer);
        await db.SaveChangesAsync();
        Check((await booking.CreateAsync(Visit("19:00", "28"), staff)).Kind == ReservationBookingResultKind.Conflict,
            "A live waitlist offer retains its protected interval for staff bookings");

        foreach (var role in new[] { AdminRoleAccess.Administrator, AdminRoleAccess.Owner, AdminRoleAccess.Developer })
        foreach (var next in new[] { "19:00", "17:15" })
        {
            var actor = staff with { Role = role };
            controller.HttpContext.Items["AdminUser"] = actor;
            Check((await booking.CreateAsync(Visit("17:00", "29", "29а"), actor)).Kind == ReservationBookingResultKind.Success,
                $"{role}: first reservation on a pair of tables failed");
            var first = await db.Reservations.SingleAsync(r => r.ReservedDate == day);
            // Test both a new booking while guests are seated and two bookings made before either party arrives.
            if (next == "19:00")
                Check(await controller.MarkArrived(first.Id) is OkObjectResult, "First party must be seated before the two-hour booking");

            var guest = Visit(next, "29а");
            guest.CreatedByAdmin = false;
            guest.PrivacyConsent = true;
            guest.Phone = "1234567";
            guest.Email = "turnover@example.test";
            Check((await booking.CreateAsync(guest)).Kind == ReservationBookingResultKind.Conflict,
                "Public bookings must retain the full three-hour buffer");
            foreach (var other in new[] { AdminRoleAccess.Waiter, AdminRoleAccess.Kitchen, AdminRoleAccess.Bar })
                Check((await booking.CreateAsync(Visit(next, "29а"), staff with { Role = other })).Kind is
                    ReservationBookingResultKind.Conflict or ReservationBookingResultKind.Unauthorized,
                    $"{other} must not inherit the manager's booking exception");

            Check((await booking.CreateAsync(Visit(next, "29а"), actor)).Kind == ReservationBookingResultKind.Success,
                $"{role}: expected a second booking at {next} on part of the 17:00 reservation");
            var second = await db.Reservations.SingleAsync(r => r.ReservedDate == day && r.Id != first.Id);
            Check(second.Status == "Approved" && !second.IsArrived && second.CreatedByAdminUserId == actor.Id &&
                first.Status == "Approved" && first.IsArrived == (next == "19:00"),
                "Scheduling must neither seat the next guest nor release the first party");
            if (next == "17:15")
                Check(await controller.Approve(first.Id) is OkObjectResult && await controller.MarkArrived(first.Id) is OkObjectResult,
                    "A later booking must not prevent approval and arrival of the first party");
            Check(await controller.UpdateTables(second.Id, new()
            {
                Area = "indoor", TableIds = ["29"], ExpectedTableIds = ["29а"]
            }) is OkObjectResult, "A later reservation can be moved onto the other occupied table");
            Check(await controller.UpdateReservation(second.Id, new()
            {
                GuestName = "Edited next guest", Phone = "local-only", Email = "", GuestCount = 2,
                Area = "indoor", ReservedDate = day, ReservedTime = next, TableIds = ["29а"], ExpectedTableIds = ["29"]
            }) is OkObjectResult, "Full edit must allow the later reservation to return to the occupied table");
            Check(await controller.MarkArrived(second.Id) is ConflictObjectResult { StatusCode: 409 } occupied &&
                JsonSerializer.SerializeToElement(occupied.Value).GetProperty("code").GetString() == "TABLE_OCCUPIED" &&
                await db.Reservations.CountAsync(r => r.ReservedDate == day && r.IsArrived) == 1 && first.IsArrived && !second.IsArrived,
                "A conflicting arrival must preserve the first visit and never seat both parties");
            Check(await controller.Release(first.Id) is OkObjectResult && await controller.MarkArrived(second.Id) is OkObjectResult &&
                first.Status == "Released" && !first.IsArrived && second.IsArrived,
                "Releasing the first visit must let staff seat the second party");
            day = day.AddDays(1);
        }

        Check((await booking.CreateAsync(Visit("17:00", "29", "29а"), staff)).Kind == ReservationBookingResultKind.Success,
            "Same-minute confirmation fixture failed");
        var existing = await db.Reservations.SingleAsync(r => r.ReservedDate == day);
        var sameTime = Visit("17:00", "29а");
        var warning = (await booking.CreateAsync(sameTime, staff)).ToActionResult();
        Check(warning is ConflictObjectResult { StatusCode: 409 },
            "Same-minute bookings need an explicit confirmation of the conflicting reservations");
        var response = JsonSerializer.SerializeToElement(((ConflictObjectResult)warning).Value);
        Check(response.GetProperty("code").GetString() == "SAME_TABLE_TIME" &&
            response.GetProperty("conflictingReservationIds").EnumerateArray().Single().GetInt32() == existing.Id,
            "The admin must receive the exact IDs needed to confirm this table and minute");
        sameTime.ConfirmedReservationIds = [existing.Id + 1];
        Check((await booking.CreateAsync(sameTime, staff)).ToActionResult() is ConflictObjectResult { StatusCode: 409 } &&
            await db.Reservations.CountAsync(r => r.ReservedDate == day) == 1,
            "A different reservation ID cannot confirm a same-minute conflict");
        sameTime.ConfirmedReservationIds = [existing.Id];
        Check((await booking.CreateAsync(sameTime, staff with { Role = AdminRoleAccess.Waiter })).Kind ==
            ReservationBookingResultKind.Conflict, "A waiter cannot opt into same-minute scheduling by sending correct IDs");
        Check((await booking.CreateAsync(sameTime, staff)).Kind == ReservationBookingResultKind.Success,
            "The exact, current reservation ID must allow a confirmed same-minute booking");
        Check((await booking.CreateAsync(sameTime, staff)).ToActionResult() is ConflictObjectResult { StatusCode: 409 } &&
            await db.Reservations.CountAsync(r => r.ReservedDate == day) == 2,
            "A replayed confirmation must fail once another guest occupies the same minute");
        var otherBooking = await db.Reservations.SingleAsync(r => r.ReservedDate == day && r.Id != existing.Id);
        var move = new UpdateReservationTablesRequest { Area = "indoor", TableIds = ["29"], ExpectedTableIds = ["29а"] };
        Check(await controller.UpdateTables(otherBooking.Id, move) is ConflictObjectResult &&
            otherBooking.Tables.Single().TableCode == "29а", "A same-minute move must wait for confirmation");
        move.ConfirmedReservationIds = [existing.Id];
        Check(await controller.UpdateTables(otherBooking.Id, move) is OkObjectResult &&
            otherBooking.Tables.Single().TableCode == "29", "A confirmed same-minute move must succeed");
        Check(await controller.UpdateTables(otherBooking.Id, new() { Area = "indoor", TableIds = ["29"], GuestCount = 3 })
            is OkObjectResult, "An unchanged table and time must not trigger the same warning on a headcount edit");
        Check(await controller.MarkArrived(existing.Id) is OkObjectResult &&
            (await booking.CreateAsync(Visit("21:00", "29"), staff)).Kind == ReservationBookingResultKind.Success,
            "A seated party must not prevent a later reservation at the same table");
        var late = await db.Reservations.SingleAsync(r => r.ReservedDate == day && r.ReservedTime == "21:00");
        controller.HttpContext.Items["AdminUser"] = staff with { Role = AdminRoleAccess.Waiter };
        Check(await controller.MarkArrived(late.Id) is ConflictObjectResult { StatusCode: 409 } && !late.IsArrived,
            "Even four hours later a waiter must not seat a second party at an occupied table");
        controller.HttpContext.Items.Remove("AdminUser");
        Console.WriteLine("PASS: Casa 15/120-minute staff scheduling, same-minute confirmation, edits and sequential arrivals preserve public and waitlist rules.");
    }

    private sealed class NoNotifications : IReservationBookingNotifications
    {
        public Task SendConfirmationAsync(Reservation reservation, string token) => throw new Exception("Staff checks must not send email");
        public Task NotifyConfirmedAsync(Reservation reservation) => throw new Exception("Staff checks must not send notifications");
    }
}
