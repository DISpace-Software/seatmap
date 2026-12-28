using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Controllers;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.FloorPlans;
using SeatMap.Api.Services.Tenancy;

internal static class AdminListChecks
{
    static void Check(bool ok, string description)
    {
        if (!ok) throw new Exception($"Admin list: {description}");
    }

    public static async Task RunAsync()
    {
        await using var sqlite = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseSqlite("Data Source=:memory:").Options);
        await sqlite.Database.OpenConnectionAsync();
        await ExerciseAsync(sqlite);

        var postgres = Environment.GetEnvironmentVariable("SHIFT_TEST_POSTGRES");
        if (string.IsNullOrEmpty(postgres)) return;
        var config = new Npgsql.NpgsqlConnectionStringBuilder(postgres);
        Check(config.Database?.StartsWith("seatmap_shift_checks_", StringComparison.Ordinal) == true &&
              (config.Host is "127.0.0.1" or "localhost" or "::1" ||
               (config.Host?.StartsWith('/') == true && !config.Host.Contains(','))),
              "use an isolated local database over loopback or a Unix socket");
        await using var pg = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(postgres).Options);
        await ExerciseAsync(pg, postgres);
    }

    private static async Task ExerciseAsync(AppDbContext db, string? postgres = null)
    {
        Check(await db.Database.EnsureCreatedAsync(), "requires a fresh empty database");
        var tenant = new CurrentTenant();
        tenant.Resolve(new TenantDefinition { Id = "shift", Name = "Shift", Slug = "shift" });
        var reservation = new Reservation
        {
            GuestName = "History", Phone = "123", Email = "test@example.test", ReservedDate = new(2022, 1, 1), Status = "Released", HasCompletedVisit = true,
            Tables = [new() { TableCode = "A" }]
        };
        var order = new DiningOrder
        {
            Reservation = reservation,
            Items = [new() { Kind = "Drink", Name = "Water" }, new() { Kind = "Dish", Name = "Soup" }]
        };
        db.DiningOrders.Add(order);
        db.Reservations.Add(new() { Status = "AwaitingEmailConfirmation" });
        await db.SaveChangesAsync();

        async Task<JsonElement> Get(bool orders, string role, string? revision = null, int userId = 1)
        {
            var context = new DefaultHttpContext();
            context.Items["AdminUser"] = new AdminPrincipal(userId, "A", "A@example.test", role);
            if (revision != null) context.Request.Headers["X-SeatMap-Live-Revision"] = revision;
            var result = orders
                ? await new DiningOrdersController(db, new(db), new(db))
                    { ControllerContext = new() { HttpContext = context } }.GetAll()
                : await new ReservationsController(db, null!, null!, new(db), null!, new(db), null!, tenant, null!, null!)
                    { ControllerContext = new() { HttpContext = context } }.GetAll();
            Check(context.Response.Headers.CacheControl == "private, no-store", "private response");
            return JsonSerializer.SerializeToElement(((OkObjectResult)result).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        }

        var history = await Get(false, "Owner");
        Check(history.GetArrayLength() == 1 && history[0].GetProperty("guestName").GetString() == "History", "legacy history and pending filter");
        Check(history[0].GetProperty("bookingOrigin").GetString() == "guest" &&
              !history[0].GetProperty("createdByAdmin").GetBoolean(), "legacy public origin");
        Check(history[0].GetProperty("hasCompletedVisit").GetBoolean() &&
            !history[0].TryGetProperty("customerProfileId", out _), "completed visit flag without profile id");
        var snapshotVisits = await Get(false, "Owner", "snapshot");
        Check(snapshotVisits.GetProperty("items")[0].GetProperty("hasCompletedVisit").GetBoolean(), "completed visit in revision snapshot");
        var kitchen = await Get(true, "Kitchen");
        var kitchenItems = kitchen[0].GetProperty("items");
        Check(kitchenItems.GetArrayLength() == 1 && kitchenItems[0].GetProperty("kind").GetString() == "Dish", "kitchen projection");
        Check(kitchen[0].GetProperty("reservation").GetProperty("tableIds")[0].GetString() == "A", "linked table");
        Check(kitchen[0].GetProperty("reservation").GetProperty("phone").ValueKind == JsonValueKind.Null &&
            kitchen[0].GetProperty("reservation").GetProperty("email").ValueKind == JsonValueKind.Null,
            "kitchen order projection excludes guest contact details");
        var bar = await Get(true, "Bar", "snapshot");
        Check(bar.GetProperty("items")[0].GetProperty("items")[0].GetProperty("kind").GetString() == "Drink", "bar projection");
        var waiter = await Get(false, "Waiter", "snapshot");
        Check(waiter.GetProperty("items").GetArrayLength() == 1, "waiter visibility");
        if (db.Database.IsNpgsql())
        {
            // Allow counters to settle before asserting a stable no-change token.
            await Task.Delay(1200);
            waiter = await Get(false, "Waiter", "snapshot");
            var token = waiter.GetProperty("revision").GetString();
            Check(token?.Length == 64, "PostgreSQL revision");
            var same = await Get(false, "Waiter", token);
            Check(same.GetProperty("unchanged").GetBoolean() && !same.TryGetProperty("items", out _), "unchanged skips rows");
            Check((await Get(false, "Waiter", token, 2)).TryGetProperty("items", out _), "different waiter");
            Check((await Get(false, "Owner", token)).TryGetProperty("items", out _), "different role");
        }
        else Check(waiter.GetProperty("revision").ValueKind == JsonValueKind.Null, "fallback without PostgreSQL");
        order.AssignedWaiterId = 2;
        await db.SaveChangesAsync();

        async Task<JsonElement> Changed(bool orders, string role, JsonElement snapshot)
        {
            var revision = snapshot.GetProperty("revision").GetString();
            for (int attempt = 0; attempt < 50; attempt++)
            {
                var response = await Get(orders, role, revision ?? "snapshot");
                if (response.TryGetProperty("items", out _)) return response;
                await Task.Delay(100);
            }
            throw new Exception("Admin list revision did not change");
        }
        Check((await Changed(false, "Waiter", waiter)).GetProperty("items").GetArrayLength() == 0, "claim removes reservation");
        var admin = await Get(false, "Owner", "snapshot");
        db.Reservations.Add(new Reservation { Status = "Approved", GuestName = "New" });
        await db.SaveChangesAsync();
        Check((await Changed(false, "Owner", admin)).GetProperty("items").GetArrayLength() == 2, "new booking");
        var before = await Get(true, "Kitchen", "snapshot");
        order.Items.Single(item => item.Kind == "Dish").Status = "Ready";
        await db.SaveChangesAsync();
        var after = await Changed(true, "Kitchen", before);
        Check(after.GetProperty("items")[0].GetProperty("items")[0].GetProperty("status").GetString() == "Ready", "item updated");
        var manual = new Reservation { GuestName = "Staff", Status = "Approved", CreatedByAdmin = true };
        var walkIn = new Reservation { GuestName = "Walk-in", Status = "Approved", IsWalkIn = true };
        var staffLegacy = new Reservation { GuestName = "Older staff", Status = "Approved", CreatedByAdminUserId = 4 };
        var offered = new Reservation { GuestName = "Offer", Status = "Approved" };
        db.Reservations.AddRange(manual, walkIn, staffLegacy, offered);
        await db.SaveChangesAsync();
        db.WaitlistEntries.Add(new() { Status = "booked", ReservationId = offered.Id });
        await db.SaveChangesAsync();
        var rows = (await Get(false, "Owner", "snapshot")).GetProperty("items").EnumerateArray()
            .ToDictionary(x => x.GetProperty("id").GetInt32(), x => x.GetProperty("bookingOrigin").GetString());
        Check(rows[manual.Id] == "staff" && rows[walkIn.Id] == "staff" && rows[staffLegacy.Id] == "staff" &&
              rows[offered.Id] == "waitlist" && rows[reservation.Id] == "guest",
            "distinguish guest bookings from staff entries and system-selected waitlist offers");

        if (postgres != null)
        {
            var plans = new FloorPlanService(db, tenant);
            await plans.SaveAsync((await plans.GetAsync()) with
            {
                Zones = [new("room", "Room")],
                Tables = [new("A", "room", 20, 20, 4, false, false, true),
                          new("B", "room", 40, 20, 4, false, false, true),
                          new("C", "room", 60, 20, 4, false, false, true)]
            });
            var date = DateOnly.FromDateTime(DateTime.UtcNow.AddDays(2));
            var guest = new Reservation
            {
                GuestName = "Original", Status = "Approved", GuestCount = 2,
                ReservedDate = date, ReservedTime = "19:00", Area = "room", Tables = [new() { TableCode = "A" }]
            };
            var bill = new DiningOrder { Reservation = guest, GuestName = guest.GuestName, TableLabel = "A" };
            db.DiningOrders.Add(bill);
            await db.SaveChangesAsync();

            async Task<IActionResult> Edit(bool full)
            {
                await using var terminal = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(postgres).Options);
                var controller = new ReservationsController(terminal, null!, null!, new(terminal), null!, new(terminal), null!, tenant, null!, null!)
                    { ControllerContext = new() { HttpContext = new DefaultHttpContext() } };
                controller.HttpContext.Items["AdminUser"] = new AdminPrincipal(1, "Staff", "staff@example.test", "Owner");
                return full ? await controller.UpdateReservation(guest.Id, new()
                {
                    ExpectedTableIds = ["A"], TableIds = ["C"], Area = "room", GuestName = "Edited",
                    ReservedDate = date, ReservedTime = "19:00", GuestCount = 2
                }) : await controller.UpdateTables(guest.Id, new() { ExpectedTableIds = ["A"], TableIds = ["B"] });
            }

            var results = await Task.WhenAll(Edit(false), Edit(true));
            var winner = results[0] is OkObjectResult ? "B" : "C";
            var name = winner == "B" ? "Original" : "Edited";
            var conflict = results.OfType<ConflictObjectResult>().Single();
            var payload = JsonSerializer.SerializeToElement(conflict.Value);
            Check(results.OfType<OkObjectResult>().Count() == 1 && conflict.StatusCode == 409 &&
                  payload.GetProperty("code").GetString() == "RESERVATION_TABLES_CHANGED" &&
                  payload.GetProperty("tableIds")[0].GetString() == winner,
                "concurrent move and edit must not silently overwrite each other");
            var snapshot = (await Get(false, "Owner")).EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == guest.Id);
            Check(snapshot.GetProperty("guestName").GetString() == name && snapshot.GetProperty("bookingOrigin").GetString() == "guest" &&
                  snapshot.GetProperty("tableIds")[0].GetString() == winner &&
                  await db.DiningOrders.AsNoTracking().AnyAsync(x => x.Id == bill.Id && x.GuestName == name && x.TableLabel == winner) &&
                  await db.AuditLogs.CountAsync(x => x.Entity == "Reservation" && x.EntityId == guest.Id.ToString()) == 1,
                "guest origin persists and only the winning edit changes the guest, bill, tables and audit");
            Console.WriteLine("PASS: PostgreSQL competing table move and full edit protect guest origin, orders and audit.");
        }
        Console.WriteLine($"PASS: admin list projections, booking origins, legacy history, role filters and live revisions ({db.Database.ProviderName})");
    }
}
