using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;

namespace SeatMap.Api.Services.Customers;

internal sealed class BlacklistContacts
{
    private readonly HashSet<string> phones = [];
    private readonly HashSet<string> emails = [];

    public static async Task<BlacklistContacts> ReadAsync(AppDbContext db)
    {
        var index = new BlacklistContacts();
        foreach (var x in await db.BlacklistEntries.AsNoTracking().Select(x => new { x.Phone, x.Email }).ToListAsync())
        {
            index.phones.Add(CustomerIdentity.NormalizePhone(x.Phone));
            index.emails.Add(CustomerIdentity.NormalizeEmail(x.Email));
        }
        index.phones.Remove("");
        index.emails.Remove("");
        return index;
    }

    public bool Contains(string? phone, string? email) =>
        phones.Contains(CustomerIdentity.NormalizePhone(phone)) || emails.Contains(CustomerIdentity.NormalizeEmail(email));

    public static async Task RefreshAsync(AppDbContext db)
    {
        var index = await ReadAsync(db);
        var rows = await db.Reservations.AsNoTracking().Select(x => new { x.Id, x.Phone, x.Email, x.IsBlacklisted }).ToListAsync();
        foreach (var group in rows.Where(r => r.IsBlacklisted != index.Contains(r.Phone, r.Email)).GroupBy(r => !r.IsBlacklisted))
        {
            var ids = group.Select(r => r.Id).ToArray();
            await db.Reservations.Where(r => ids.Contains(r.Id))
                .ExecuteUpdateAsync(setters => setters.SetProperty(r => r.IsBlacklisted, group.Key));
        }
    }
}
