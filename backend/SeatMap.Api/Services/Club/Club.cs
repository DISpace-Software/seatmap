using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;

namespace SeatMap.Api.Services.Club;

public sealed class ClubRules
{
    public int Id { get; set; } = 1;
    public bool Enabled { get; set; }
    public int Member { get; set; } = 3;
    public int Silver { get; set; } = 5;
    public int Gold { get; set; } = 7;
    public int Platinum { get; set; } = 10;
    public int LunchReward { get; set; }
    public int Revision { get; set; }
    public string Offer { get; set; } = "";
    public int Rate(int visits) => visits switch { >= 30 => Platinum, >= 15 => Gold, >= 5 => Silver, _ => Member };
    public bool Valid() => 0 <= Member && Member <= Silver && Silver <= Gold && Gold <= Platinum && Platinum <= 25
        && LunchReward is >= 0 and <= 5000 && Offer is { Length: <= 160 };
}
public sealed class ClubMember
{
    public Guid Id { get; set; }
    public int Revision { get; set; }
    public int Balance { get; set; }
    public int Visits { get; set; }
    public int Lunches { get; set; }
    public long Paid { get; set; }
    public bool LunchNews { get; set; }
    public string Preferences { get; set; } = "";
    public string FavoriteTable { get; set; } = "";
    public string? Pass { get; set; }
    public DateTime Expires { get; set; }
    public int Allowance { get; set; }
    public Guid? Visit { get; set; }
    public string TableLabel { get; set; } = "";
    public DateTime Until { get; set; }
}
public sealed class ClubEntry
{
    public Guid Id { get; set; }
    public Guid MemberId { get; set; }
    public int StaffId { get; set; }
    public string Receipt { get; set; } = "";
    public int Bill { get; set; }
    public int Redeemed { get; set; }
    public int Earned { get; set; }
    public int Reward { get; set; }
    public int Rate { get; set; }
    public bool Lunch { get; set; }
    public DateTime At { get; set; }
}
public sealed class ClubCall
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid Visit { get; set; }
    public string TableLabel { get; set; } = "";
    public string Kind { get; set; } = "";
    public DateTime At { get; set; }
    public DateTime? Accepted { get; set; }
    public DateTime? Done { get; set; }
    public int? StaffId { get; set; }
}
public static class ClubModel
{
    public static void Configure(ModelBuilder model)
    {
        model.Entity<ClubRules>().ToTable("ClubRules").Property(x => x.Revision).IsConcurrencyToken();
        var members = model.Entity<ClubMember>().ToTable("ClubMembers");
        members.Property(x => x.Revision).IsConcurrencyToken();
        members.HasIndex(x => x.Pass).IsUnique();
        members.HasIndex(x => x.Visit).IsUnique();
        var entries = model.Entity<ClubEntry>().ToTable("ClubEntries");
        entries.HasIndex(x => x.Receipt).IsUnique();
        entries.HasIndex(x => new { x.MemberId, x.At });
        var gifts = model.Entity<ClubGift>().ToTable("ClubGifts");
        gifts.Property(x => x.Closed).IsConcurrencyToken();
        gifts.HasIndex(x => new { x.Sender, x.Created });
        gifts.HasIndex(x => new { x.Recipient, x.Created });
        var calls = model.Entity<ClubCall>().ToTable("ClubCalls");
        calls.Property(x => x.StaffId).IsConcurrencyToken();
        calls.HasIndex(x => new { x.Visit, x.At });
    }
}
public sealed record Settlement(Guid Visit, string Receipt, int Bill, int Redeemed, bool Lunch);
public sealed class ClubService(AppDbContext db, TimeProvider clock)
{
    public DateTime Now => clock.GetUtcNow().UtcDateTime;
    public async Task<ClubRules> Rules() => await db.Set<ClubRules>().SingleOrDefaultAsync() ?? new ClubRules();
    public async Task<bool> Save()
    {
        try { await db.SaveChangesAsync(); return true; }
        catch (DbUpdateException) { db.ChangeTracker.Clear(); return false; }
    }
    public async Task<bool> Open(string pass, string table)
    {
        if (pass.Length != 32 || table.Trim().Length is < 1 or > 24 || !(await Rules()).Enabled) return false;
        var m = await db.Set<ClubMember>().SingleOrDefaultAsync(x => x.Pass == pass);
        if (m == null || m.Expires <= Now || m.Until > Now) return false;
        m.Pass = null; m.Visit = Guid.NewGuid(); m.Until = Now.AddHours(4); m.TableLabel = table.Trim(); m.Revision++;
        return await Save();
    }
    public async Task<bool> Close(ClubMember m)
    {
        var calls = await db.Set<ClubCall>().Where(x => x.Visit == m.Visit && x.Done == null).ToListAsync();
        foreach (var c in calls) c.Done = Now;
        m.Visit = null; m.TableLabel = ""; m.Until = Now; m.Allowance = 0; m.Pass = null; m.Revision++;
        return await Save();
    }
    public async Task<bool> Settle(Settlement s, int staff)
    {
        var rules = await Rules();
        var receipt = s.Receipt?.Trim().ToUpperInvariant();
        if (!rules.Enabled || receipt is not { Length: >= 1 and <= 64 } ||
            !receipt.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '/' or '.') ||
            s.Bill is < 1 or > 1000000 || s.Redeemed < 0 || s.Redeemed > s.Bill) return false;
        var m = await db.Set<ClubMember>().SingleOrDefaultAsync(x => x.Visit == s.Visit);
        if (m == null || m.Until <= Now || s.Redeemed > Math.Min(m.Allowance, m.Balance)) return false;
        var paid = s.Bill - s.Redeemed;
        var rate = rules.Rate(m.Visits);
        var earned = (paid * rate + 50) / 100;
        var lunch = s.Lunch && paid > 0;
        var reward = lunch && (m.Lunches + 1) % 10 == 0 ? rules.LunchReward : 0;
        db.Add(new ClubEntry
        {
            Id = s.Visit,
            MemberId = m.Id,
            StaffId = staff,
            Receipt = receipt,
            Bill = s.Bill,
            Redeemed = s.Redeemed,
            Earned = earned,
            Reward = reward,
            Rate = rate,
            Lunch = lunch,
            At = Now
        });
        m.Balance = checked(m.Balance + earned + reward - s.Redeemed);
        m.Paid += paid;
        if (paid > 0) m.Visits++;
        if (lunch) m.Lunches++;
        return await Close(m);
    }
}
