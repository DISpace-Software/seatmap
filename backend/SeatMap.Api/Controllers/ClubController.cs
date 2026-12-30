using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;
using SeatMap.Api.Filters;
using SeatMap.Api.Platform.Auth;
using SeatMap.Api.Platform.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Club;

namespace SeatMap.Api.Controllers;

[ApiController, Route("api/v1/restaurants/{restaurantId}/club"), RequestSizeLimit(4096)]
[GuestPlatformAvailable, GuestAuthErrors, GuestAuthorize, EnableRateLimiting("guest-reservations")]
public sealed class ClubController(AppDbContext db) : ControllerBase
{
    private readonly ClubService club = new(db, TimeProvider.System);
    private Guid Guest => ((GuestSession)HttpContext.Items[typeof(GuestSession)]!).Profile.Id;

    [HttpGet]
    public async Task<IActionResult> Card()
    {
        var rules = await club.Rules();
        var m = await db.Set<ClubMember>().FindAsync(Guest);
        if (m == null) return Ok(new { rules, joined = false });
        var history = await db.Set<ClubEntry>().Where(x => x.MemberId == Guest).OrderByDescending(x => x.At)
            .Take(50).Select(x => new { x.At, x.Bill, x.Redeemed, x.Earned, x.Reward, x.Lunch }).ToListAsync();
        var gifts = await db.Set<ClubGift>().Where(x => x.Sender == Guest || x.Recipient == Guest)
            .OrderBy(x => x.Closed != null).ThenByDescending(x => x.Created).Take(100)
            .Select(x => new { code = x.Closed == null ? (Guid?)x.Id : null, sent = x.Sender == Guest, cancelled = x.Closed != null && x.Recipient == null, x.Amount, x.Message, x.Created }).ToListAsync();
        var active = m.Until > club.Now && m.Visit != null;
        var calls = await db.Set<ClubCall>().Where(x => active && x.Visit == m.Visit)
            .OrderByDescending(x => x.At).Take(12).Select(x => new { x.Kind, x.At, x.Accepted, x.Done }).ToListAsync();
        return Ok(new
        {
            rules,
            joined = true,
            m.Balance,
            m.Paid,
            m.Visits,
            m.Lunches,
            m.LunchNews,
            m.Preferences,
            m.FavoriteTable,
            active,
            gifts,
            tableLabel = active ? m.TableLabel : null,
            history,
            calls,
            m.Revision
        });
    }
    public sealed record ActionRequest(string Action, int Revision = 0, int Allowance = 0, string Value = "", string FavoriteTable = "", bool LunchNews = false);
    [HttpPost]
    public async Task<IActionResult> Change(ActionRequest r)
    {
        var m = await db.Set<ClubMember>().FindAsync(Guest);
        if (!(await club.Rules()).Enabled && r.Action is not ("leave" or "cancelGift")) return Conflict();
        if (r.Action == "join" && m == null) db.Add(new ClubMember { Id = Guest });
        else if (m == null || m.Revision != r.Revision) return Conflict();
        else if (r.Action == "gift") return await new GiftService(db, club).Send(m, r.Allowance, r.Value) ? Ok(new { ok = true }) : Conflict();
        else if (r.Action is "claim" or "cancelGift" && Guid.TryParse(r.Value, out var id))
            return await new GiftService(db, club).Receive(m, id, r.Action == "cancelGift") ? Ok(new { ok = true }) : Conflict();
        else if (r.Action == "pass" && m.Until <= club.Now && r.Allowance >= 0 && r.Allowance <= m.Balance)
        {
            m.Pass = Convert.ToHexString(System.Security.Cryptography.RandomNumberGenerator.GetBytes(16));
            m.Expires = club.Now.AddMinutes(2); m.Allowance = r.Allowance; m.Revision++;
            if (!await club.Save()) return Conflict();
            return Ok(new { code = m.Pass, m.Expires });
        }
        else if (r.Action == "profile" && r.Value is { Length: <= 160 } && r.FavoriteTable is { Length: <= 24 })
        {
            m.Preferences = r.Value.Trim(); m.FavoriteTable = r.FavoriteTable.Trim(); m.LunchNews = r.LunchNews; m.Revision++;
        }
        else if (r.Action == "leave") return await club.Close(m) ? Ok(new { ok = true }) : Conflict();
        else if (r.Action == "call" && m.Visit != null && m.Until > club.Now && r.Value is "waiter" or "water" or "bill" or "wine")
        {
            if (await db.Set<ClubCall>().AnyAsync(x => x.Visit == m.Visit && x.Kind == r.Value && x.Done == null)) return Conflict();
            db.Add(new ClubCall { Visit = m.Visit.Value, TableLabel = m.TableLabel, Kind = r.Value, At = club.Now });
            m.Revision++;
        }
        else return BadRequest();
        return await club.Save() ? Ok(new { ok = true }) : Conflict();
    }
}

[ApiController, Route("api/club"), RequestSizeLimit(4096), ResponseCache(NoStore = true)]
[AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Administrator, AdminRoleAccess.Developer)]
public sealed class ClubAdminController(AppDbContext db) : ControllerBase
{
    private readonly ClubService club = new(db, TimeProvider.System);
    [HttpGet]
    public async Task<IActionResult> Get()
    {
        var members = db.Set<ClubMember>();
        var recent = await db.Set<ClubEntry>().OrderByDescending(x => x.At).Take(50)
            .Select(x => new { x.Id, x.Receipt, x.At, x.Bill, x.Redeemed, x.Earned, x.Reward, x.Rate, x.Lunch, x.StaffId }).ToListAsync();
        var visits = await members.Where(x => x.Until > club.Now && x.Visit != null)
            .Select(x => new { x.Visit, x.TableLabel, x.Allowance, x.Visits, x.Paid, x.Balance, x.Lunches, x.Preferences }).ToListAsync();
        var calls = await db.Set<ClubCall>().OrderByDescending(x => x.At).Take(50)
            .Select(x => new { x.Id, x.TableLabel, x.Kind, x.At, x.Accepted, x.Done, x.StaffId }).ToListAsync();
        return Ok(new
        {
            rules = await club.Rules(),
            count = await members.CountAsync(),
            subscribers = await members.CountAsync(x => x.LunchNews),
            reserved = await db.Set<ClubGift>().Where(x => x.Closed == null).SumAsync(x => (long)x.Amount),
            balance = await members.SumAsync(x => (long)x.Balance),
            paid = await members.SumAsync(x => x.Paid),
            visits,
            recent,
            calls
        });
    }
    [HttpPut]
    public async Task<IActionResult> Update(ClubRules rules)
    {
        if (!rules.Valid() || rules.Id != 1) return BadRequest();
        var old = await club.Rules();
        if (old.Revision != rules.Revision) return Conflict();
        if (old.Revision == 0) db.Add(old);
        db.Entry(old).CurrentValues.SetValues(rules);
        old.Revision++;
        return await club.Save() ? Ok(old) : Conflict();
    }
    [HttpPost("settle")]
    public async Task<IActionResult> Settle(Settlement request) =>
        await club.Settle(request, AdminAuthService.Current(HttpContext)!.Id) ? Ok(new { ok = true }) : Conflict();
}

[ApiController, Route("api/ekipo/club"), RequestSizeLimit(4096), ResponseCache(NoStore = true)]
[AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Administrator, AdminRoleAccess.Developer, AdminRoleAccess.Waiter)]
public sealed class ClubFloorController(AppDbContext db) : ControllerBase
{
    private readonly ClubService club = new(db, TimeProvider.System);
    [HttpGet]
    public async Task<IActionResult> Floor()
    {
        var calls = await db.Set<ClubCall>().Where(c => c.Done == null && db.Set<ClubMember>().Any(m => m.Visit == c.Visit && m.Until > club.Now))
            .OrderBy(x => x.At).Select(c => new { c.Id, c.TableLabel, c.Kind, c.At, c.Accepted, c.StaffId }).ToListAsync();
        return Ok(new { calls, staff = AdminAuthService.Current(HttpContext)!.Id });
    }
    public sealed record Scan(string Code, string Table);
    [HttpPost("scan")]
    public async Task<IActionResult> Open(Scan scan) =>
        await club.Open(scan.Code, scan.Table) ? Ok(new { ok = true }) : Conflict();

    public sealed record Progress(bool Accept);
    [HttpPost("{id:guid}")]
    public async Task<IActionResult> Handle(Guid id, Progress request)
    {
        var call = await db.Set<ClubCall>().FindAsync(id);
        var staff = AdminAuthService.Current(HttpContext)!.Id;
        if (call == null || request.Accept != (call.Accepted == null) || call.Done != null || !await db.Set<ClubMember>().AnyAsync(x => x.Visit == call.Visit && x.Until > club.Now)) return Conflict();
        if (call.Accepted == null) { call.Accepted = club.Now; call.StaffId = staff; }
        else if (call.StaffId == staff) call.Done = club.Now;
        else return Conflict();
        return await club.Save() ? Ok(new { ok = true }) : Conflict();
    }
}
