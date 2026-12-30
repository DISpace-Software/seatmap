using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Services.Ekipo;

namespace SeatMap.Api.Controllers;
public sealed partial class EkipoController
{
    private static IActionResult Issue(string code) => new ConflictObjectResult(new { message = "plan:" + code });
    private static bool FutureShift(EkipoShift shift) => Roster.TrySpan(shift, out var start, out _) && start > DateTime.UtcNow;
    private static void ClearOffers(EkipoWorkspace s, string id)
    {
        s.Openings.RemoveAll(o => o.Shift.Id == id);
        foreach (var o in s.Openings) o.Bids.RemoveAll(b => b.ReturnId == id);
    }

    [HttpGet("plan")]
    public async Task<IActionResult> Plan(DateOnly week)
    {
        if (!ValidIdentity) return Unauthorized();
        if (week.Year is < 2020 or > 2100) return BadRequest();
        week = Roster.Monday(week);
        Response.Headers.CacheControl = "private, no-store";
        var s = await Read();
        var now = DateTime.UtcNow;
        var from = Roster.Utc(week.ToDateTime(default));
        var to = Roster.Utc(week.AddDays(7).ToDateTime(default));
        var staff = await db.AdminUsers.Where(u => u.IsActive).Select(u => new { u.Id, u.Name, u.Role }).ToArrayAsync();
        var roles = staff.ToDictionary(x => x.Id, x => x.Role);
        var live = s.Openings.Where(o => FutureShift(o.Shift) && (Manager || o.Shift.UserId == Actor.Id ||
            ((o.Target == null || o.Target == Actor.Id) && string.Equals(Actor.Role,
                o.Shift.UserId == 0 ? o.Shift.Department : roles.GetValueOrDefault(o.Shift.UserId), StringComparison.OrdinalIgnoreCase)))).ToList();
        var visible = live.Where(o => Manager || o.Shift.UserId == Actor.Id).SelectMany(o => o.Bids.Select(b => b.ReturnId)).ToHashSet();
        return Ok(new
        {
            week,
            manager = Manager,
            me = Actor.Id,
            staff = staff.Where(u => Manager || u.Role == Actor.Role),
            s.PlanVersion,
            s.RestHours,
            s.WeekHours,
            s.GraceMinutes,
            unavailable = s.Unavailable.Where(x => Manager || x.UserId == Actor.Id),
            shifts = s.Shifts.Where(x => (Manager || x.UserId == Actor.Id) && Roster.During(x, week, week.AddDays(6))),
            returns = s.Shifts.Where(x => visible.Contains(x.Id)),
            attendance = Manager ? s.Shifts.Where(x => Roster.During(x, week, week.AddDays(6)))
                .Select(x => Roster.Attendance(s, x, now)).Where(x => x != null) : [],
            openings = live.Select(o => new { o.Id, o.Shift, o.Target, bids = o.Bids.Where(b => Manager || o.Shift.UserId == Actor.Id || b.UserId == Actor.Id) }),
            late = Manager ? Roster.Late(s, now) : [],
            times = s.Times.Where(t => (Manager || t.UserId == Actor.Id) && t.Start < to && (t.End ?? now) > from)
                .Select(t => new
                {
                    t.Id,
                    t.UserId,
                    t.Start,
                    t.End,
                    t.Breaks,
                    t.Revision,
                    t.Approval,
                    t.Correction,
                    localStart = Roster.Local(t.Start).ToString("yyyy-MM-dd HH:mm"),
                    localEnd = t.End.HasValue ? Roster.Local(t.End.Value).ToString("yyyy-MM-dd HH:mm") : null,
                    minutes = (int)Math.Round(Roster.Worked(t, from, to) * 60)
                })
        });
    }

    public record Batch(long Version, DateOnly Week, string Mode, ShiftInput[] Slots, int[]? ExpectedUsers = null);
    // Preview mutates only a deserialized copy. Publication repeats validation under the workspace lock.
    [HttpPost("plan/{operation:regex(^(preview|publish)$)}")]
    public async Task<IActionResult> BatchPlan(string operation, Batch input)
    {
        if (!ValidIdentity) return Unauthorized();
        if (!Manager) return StatusCode(403);
        if (input.Week.Year is < 2020 or > 2100 || input.Week.DayOfWeek != DayOfWeek.Monday ||
            input.Slots.Length > 140 || input.Mode is not ("copy" or "assign" or "add" or "open")) return BadRequest();
        async Task<IActionResult?> Apply(EkipoWorkspace s)
        {
            if (input.Version != s.PlanVersion) return Issue("stale");
            var staff = await db.AdminUsers.Where(u => u.IsActive).Select(u => new { u.Id, u.Role }).ToListAsync();
            var slots = input.Slots.AsEnumerable();
            if (input.Mode == "copy")
            {
                var first = input.Week.ToDateTime(default);
                slots = s.Shifts.Concat(s.Openings.Where(o => o.Shift.UserId == 0).Select(o => o.Shift))
                    .Where(x => x.Date >= first.AddDays(-7) && x.Date < first)
                    .Select(x => new ShiftInput(x.UserId, x.Date.AddDays(7), x.Start, x.End, x.Department)).ToArray();
            }
            var results = new List<EkipoShift>();
            foreach (var item in slots)
            {
                if (item == null || item.Date.Year is < 2020 or > 2100 || Roster.Monday(DateOnly.FromDateTime(item.Date)) != input.Week || string.IsNullOrWhiteSpace(item.Department)) return BadRequest();
                var x = new EkipoShift(Roster.Id(), item.UserId, DateTime.SpecifyKind(item.Date.Date, DateTimeKind.Unspecified), item.Start, item.End, item.Department.Trim());
                if (Roster.Check(s, x with { UserId = 0 }) is string invalid) return Issue(invalid);
                if (!FutureShift(x)) return Issue("past");
                if (input.Mode == "open") x = x with { UserId = 0 };
                if (input.Mode == "assign")
                {
                    // Fill demand in supplied order. Leave infeasible posts open for manager review.
                    int chosen = staff.Where(u => u.Role.Equals(x.Department, StringComparison.OrdinalIgnoreCase))
                        .OrderBy(u => Roster.Load(s.Shifts, u.Id, input.Week)).ThenBy(u => u.Id)
                        .Where(u => Roster.Check(s, x with { UserId = u.Id }) == null).Select(u => u.Id).FirstOrDefault();
                    x = x with { UserId = chosen };
                }
                if (x.UserId == 0 && input.Mode != "add")
                {
                    if (!staff.Any(u => u.Role.Equals(x.Department, StringComparison.OrdinalIgnoreCase))) return Issue("department");
                    s.Openings.Add(new(Roster.Id(), x, null, []));
                }
                else
                {
                    if (!staff.Any(u => u.Id == x.UserId && (input.Mode != "add" || u.Role == x.Department))) return Issue("staff");
                    if (Roster.Check(s, x) is string error) return Conflict(new { message = "plan:" + error, x.Date, x.UserId });
                    s.Shifts.Add(x);
                }
                results.Add(x);
            }
            if (results.Count == 0) return Issue("empty");
            if (operation == "preview") return Ok(new { items = results });
            if (input.ExpectedUsers != null && !results.Select(x => x.UserId).SequenceEqual(input.ExpectedUsers)) return Issue("stale");
            s.PlanVersion++;
            Audit("ekipo.publish", input.Week.ToString("yyyy-MM-dd"), null, results);
            return null;
        }
        if (operation == "preview") return (await Apply(await Read()))!;
        return await ChangeAsync(Apply);
    }

    public record BlockInput(DateOnly Day, string Start, string End, bool Weekly);
    [HttpPost("plan/block")]
    public Task<IActionResult> Block(BlockInput input) => Change(s =>
    {
        if (input.Day.Year is < 2020 or > 2100 || !Roster.Clock(input.Start, out _) || !Roster.Clock(input.End, out _)) return BadRequest();
        var block = new Availability(Roster.Id(), Actor.Id, input.Day, input.Start, input.End, input.Weekly);
        if (s.Unavailable.Any(a => a with { Id = block.Id } == block)) return Issue("overlap");
        if (s.Shifts.Any(x => x.UserId == Actor.Id && FutureShift(x) && Roster.Unavailable(block, Roster.Span(x).Start, Roster.Span(x).End))) return Issue("overlap");
        s.Unavailable.Add(block); s.PlanVersion++; Audit("ekipo.block", block.Id, null, block); return null;
    });
    [HttpPost("plan/unblock/{id}")]
    public Task<IActionResult> Unblock(string id) => Change(s =>
    {
        if (s.Unavailable.RemoveAll(x => x.UserId == Actor.Id && x.Id == id) == 0) return NotFound();
        s.PlanVersion++; Audit("ekipo.unblock", id, null, null); return null;
    });
    public record PolicyInput(int RestHours, int WeekHours, int GraceMinutes);
    [HttpPost("plan/policy")]
    public Task<IActionResult> SetLimits(PolicyInput input) => Change(s =>
    {
        if (!Owner) return StatusCode(403);
        if (input.RestHours is < 1 or > 24 || input.WeekHours is < 1 or > 80 || input.GraceMinutes is < 0 or > 120) return BadRequest();
        Audit("ekipo.limits", "plan", new { s.RestHours, s.WeekHours, s.GraceMinutes }, input);
        (s.RestHours, s.WeekHours, s.GraceMinutes) = (input.RestHours, input.WeekHours, input.GraceMinutes); s.PlanVersion++; return null;
    });

    public record Exchange(string Action, string Id, long Version, int? UserId = null, string? ReturnId = null);
    [HttpPost("plan/exchange")]
    public Task<IActionResult> ExchangeShift(Exchange input) => ChangeAsync(async s =>
    {
        if (s.PlanVersion != input.Version) return Issue("stale");
        var staff = await db.AdminUsers.Where(u => u.IsActive).ToDictionaryAsync(u => u.Id, u => u.Role);
        var me = Actor.Id;
        if (input.Action == "offer")
        {
            var x = s.Shifts.Find(x => x.Id == input.Id && x.UserId == me);
            if (x == null || !FutureShift(x) || s.Openings.Any(o => o.Shift.Id == x.Id)) return Issue("stale");
            if (input.UserId is int target && (target == me || staff.GetValueOrDefault(target) != Actor.Role)) return Issue("staff");
            s.Openings.Add(new(Roster.Id(), x, input.UserId, []));
        }
        else
        {
            var o = s.Openings.Find(x => x.Id == input.Id);
            if (o == null || !FutureShift(o.Shift)) return Issue("stale");
            var owner = o.Shift.UserId;
            var bid = o.Bids.Find(x => x.UserId == input.UserId);
            switch (input.Action)
            {
                case "cancel":
                    if (owner != me && !Manager) return StatusCode(403);
                    s.Openings.Remove(o); break;
                case "withdraw":
                    if (o.Bids.RemoveAll(b => b.UserId == me) == 0) return NotFound();
                    break;
                case "reject":
                    if (!Manager && owner != me) return StatusCode(403);
                    if (bid == null) return NotFound();
                    o.Bids.Remove(bid); break;
                case "accept":
                    if (owner != me || bid?.ReturnId == null) return StatusCode(403);
                    o.Bids[o.Bids.IndexOf(bid)] = bid with { Consented = true }; break;
                case "claim":
                case "approve":
                    bool apply = input.Action == "approve";
                    if (apply && (!Manager || bid == null || !bid.Consented)) return StatusCode(403);
                    var user = apply ? bid!.UserId : me;
                    var back = apply ? bid!.ReturnId : input.ReturnId;
                    if (user == owner || (o.Target != null && o.Target != user) || !staff.TryGetValue(user, out var role)
                        || (owner == 0 ? !role.Equals(o.Shift.Department, StringComparison.OrdinalIgnoreCase) : staff.GetValueOrDefault(owner) != role))
                        return Issue("staff");
                    if (!apply && o.Bids.Any(x => x.UserId == me)) return Issue("stale");
                    var ret = s.Shifts.Find(x => x.Id == back && x.UserId == user);
                    if (back != null && (owner == 0 || ret == null || !FutureShift(ret))) return Issue("stale");
                    // Evaluate both assignments against the same provisional plan.
                    if (ret != null) s.Shifts.Remove(ret);
                    if (owner != 0 && !s.Shifts.Remove(o.Shift)) return Issue("stale");
                    var take = o.Shift with { UserId = user };
                    if (Roster.Check(s, take) is string error) return Issue(error);
                    if (ret != null && Roster.Check(s, ret with { UserId = owner }) is string fail) return Issue(fail);
                    if (apply)
                    {
                        ClearOffers(s, take.Id); s.Shifts.Add(take);
                        if (ret != null) { ClearOffers(s, ret.Id); s.Shifts.Add(ret with { UserId = owner }); }
                    }
                    else
                    {
                        if (ret != null) s.Shifts.Add(ret);
                        if (owner != 0) s.Shifts.Add(o.Shift);
                        o.Bids.Add(new(me, back, back == null));
                    }
                    break;
                default: return BadRequest();
            }
        }
        s.PlanVersion++; Audit("ekipo.exchange", input.Id, null, new { input, version = s.PlanVersion }); return null;
    });
}
