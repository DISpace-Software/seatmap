namespace SeatMap.Api.Services.Ekipo;

// A server-owned document is an incremental persistence boundary. Clients submit
// commands, never replacement documents, so one device cannot erase another's work.
public sealed class EkipoWorkspace
{
    public List<Availability> Unavailable { get; set; } = [];
    public List<Opening> Openings { get; set; } = [];
    public int RestHours { get; set; } = 12;
    public int WeekHours { get; set; } = 40;
    public int GraceMinutes { get; set; } = 10;
    public long PlanVersion { get; set; }
    public List<EkipoTrainingCourse> TrainingCourses { get; set; } = [];
    public List<EkipoTrainingProgress> TrainingProgress { get; set; } = [];
    public List<EkipoLeave> LeaveRequests { get; set; } = [];
    public Dictionary<string, EkipoLeavePolicy> LeavePolicies { get; set; } = [];
    public List<EkipoReceipt> Receipts { get; set; } = [];
    public List<EkipoTask> Tasks { get; set; } = [];
    public List<TeamRoom> Rooms { get; set; } = TeamRoom.Defaults();
    public List<EkipoMessage> Messages { get; set; } = [];
    public List<EkipoShift> Shifts { get; set; } = [];
    public List<EkipoTime> Times { get; set; } = [];
    public Dictionary<int, decimal> Rates { get; set; } = [];
}
public sealed record EkipoTask(string Id, string Title, string Department, string Priority, string Status, DateTime Due, string Description = "", int? AssigneeId = null, EkipoTaskFile[]? Attachments = null, int Revision = 1);
public sealed record EkipoTaskFile(string Id, string Name, string Mime, int Size);
public sealed record EkipoMessage(string Id, string Text, string Author, int AuthorId, DateTime CreatedAt, string? TaskId, bool Voice = false, string? MimeType = null, int? DurationSeconds = null,
    string Room = "general", string? Reply = null, int[]? Mentions = null, EkipoTaskFile? Attachment = null,
    Dictionary<int,string>? Reactions = null);
public sealed record EkipoShift(string Id, int UserId, DateTime Date, string Start, string End, string Department);
public sealed record EkipoTime(string Id, int UserId, DateTime Start, DateTime? End, decimal? HourlyRate, List<Pause>? Breaks = null, TimeReview? Approval = null, int Revision = 0, TimeReview? Correction = null);

public static class EkipoRules
{
    public static readonly string[] Statuses = ["new", "progress", "blocked", "review", "done"];
    public static readonly string[] Priorities = ["urgent", "high", "normal", "low"];
    public static decimal Pay(IEnumerable<EkipoTime> entries, DateTime from, DateTime until) => decimal.Round(entries
        .Where(x => x.End != null && x.HourlyRate != null)
        .Sum(x => (decimal)Roster.Worked(x,from,until) * x.HourlyRate!.Value), 2);
}

public sealed record EkipoReceipt(int UserId, string Key, string Fingerprint);

public sealed record EkipoTrainingStep(string Id, string Title, string Body, string Url);
public sealed record EkipoTrainingCourse(string Id, string Title, string Department, string Description, int Revision, EkipoTrainingStep[] Steps);
public sealed record EkipoTrainingProgress(string CourseId, int UserId, int Revision, string[] CompletedStepIds, string Status, string Feedback, int? ReviewedBy, DateTime UpdatedAt);
