using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Models;
using static SeatMap.Api.Application.Pickup.PickupProblem;

namespace SeatMap.Api.Application.Pickup;

public sealed record GroupAction(string Action, Guid Id, Guid Secret, string? Name = null, string? Title = null,
    string? Slot = null, int Minutes = 0, int Budget = 0, int Version = 0, PickupItem[]? Items = null,
    string? Revision = null, string? Phone = null, int Total = 0, string? Note = null, bool LunchOnly = false);
internal sealed record Portion(string Name, OrderLine[] Items, string Note);
internal sealed record PackingList(string Title, Portion[] People);

public sealed partial class PickupOrderService
{
    private sealed record Member(string Hash, Portion Portion, string? Revision);
    private sealed record Basket(string Title, string Date, string Slot, DateTime Deadline, int Budget,
        int Discount, bool LunchOnly, List<Member> Members, int Version = 1, bool Locked = false, bool Placed = false);

    private static string Label(string? text)
    {
        if (text?.Trim() is not { Length: >= 2 and <= 48 } label || label.Any(char.IsControl)) throw Invalid();
        return label;
    }

    // Derive a separate receipt credential without storing it in the shared basket.
    private static Guid ReceiptSecret(Guid id, Guid host) =>
        new(Convert.FromHexString(Hash($"group-receipt:{id:N}:{host:N}")).AsSpan(0, 16));

    private static object View(Guid id, Basket group, string hash, Guid secret, DateTime now)
    {
        var host = group.Members[0].Hash == hash;
        return new {
            id, host, group.Title, group.Date, group.Slot, group.Budget, group.Discount, group.Deadline,
            group.Version, group.LunchOnly, now, locked = group.Locked || now >= group.Deadline,
            group.Placed, token = host && group.Placed ? ReceiptSecret(id, secret) : (Guid?)null,
            people = group.Members.Where(m => host || m.Hash == hash).Select(m => new {
                mine = m.Hash == hash, m.Portion.Name, m.Portion.Items, m.Portion.Note, m.Revision
            }).ToArray()
        };
    }

    internal async Task<object> GroupAsync(GroupAction a, CancellationToken ct)
    {
        const string prefix = "pickup:group:v1:";
        if (a.Secret == Guid.Empty || a.Id == a.Secret) throw Invalid();
        var hash = Hash(a.Secret.ToString("N"));
        bool create = a.Action == "create";
        var id = create ? Guid.NewGuid() : a.Id;
        var key = prefix + id.ToString("N");
        await using var tx = a.Action == "read" ? null : await PickupWrite.BeginAsync(db, ct);
        var now = time.GetUtcNow().UtcDateTime;
        var member = () => new Member(hash, new(Label(a.Name), [], ""), null);
        AppSetting row;
        Basket g;
        PickupReceipt? receipt = null;
        if (create)
        {
            var c = await catalog.GetAsync("bg", true, ct);
            if (!c.PickupEnabled || a.Slot == null || !c.Slots.Contains(a.Slot) ||
                a.Minutes is < 1 or > 720 || a.Budget is < 0 or > 1000000 ||
                (a.LunchOnly && (c.Lunch?.Dishes.Length is not > 0 ||
                    string.CompareOrdinal(a.Slot, c.LunchStart) < 0 || string.CompareOrdinal(a.Slot, c.LunchEnd) >= 0)))
                throw Conflict("SLOT_UNAVAILABLE");
            var deadline = now.AddMinutes(a.Minutes);
            if (TimeOnly.ParseExact(a.Slot, "HH:mm") - TimeOnly.ParseExact(c.Now, "HH:mm") <= TimeSpan.FromMinutes(a.Minutes + c.LeadMinutes + 5)
                || string.CompareOrdinal(a.Slot, c.Now) <= 0) throw Conflict("SLOT_UNAVAILABLE");
            g = new(Label(a.Title), c.Date, a.Slot, deadline, a.Budget, c.DiscountPercent, a.LunchOnly, [member()]);
            var cutoff = now.AddDays(-1);
            await db.AppSettings.Where(x => x.Key.StartsWith(prefix) && x.UpdatedAtUtc < cutoff).ExecuteDeleteAsync(ct);
            row = new AppSetting { Key = key };
            db.AppSettings.Add(row);
        }
        else
        {
            row = await db.AppSettings.SingleOrDefaultAsync(x => x.Key == key, ct) ?? throw Missing();
            g = JsonSerializer.Deserialize<Basket>(row.Value, Json) ?? throw Missing();
            if (now >= g.Deadline.AddDays(1)) throw Missing();
            int index = g.Members.FindIndex(m => m.Hash == hash);
            if (index < 0 && a.Action != "join") throw Missing();
            if (a.Action == "read" || (a.Action == "join" && index >= 0) ||
                (a.Action == "checkout" && index == 0 && g.Placed))
                return View(id, g, hash, a.Secret, now);
            if (g.Placed) throw Conflict("GROUP_CLOSED");
            if (a.Action is "join" or "save")
            {
                if (g.Locked || now >= g.Deadline) throw Conflict("GROUP_CLOSED");
                if (a.Action == "join")
                {
                    if (g.Members.Count >= 30) throw Conflict("GROUP_FULL");
                    var next = member();
                    if (g.Members.Any(m => string.Equals(m.Portion.Name, next.Portion.Name, StringComparison.OrdinalIgnoreCase)))
                        throw Conflict("NAME_TAKEN");
                    g.Members.Add(next);
                }
                else
                {
                    var mine = g.Members[index];
                    if (a.Items == null || a.Note?.Length > 120 || a.Note?.Any(char.IsControl) == true) throw Invalid();
                    OrderLine[] lines = [];
                    if (a.Items.Length > 0)
                    {
                        var input = Validate(new(Guid.NewGuid(), mine.Portion.Name, "0000000", "", g.Date, g.Slot,
                            a.Items, null, a.Revision, g.Discount, 0));
                        if (g.LunchOnly && input.Items.Any(x => !IsLunch(x))) throw Invalid();
                        lines = Quote(input, await catalog.GetAsync("bg", true, ct));
                        if (g.Budget > 0 && lines.Sum(x => (long)x.PriceMinor!.Value * x.Quantity) > g.Budget)
                            throw Conflict("BUDGET");
                    }
                    g.Members[index] = mine with {
                        Portion = new(mine.Portion.Name, lines, a.Note?.Trim() ?? ""),
                        Revision = lines.Any(x => x.Key.StartsWith("lunch:")) ? a.Revision : null
                    };
                    Merge(g);
                }
            }
            else
            {
                if (index != 0) throw Missing();
                if (g.Version != a.Version) throw Conflict("GROUP_CHANGED");
                if (a.Action == "lock") g = g with { Locked = true };
                else if (a.Action == "checkout")
                {
                    var token = ReceiptSecret(id, a.Secret);
                    var items = Merge(g);
                    var revision = g.Members.Select(m => m.Revision).FirstOrDefault(r => r != null);
                    var request = Validate(new(token, g.Members[0].Portion.Name, a.Phone!, "", g.Date, g.Slot,
                        items, null, revision, g.Discount, a.Total));
                    var people = g.Members.Select(m => m.Portion).Where(p => p.Items.Length > 0).ToArray();
                    var secret = token.ToString("N");
                    receipt = await StoreAsync(request, ReceiptId(secret), secret, Hash(JsonSerializer.Serialize(request, Json)),
                        new(g.Title, people), ct);
                    g = g with { Locked = true, Placed = true };
                }
                else throw Invalid();
            }
            g = g with { Version = g.Version + 1 };
        }
        row.Value = JsonSerializer.Serialize(g, Json);
        row.UpdatedAtUtc = now;
        await db.SaveChangesAsync(ct);
        await tx!.CommitAsync(ct);
        if (receipt != null) await NotifyAsync(receipt);
        return View(id, g, hash, a.Secret, now);
    }

    private static PickupItem[] Merge(Basket g)
    {
        if (g.Members.Where(m => m.Revision != null).Select(m => m.Revision).Distinct().Count() > 1)
            throw Conflict("ITEM_UNAVAILABLE");
        var items = g.Members.SelectMany(m => m.Portion.Items).GroupBy(i => i.Key).Select(lines =>
        {
            var price = lines.First().PriceMinor!.Value;
            if (lines.Any(i => i.PriceMinor != price)) throw Conflict("PRICE_CHANGED");
            return new PickupItem(lines.Key, lines.Sum(i => i.Quantity), price);
        }).ToArray();
        if (items.Length > 40 || items.Any(i => i.Quantity > 20)) throw Conflict("GROUP_FULL");
        return items;
    }
}
