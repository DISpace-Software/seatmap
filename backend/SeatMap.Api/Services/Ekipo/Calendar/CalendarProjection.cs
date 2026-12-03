using System.Security.Cryptography;
using System.Text;

namespace SeatMap.Api.Services.Ekipo.Calendar;

public sealed record CalendarEvent(string Id, object Body);
public static class CalendarProjection
{
    // IDs satisfy Google's base32hex alphabet and are stable across retries.
    public static string EventId(string kind, string id) => "e" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(kind + ":" + id))).ToLowerInvariant();
    public static IReadOnlyList<CalendarEvent> Build(EkipoWorkspace workspace, int userId, string restaurant)
    {
        var events = new List<CalendarEvent>();
        foreach (var shift in workspace.Shifts.Where(x => x.UserId == userId)) {
            var start = shift.Date.Date + TimeSpan.Parse(shift.Start);
            var end = shift.Date.Date + TimeSpan.Parse(shift.End);
            if (end <= start) end = end.AddDays(1);
            events.Add(new(EventId("shift", shift.Id), new {
                summary = "EKIPO · " + restaurant + " · " + shift.Department,
                description = "Промени в графика: в EKIPO. / Schedule changes: in EKIPO.",
                start = new { dateTime = start.ToString("yyyy-MM-dd'T'HH:mm:ss"), timeZone = "Europe/Sofia" },
                end = new { dateTime = end.ToString("yyyy-MM-dd'T'HH:mm:ss"), timeZone = "Europe/Sofia" },
                visibility = "private", reminders = new { useDefault = false, overrides = new[] { new { method = "popup", minutes = 60 } } }
            }));
        }
        foreach (var leave in workspace.LeaveRequests.Where(x => x.UserId == userId && x.Status == "approved"))
            events.Add(new(EventId("leave", leave.Id), new {
                summary = "EKIPO · Отсъствие / Time off", description = restaurant,
                start = new { date = leave.From.ToString("yyyy-MM-dd") },
                end = new { date = leave.Until.AddDays(1).ToString("yyyy-MM-dd") },
                visibility = "private", reminders = new { useDefault = false }
            }));
        return events;
    }
}
