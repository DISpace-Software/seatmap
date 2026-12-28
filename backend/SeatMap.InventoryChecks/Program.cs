using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using SeatMap.Api.Controllers;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services;

var checks = 0;
void Check(bool ok, string description)
{
    if (!ok) throw new Exception(description);
    Console.WriteLine("PASS " + description);
    checks++;
}

await using var sqlite = new SqliteConnection("Data Source=:memory:");
var options = new DbContextOptionsBuilder<AppDbContext>();
var postgres = Environment.GetEnvironmentVariable("INVENTORY_TEST_POSTGRES");
if (string.IsNullOrEmpty(postgres))
{
    await sqlite.OpenAsync();
    options.UseSqlite(sqlite);
}
else
{
    var config = new Npgsql.NpgsqlConnectionStringBuilder(postgres);
    if (config.Database?.StartsWith("seatmap_inventory_checks_", StringComparison.Ordinal) != true ||
        (config.Host is not ("127.0.0.1" or "localhost" or "::1") && config.Host?.StartsWith('/') != true))
        throw new InvalidOperationException("Use an isolated local seatmap_inventory_checks_* database.");
    options.UseNpgsql(postgres);
}

AppDbContext Open() => new(options.Options);

ControllerContext User()
{
    var context = new DefaultHttpContext();
    context.Items["AdminUser"] = new AdminPrincipal(42, "Test", "test@example.test", AdminRoleAccess.Owner);
    return new ControllerContext { HttpContext = context };
}

DiningOrdersController Orders(AppDbContext db) =>
    new(db, new AuditService(db), new InventoryConsumptionService(db)) { ControllerContext = User() };

async Task<IActionResult> FinalizeAsync(int id, string status = "Paid")
{
    await using var db = Open();
    return await Orders(db).UpdateStatus(id, new() { Status = status });
}

var flour = new InventoryItem { Name = "Flour", CurrentQuantity = 200m };
var salt = new InventoryItem { Name = "Salt", CurrentQuantity = 50m };
var dish = new MenuItem { NameBg = "Dish", Price = 3m };
var reservation = new Reservation { GuestName = "Test", IsArrived = true, ReservedDate = new(2026, 12, 16) };

await using var read = Open();
if (!await read.Database.EnsureCreatedAsync())
    throw new InvalidOperationException("Inventory checks require an empty database.");

read.InventoryItems.AddRange(flour, salt);
read.MenuItems.Add(dish);
read.Reservations.Add(reservation);
await read.SaveChangesAsync();

DiningOrder Meal() => new()
{
    ReservationId = reservation.Id,
    TableLabel = "1",
    Items = [new()
    {
        Name = dish.NameBg, MenuItemId = dish.Id, Quantity = 2,
        InventoryExtras = [new() { InventoryItemId = flour.Id, Quantity = .5m }]
    }]
};

read.MenuItemRecipeIngredients.AddRange(
    new() { MenuItemId = dish.Id, InventoryItemId = flour.Id, Quantity = 1.5m },
    new() { MenuItemId = dish.Id, InventoryItemId = salt.Id, Quantity = .25m });
var meal = Meal();
read.DiningOrders.Add(meal);
await read.SaveChangesAsync();
read.ChangeTracker.Clear();

Task<decimal> Balance(int id) => read.InventoryItems.AsNoTracking().Where(x => x.Id == id)
    .Select(x => x.CurrentQuantity).SingleAsync();
Task<DiningOrder> ReadOrder(int id) => read.DiningOrders.AsNoTracking().SingleAsync(x => x.Id == id);

// Fail *after* the status and movements have been saved, at the subsequent audit write.
var failing = new DbContextOptionsBuilder<AppDbContext>(options.Options).AddInterceptors(new FailAudit());
await using (var db = new AppDbContext(failing.Options))
{
    try
    {
        await Orders(db).UpdateStatus(meal.Id, new() { Status = "Paid" });
        throw new Exception("Expected audit failure");
    }
    catch (InjectedFailure) { }
}
Check((await ReadOrder(meal.Id)) is { Status: "New", InventoryConsumedAtUtc: null } &&
      !await read.InventoryMovements.AnyAsync() && !await read.AuditLogs.AnyAsync() &&
      await Balance(flour.Id) == 200m && await Balance(salt.Id) == 50m,
    "Audit failure rolls back the status, marker, stock and movements");

Check(await FinalizeAsync(meal.Id) is OkObjectResult && await FinalizeAsync(meal.Id, "Completed") is OkObjectResult,
    "Paid can be retried as Completed");
Check((await ReadOrder(meal.Id)) is { Status: "Completed", InventoryConsumedAtUtc: not null } &&
      await Balance(flour.Id) == 196m && await Balance(salt.Id) == 49.5m &&
      await read.InventoryMovements.CountAsync() == 2 &&
      await read.InventoryMovements.AnyAsync(x => x.InventoryItemId == flour.Id && x.Quantity == -4m && x.AdminUserId == 42),
    "Two portions, recipe and extras deduct once with one movement per ingredient");

await using (var db = Open())
{
    var orders = Orders(db);
    var itemId = meal.Items.Single().Id;
    Check(await orders.UpdateItemQuantity(itemId, new() { Quantity = 4 }) is ConflictObjectResult &&
          await orders.AddOrderItem(meal.Id, new() { Name = "Dish", Quantity = 1 }) is ConflictObjectResult &&
          await orders.AddItemInventoryExtra(itemId, new() { InventoryItemId = salt.Id, Quantity = 1m }) is ConflictObjectResult &&
          await orders.UpdateStatus(meal.Id, new() { Status = "Preparing" }) is ConflictObjectResult,
        "Stale quantity, item, extra and reopen requests cannot change a closed order");
    Check(await orders.UpdateItemStatus(itemId, new() { Status = "Done" }) is OkObjectResult &&
          (await ReadOrder(meal.Id)).Status == "Completed",
        "Late kitchen action preserves the final order status");
    Check(await orders.AddReservationItem(reservation.Id, new() { Name = "Tea", Quantity = 1 }) is OkObjectResult &&
          await read.DiningOrders.CountAsync(x => x.ReservationId == reservation.Id) == 2,
        "Later reservation items start a new order");
}
var teaId = await read.DiningOrders.Where(x => x.Id != meal.Id).Select(x => x.Id).SingleAsync();
Check(await FinalizeAsync(teaId) is OkObjectResult &&
      (await ReadOrder(teaId)).InventoryConsumedAtUtc.HasValue &&
      !await read.InventoryMovements.AnyAsync(x => x.DiningOrderId == teaId) &&
      await read.AuditLogs.AnyAsync(x => x.Action == "update-status" && x.AfterJson!.Contains("No recipes")),
    "A no-recipe order is marked, audited and has no movements");

async Task<IActionResult> ReceiptAsync(decimal quantity)
{
    await using var db = Open();
    var inventory = new InventoryController(db, new AuditService(db), new InventoryRecipeSeedService(db))
        { ControllerContext = User() };
    return await inventory.CreateAdjustment(new() { InventoryItemId = flour.Id, Quantity = quantity, Type = "Receipt" });
}

async Task<IActionResult> ConfirmAuditAsync(int id)
{
    await using var db = Open();
    var audits = new InventoryAuditsController(db, new AuditService(db)) { ControllerContext = User() };
    return await audits.ConfirmAudit(id, new());
}

var draft = new InventoryAudit
{
    Lines = [new() { InventoryItemId = flour.Id, ExpectedQuantity = 196m, ActualQuantity = 195m }]
};
read.InventoryAudits.Add(draft);
await read.SaveChangesAsync();
Check(await ReceiptAsync(4m) is OkObjectResult && await ConfirmAuditAsync(draft.Id) is ConflictObjectResult &&
      await Balance(flour.Id) == 200m && !await read.InventoryMovements.AnyAsync(x => x.InventoryAuditId == draft.Id),
    "A stale count cannot overwrite a more recent receipt");

await using (var db = Open())
{
    var inventory = new InventoryController(db, new AuditService(db), new InventoryRecipeSeedService(db))
        { ControllerContext = User() };
    Check(await inventory.UpdateItem(flour.Id, new()
    {
        Name = flour.Name, Category = "Test", CurrentQuantity = 196m, ExpectedQuantity = 196m
    }) is ConflictObjectResult && await Balance(flour.Id) == 200m,
        "Editing a stale ingredient cannot overwrite a recent receipt");
}

// Creating another bill after a payment must not silently transfer the table.
var assigned = new DiningOrder
{
    ReservationId = reservation.Id, Status = "Paid", InventoryConsumedAtUtc = DateTime.UtcNow,
    AssignedWaiterId = 17
};
read.DiningOrders.Add(assigned);
await read.SaveChangesAsync();
await using (var db = Open())
{
    var orders = Orders(db);
    orders.HttpContext.Items["AdminUser"] = new AdminPrincipal(18, "Other", "other@example.test", AdminRoleAccess.Waiter);
    Check(await orders.ClaimReservation(reservation.Id) is ConflictObjectResult &&
          await orders.AddReservationItem(reservation.Id, new() { Name = "Tea", Quantity = 1 }) is ForbidResult,
        "An existing table assignment survives closing its bill");
    orders.HttpContext.Items["AdminUser"] = new AdminPrincipal(17, "Waiter", "waiter@example.test", AdminRoleAccess.Waiter);
    Check(await orders.ClaimReservation(reservation.Id) is OkObjectResult &&
          await read.DiningOrders.AnyAsync(x => x.Status == "Seen" && x.AssignedWaiterId == 17) &&
          (await ReadOrder(assigned.Id)).Status == "Paid",
        "The assigned waiter can claim a new bill without reopening the old one");
}

if (read.Database.IsNpgsql())
{
    // Hold the empty reservation until both requests are waiting on a lock.
    // Without a parent lock both would see no bills and attempt competing inserts.
    async Task TestFirstBillAsync(bool competingWaiters)
    {
        var table = new Reservation { GuestName = "First bill", IsArrived = true, ReservedDate = reservation.ReservedDate };
        read.Reservations.Add(table);
        await read.SaveChangesAsync();
        await using var left = Open();
        await using var right = Open();
        await left.Database.OpenConnectionAsync();
        await right.Database.OpenConnectionAsync();
        var leftPid = ((Npgsql.NpgsqlConnection)left.Database.GetDbConnection()).ProcessID;
        var rightPid = ((Npgsql.NpgsqlConnection)right.Database.GetDbConnection()).ProcessID;
        var claim = Orders(left);
        var other = Orders(right);
        claim.HttpContext.Items["AdminUser"] = new AdminPrincipal(17, "Waiter", "waiter@example.test", AdminRoleAccess.Waiter);
        other.HttpContext.Items["AdminUser"] = competingWaiters
            ? new AdminPrincipal(18, "Other", "other@example.test", AdminRoleAccess.Waiter)
            : claim.HttpContext.Items["AdminUser"];

        await using var barrier = await read.Database.BeginTransactionAsync();
        await read.Database.ExecuteSqlInterpolatedAsync($"""SELECT "Id" FROM "Reservations" WHERE "Id" = {table.Id} FOR UPDATE""");
        var first = claim.ClaimReservation(table.Id);
        var second = competingWaiters
            ? other.ClaimReservation(table.Id)
            : other.AddReservationItem(table.Id, new() { Name = "Tea", Quantity = 1, UnitPrice = 3m });
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        while (!await read.Database.SqlQuery<bool>($"""
            SELECT cardinality(pg_blocking_pids({leftPid})) > 0
                AND cardinality(pg_blocking_pids({rightPid})) > 0 AS "Value"
            """).SingleAsync(timeout.Token))
            await Task.Delay(10, timeout.Token);
        await barrier.CommitAsync();
        var replies = await Task.WhenAll(first, second);
        var bill = await read.DiningOrders.AsNoTracking().Include(x => x.Items)
            .SingleAsync(x => x.ReservationId == table.Id);
        if (competingWaiters)
            Check(replies.Count(x => x is OkObjectResult) == 1 && replies.Count(x => x is ConflictObjectResult) == 1 &&
                  bill.AssignedWaiterId == (replies[0] is OkObjectResult ? 17 : 18),
                "PostgreSQL competing first claims assign exactly one waiter and one bill");
        else
            Check(replies.All(x => x is OkObjectResult) && bill.AssignedWaiterId == 17 &&
                  bill.Items.Single().Name == "Tea" && bill.TotalPrice == 3m,
                "PostgreSQL simultaneous first claim and addition share one bill");
    }
    await TestFirstBillAsync(competingWaiters: true);
    await TestFirstBillAsync(competingWaiters: false);

    var meals = Enumerable.Range(0, 6).Select(_ => Meal()).ToArray();
    read.DiningOrders.AddRange(meals);
    await read.SaveChangesAsync();
    var paid = await Task.WhenAll(meals.SelectMany(x => new[] { FinalizeAsync(x.Id), FinalizeAsync(x.Id) })
        .Concat(Enumerable.Range(0, 3).Select(_ => ReceiptAsync(2m))));
    var ids = meals.Select(x => x.Id).ToArray();
    Check(paid.All(x => x is OkObjectResult) && await Balance(flour.Id) == 182m && await Balance(salt.Id) == 46.5m &&
          await read.InventoryMovements.CountAsync(x => ids.Contains(x.DiningOrderId ?? 0)) == 12,
        "PostgreSQL overlapping sales, duplicate payments and receipts preserve every delta");
    var count = new InventoryAudit
    {
        Lines = [new() { InventoryItemId = flour.Id, ExpectedQuantity = 182m, ActualQuantity = 181m }]
    };
    read.InventoryAudits.Add(count);
    await read.SaveChangesAsync();
    var results = await Task.WhenAll(ConfirmAuditAsync(count.Id), ConfirmAuditAsync(count.Id));
    Check(results.Count(x => x is OkObjectResult) == 1 && results.Count(x => x is ConflictObjectResult) == 1 &&
          await Balance(flour.Id) == 181m && await read.InventoryMovements.CountAsync(x => x.InventoryAuditId == count.Id) == 1,
        "PostgreSQL concurrent audit confirmation posts exactly one correction");

    var pending = Meal();
    read.DiningOrders.Add(pending);
    await read.SaveChangesAsync();
    var lineId = pending.Items.Single().Id;
    await using var shift = Open();
    var race = await Task.WhenAll(FinalizeAsync(pending.Id),
        Orders(shift).UpdateItemQuantity(lineId, new() { Quantity = 3 }));
    var portions = await read.DiningOrderItems.AsNoTracking().Where(x => x.Id == lineId)
        .Select(x => x.Quantity).SingleAsync();
    Check(race[0] is OkObjectResult &&
          ((race[1] is OkObjectResult && portions == 3) || (race[1] is ConflictObjectResult && portions == 2)) &&
          await Balance(flour.Id) == 181m - 2m * portions && await Balance(salt.Id) == 46.5m - .25m * portions,
        "PostgreSQL closing stock corresponds to the winning item quantity");
}

await using (var db = Open())
{
    var cancelled = Meal();
    cancelled.Status = "Cancelled";
    db.DiningOrders.Add(cancelled);
    await db.SaveChangesAsync();
    var orders = Orders(db);
    var line = cancelled.Items.Single().Id;
    Check(await orders.UpdateStatus(cancelled.Id, new() { Status = "Paid" }) is ConflictObjectResult &&
          await orders.UpdateItemStatus(line, new() { Status = "Ready" }) is ConflictObjectResult &&
          await orders.UpdateItemQuantity(line, new() { Quantity = 3 }) is ConflictObjectResult,
        "Cancelled orders reject payment, kitchen updates and quantity changes");
}

Console.WriteLine($"Inventory: {checks} checks passed ({read.Database.ProviderName})");

sealed class InjectedFailure : Exception { }

sealed class FailAudit : SaveChangesInterceptor
{
    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData, InterceptionResult<int> result, CancellationToken cancellationToken = default)
    {
        if (eventData.Context!.ChangeTracker.Entries<AuditLog>().Any(x => x.State == EntityState.Added))
            throw new InjectedFailure();
        return ValueTask.FromResult(result);
    }
}
