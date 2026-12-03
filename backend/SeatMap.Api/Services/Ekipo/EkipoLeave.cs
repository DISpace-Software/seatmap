namespace SeatMap.Api.Services.Ekipo;

// Business allowances, not statutory entitlements. Snapshot chargeable dates at
// submission so later schedule/policy changes never silently rewrite a balance.
public sealed record EkipoLeavePolicy(int Paid = 20, int Unpaid = 60, int[]? Workdays = null, DateOnly[]? Holidays = null)
{
    public int[] Days => Workdays ?? [1, 2, 3, 4, 5];
}
public sealed record EkipoLeave(string Id, int UserId, string Name, string Kind,
    DateOnly From, DateOnly Until, DateOnly[] Dates, string Status, DateTime CreatedAt,
    string? DocumentId = null, string? DocumentMime = null, int? DecidedBy = null,
    DateTime? DecidedAt = null, string? DecisionNote = null);
public static class EkipoLeaveRules
{
    public static DateOnly[] CountDates(DateOnly from, DateOnly until, string kind, EkipoLeavePolicy policy)
    {
        if (from.Year != until.Year || until < from || until.DayNumber - from.DayNumber > 365)
            throw new ArgumentException("Choose a range within one calendar year.");
        if (!new[] { "paid", "unpaid", "sick" }.Contains(kind)) throw new ArgumentException("Unknown absence type.");
        return Enumerable.Range(0, until.DayNumber - from.DayNumber + 1).Select(from.AddDays)
            .Where(d => kind == "sick" || (policy.Days.Contains((int)d.DayOfWeek) && !(policy.Holidays ?? []).Contains(d))).ToArray();
    }
    public static int Used(IEnumerable<EkipoLeave> requests, int userId, int year, string kind) =>
        requests.Where(x => x.UserId == userId && x.From.Year == year && x.Kind == kind && x.Status == "approved").Sum(x => x.Dates.Length);
}
