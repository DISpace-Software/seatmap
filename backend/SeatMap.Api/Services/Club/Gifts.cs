using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;

namespace SeatMap.Api.Services.Club;

// A gift reserves existing points. No card payment and no new points are issued.
public sealed class ClubGift
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid Sender { get; set; }
    public Guid? Recipient { get; set; }
    public int Amount { get; set; }
    public DateTime Created { get; set; }
    public DateTime? Closed { get; set; }
    public string Message { get; set; } = "";
}

public sealed class GiftService(AppDbContext db, ClubService club)
{
    public async Task<bool> Send(ClubMember sender, int amount, string message)
    {
        if (amount < 100 || amount > 10000 || amount > sender.Balance || message.Length > 120 ||
            sender.Until > club.Now || sender.Expires > club.Now && sender.Pass != null ||
            !(await club.Rules()).Enabled) return false;
        sender.Balance -= amount;
        sender.Revision++;
        db.Add(new ClubGift { Sender = sender.Id, Amount = amount, Message = message.Trim(), Created = club.Now });
        return await club.Save();
    }
    public async Task<bool> Receive(ClubMember member, Guid id, bool cancel)
    {
        var gift = await db.Set<ClubGift>().SingleOrDefaultAsync(x => x.Id == id);
        if (gift == null || gift.Closed != null || cancel != (gift.Sender == member.Id) ||
            !cancel && !(await club.Rules()).Enabled) return false;
        gift.Closed = club.Now;
        if (!cancel) gift.Recipient = member.Id;
        member.Balance = checked(member.Balance + gift.Amount);
        member.Revision++;
        return await club.Save();
    }
}
