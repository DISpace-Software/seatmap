using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Controllers;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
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
        await ExerciseAsync(pg);
    }

    private static async Task ExerciseAsync(AppDbContext db)
    {
        Check(await db.Database.EnsureCreatedAsync(), "requires a fresh empty database");
        var tenant = new CurrentTenant();
        tenant.Resolve(new TenantDefinition { Id = "shift", Name = "Shift", Slug = "shift" });
        var reservation = new Reservation
        {
            GuestName = "History", Phone = "123", Email = "test@example.test", ReservedDate = new(2022, 1, 1), Status = "Approved",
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
        Console.WriteLine($"PASS: admin list projections, legacy history, role filters and live revisions ({db.Database.ProviderName})");
    }
}
