using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using SeatMap.Api.Data;

namespace SeatMap.Api.Application.Pickup;

// All pickup writers, including menu publication, take the same short lock in the
// resolved restaurant database. SQLite already starts an immediate transaction.
internal static class PickupWrite
{
    internal static async Task<IDbContextTransaction> BeginAsync(AppDbContext db, CancellationToken ct)
    {
        var transaction = await db.Database.BeginTransactionAsync(ct);
        try
        {
            if (db.Database.IsNpgsql())
                await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(17470199, 1)", ct);
            return transaction;
        }
        catch
        {
            await transaction.DisposeAsync();
            throw;
        }
    }
}
