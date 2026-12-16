using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using SeatMap.Api.Data;
using SeatMap.Api.Models;

namespace SeatMap.Api.Services;

// Lock the parent before loading its lines. A transaction waiting on a simultaneous
// payment must read the committed marker and items, not the pre-payment snapshot.
// SQLite uses the provider's immediate write transaction in local checks.
internal static class InventoryWriteTransaction
{
    internal static Task<IDbContextTransaction> ForOrderAsync(AppDbContext db, int id) =>
        BeginAsync(db, $"""SELECT "Id" FROM "DiningOrders" WHERE "Id" = {id} FOR UPDATE""");

    internal static Task<IDbContextTransaction> ForItemAsync(AppDbContext db, int itemId) =>
        BeginAsync(db, $"""
            SELECT "Id" FROM "DiningOrders"
            WHERE "Id" = (SELECT "DiningOrderId" FROM "DiningOrderItems" WHERE "Id" = {itemId})
            FOR UPDATE
            """);

    // An empty bill list provides no row to lock. Always lock the reservation first
    // so competing first claims and additions share the same bill.
    internal static Task<IDbContextTransaction> ForReservationAsync(AppDbContext db, int reservationId) =>
        BeginAsync(db, $"""
            SELECT "Id" FROM "Reservations" WHERE "Id" = {reservationId} FOR UPDATE;
            SELECT "Id" FROM "DiningOrders" WHERE "ReservationId" = {reservationId}
            ORDER BY "Id" FOR UPDATE
            """);

    internal static Task<IDbContextTransaction> ForAuditAsync(AppDbContext db, int id) =>
        BeginAsync(db, $"""SELECT "Id" FROM "InventoryAudits" WHERE "Id" = {id} FOR UPDATE""");

    private static async Task<IDbContextTransaction> BeginAsync(AppDbContext db, FormattableString lockRows)
    {
        var transaction = await db.Database.BeginTransactionAsync();
        try
        {
            if (db.Database.IsNpgsql())
                await db.Database.ExecuteSqlInterpolatedAsync(lockRows);
            return transaction;
        }
        catch
        {
            await transaction.DisposeAsync();
            throw;
        }
    }

    // Different orders and manual adjustments can share ingredients. Always lock
    // them in the same order, then compute deltas from the locked stock levels.
    internal static Task<List<InventoryItem>> LoadIngredientsAsync(AppDbContext db, int[] ids)
    {
        if (db.Database.CurrentTransaction == null)
            throw new InvalidOperationException("Updating stock requires a transaction.");

        return db.Database.IsNpgsql()
            ? db.InventoryItems.FromSql($"""
                SELECT * FROM "InventoryItems" WHERE "Id" = ANY({ids}) ORDER BY "Id" FOR UPDATE
                """).ToListAsync()
            : db.InventoryItems.Where(x => ids.Contains(x.Id)).ToListAsync();
    }
}
