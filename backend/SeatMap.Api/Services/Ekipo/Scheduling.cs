using System.Globalization;
namespace SeatMap.Api.Services.Ekipo;

public record Pause(DateTime Start, DateTime? End, bool Paid);
public record Availability(string Id, int UserId, DateOnly Day, string Start, string End, bool Weekly);
public record Bid(int UserId, string? ReturnId, bool Consented);
public record Opening(string Id, EkipoShift Shift, int? Target, List<Bid> Bids);
public record TimeReview(string Reason, int Reviewer, DateTime At);

public static class Roster
{
    public static readonly TimeZoneInfo Zone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Sofia");
    public static DateTime Local(DateTime utc) => TimeZoneInfo.ConvertTimeFromUtc(utc, Zone);
    public static DateTime Utc(DateTime local) => TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(local, DateTimeKind.Unspecified), Zone);
    public static DateOnly Monday(DateOnly d) => d.AddDays(-(((int)d.DayOfWeek + 6) % 7));
    public static string Id() => Guid.NewGuid().ToString("N");
    public static bool Clock(string value, out TimeOnly time) => TimeOnly.TryParseExact(value, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out time);
    public static (DateTime Start, DateTime End) Span(EkipoShift x)
    {
        if (x.Date.Year is < 2020 or > 2100 || !Clock(x.Start, out var a) || !Clock(x.End, out var b) || a == b)
            throw new ArgumentException("clock");
        var date = DateOnly.FromDateTime(x.Date);
        var start = date.ToDateTime(a);
        var end = date.AddDays(b < a ? 1 : 0).ToDateTime(b);
        if (Zone.IsAmbiguousTime(start) || Zone.IsAmbiguousTime(end)) throw new ArgumentException("clock");
        return (Utc(start), Utc(end));
    }
    // Older clients could save shifts in a skipped or repeated local hour.
    // Keep the roster readable and block new assignments against uncertain hours.
    public static bool TrySpan(EkipoShift shift, out DateTime start, out DateTime end)
    {
        try { (start, end) = Span(shift); return true; }
        catch (ArgumentException) { start = end = default; return false; }
    }
    public static bool During(EkipoShift x, DateOnly from, DateOnly until)
    {
        var day = DateOnly.FromDateTime(x.Date);
        return day <= until && (day >= from || (day.AddDays(1) == from && string.CompareOrdinal(x.End, x.Start) < 0 && x.End != "00:00"));
    }
    public static bool Unavailable(Availability x, DateTime start, DateTime end)
    {
        var local = Local(start);
        var date = DateOnly.FromDateTime(local);
        Clock(x.Start, out var a); Clock(x.End, out var b);
        for (int i = -1; i <= 1; i++)
        {
            var day = date.AddDays(i);
            if (day < x.Day || (x.Weekly ? day.DayOfWeek != x.Day.DayOfWeek : day != x.Day)) continue;
            if (day.ToDateTime(a) < Local(end) && day.AddDays(b <= a ? 1 : 0).ToDateTime(b) > local) return true;
        }
        return false;
    }
    public static double Hours(DateTime start, DateTime end, DateTime from, DateTime until)
        => Math.Max(0, ((end < until ? end : until) - (start > from ? start : from)).TotalHours);
    public static double Worked(EkipoTime x, DateTime from, DateTime until)
        => x.End is not DateTime end ? 0 : Math.Max(0, Hours(x.Start, end, from, until) -
           (x.Breaks ?? []).Where(b => !b.Paid).Sum(b => Hours(b.Start, b.End ?? end, from, until)));
    public static double Load(IEnumerable<EkipoShift> shifts, int user, DateOnly week)
    {
        var a = Utc(week.ToDateTime(default)); var b = Utc(week.AddDays(7).ToDateTime(default));
        return shifts.Where(x => x.UserId == user && During(x, week, week.AddDays(6)))
            .Sum(x => TrySpan(x, out var start, out var end) ? Hours(start, end, a, b) : double.PositiveInfinity);
    }
    public static string? Check(EkipoWorkspace s, EkipoShift x)
    {
        if (string.IsNullOrWhiteSpace(x.Department) || x.Department.Length > 50) return "department";
        DateTime a, b;
        try { (a, b) = Span(x); } catch (ArgumentException) { return "clock"; }
        if ((b - a).TotalHours > 12) return "length";
        if (x.UserId == 0) return null;
        if (s.LeaveRequests.Any(r => r.UserId == x.UserId && r.Status == "approved" && During(x, r.From, r.Until))) return "leave";
        if (s.Unavailable.Any(r => r.UserId == x.UserId && Unavailable(r, a, b))) return "unavailable";
        foreach (var other in s.Shifts.Where(y => y.UserId == x.UserId && Math.Abs((y.Date.Date - x.Date.Date).TotalDays) <= 2))
        {
            if (!TrySpan(other, out var c, out var d)) return "clock";
            if (a < d && c < b) return "overlap";
            if ((b <= c ? c - b : a - d).TotalHours < s.RestHours) return "rest";
        }
        var first = Monday(DateOnly.FromDateTime(x.Date));
        var last = Monday(DateOnly.FromDateTime(Local(b.AddTicks(-1))));
        for (var week = first; week <= last; week = week.AddDays(7))
            if (Load(s.Shifts.Append(x), x.UserId, week) > s.WeekHours + 1e-8) return "weekly";
        return null;
    }
    public record Flag(string Id, string Status, int Minutes);
    public static Flag? Attendance(EkipoWorkspace s, EkipoShift x, DateTime now)
    {
        if (!TrySpan(x, out var a, out var b)) return null;
        if (now < a.AddMinutes(s.GraceMinutes) && now < b) return null;
        var clock = s.Times.Where(t => t.UserId == x.UserId && t.Start < b && (t.End == null || t.End > a))
            .OrderBy(t => t.Start).FirstOrDefault();
        if (clock == null) return new(x.Id, now < b ? "waiting" : "missing", 0);
        var delay = (clock.Start - a).TotalMinutes;
        return delay > s.GraceMinutes ? new(x.Id, "late", (int)Math.Ceiling(delay)) : null;
    }
    public static IEnumerable<EkipoShift> Late(EkipoWorkspace s, DateTime now)
    {
        foreach (var x in s.Shifts.Where(z => Math.Abs((z.Date.Date - Local(now).Date).TotalDays) <= 1))
        {
            if (!TrySpan(x, out var a, out var b)) continue;
            if (now >= a.AddMinutes(s.GraceMinutes) && now < b && !s.Times.Any(t => t.UserId == x.UserId && t.Start <= now && (t.End == null || t.End > a))) yield return x;
        }
    }
}
