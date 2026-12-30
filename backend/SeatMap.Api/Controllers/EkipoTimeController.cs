using Microsoft.AspNetCore.Mvc;
using SeatMap.Api.Services.Ekipo;
namespace SeatMap.Api.Controllers;
public sealed partial class EkipoController
{
    public record BreakInput(bool Paid, bool Resume);
    [HttpPost("time/break")]
    public Task<IActionResult> Break(BreakInput input) => Change(s =>
    {
        var i = s.Times.FindIndex(t => t.UserId == Actor.Id && t.End == null);
        if (i < 0) return Issue("stale");
        var t = s.Times[i]; var pauses = (t.Breaks ?? []).ToList();
        if (input.Resume != pauses.Any(b => b.End == null)) return Issue("stale");
        if (input.Resume) pauses[^1] = pauses[^1] with { End = DateTime.UtcNow };
        else pauses.Add(new(DateTime.UtcNow, null, input.Paid));
        s.Times[i] = t with { Breaks = pauses, Revision = t.Revision + 1 };
        Audit("ekipo.break", t.Id, t, s.Times[i]); return null;
    });
    public record ReviewInput(int Revision, string? Start, string? End, string? Reason);
    [HttpPost("time/{id}/review")]
    public Task<IActionResult> ReviewHours(string id, ReviewInput input) => Change(s =>
    {
        if (!Manager) return StatusCode(403);
        var i = s.Times.FindIndex(t => t.Id == id);
        if (i < 0) return NotFound();
        var t = s.Times[i]; var now = DateTime.UtcNow;
        if (t.Revision != input.Revision) return Issue("stale");
        if (input.Start == null && input.End == null)
        {
            if (t.End == null || t.Approval != null) return Issue("stale");
            s.Times[i] = t with { Approval = new("approved", Actor.Id, now), Revision = t.Revision + 1 };
        }
        else
        {
            if (string.IsNullOrWhiteSpace(input.Reason) || input.Reason.Length > 500) return Issue("reason");
            DateTime? ReadLocal(string? value)
            {
                if (!DateTime.TryParseExact(value, "yyyy-MM-dd HH:mm", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var time)
                    || time.Year is < 2020 or > 2100 || Roster.Zone.IsInvalidTime(time) || Roster.Zone.IsAmbiguousTime(time)) return null;
                return Roster.Utc(time);
            }
            var a = input.Start == null ? t.Start : ReadLocal(input.Start);
            var b = input.End == null ? t.End : ReadLocal(input.End);
            if (a == null || b == null || b > now || a >= b || (b - a).Value.TotalHours > 24 || (t.Breaks ?? []).Any(p => p.Start < a || p.End == null || p.End > b)) return Issue("clock");
            if (s.Times.Any(x => x.UserId == t.UserId && x.Id != id && x.Start < b && (x.End ?? now) > a)) return Issue("overlap");
            s.Times[i] = t with { Start = a.Value, End = b, Correction = new(input.Reason.Trim(), Actor.Id, now), Revision = t.Revision + 1, Approval = null };
        }
        Audit("ekipo.time-review", id, t, s.Times[i]); return null;
    });
}
