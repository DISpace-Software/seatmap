using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;
using SeatMap.Api.Filters;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Ekipo;
using SeatMap.Api.Services.Reservations;
using SeatMap.Api.Services.Tenancy;

namespace SeatMap.Api.Controllers;

[ApiController, Route("api/ekipo"), AdminAuthorize, EkipoCommandFingerprint]
public sealed partial class EkipoController(AppDbContext db, ICurrentTenant tenant, EkipoDbContext store, AdminAuthService auth) : ControllerBase
{
    private const string Key = "ekipo.workspace.v1";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private AdminPrincipal Actor => AdminAuthService.Current(HttpContext)!;
    private bool Manager => AdminRoleAccess.CanManageAdmins(Actor.Role);
    private bool Owner => Actor.Role is AdminRoleAccess.Owner or AdminRoleAccess.Developer;
    private bool ValidIdentity => tenant.IsResolved && Actor is { Id: > 0 };
    // Omitting null preserves the command fingerprints of older clients.
    public sealed record TaskInput(string Title, string Department, string Priority, DateTime Due, string? Description = null, int? AssigneeId = null, TaskFileInput[]? Attachments = null,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? ExpectedRevision = null);
    public sealed record StatusInput(string Status,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? ExpectedRevision = null);
    public sealed record MessageInput(string Text, string? TaskId,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Room = null,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Reply = null,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int[]? Mentions = null,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] TaskFileInput? File = null);
    public sealed record RateInput(decimal HourlyRate, string Currency);
    public sealed record ShiftInput(int UserId, DateTime Date, string Start, string End, string Department);

    private async Task<EkipoWorkspace> Read() => JsonSerializer.Deserialize<EkipoWorkspace>(
        await store.Documents.Where(x => x.Key == Key).Select(x => x.Value).FirstOrDefaultAsync() ?? "{}", Json)
        ?? throw new InvalidOperationException("Invalid EKIPO workspace document.");

    [HttpPost("logout")]
    public async Task<IActionResult> Logout()
    {
        if (!ValidIdentity) return Unauthorized();
        await auth.RevokeCurrentSessionAsync(Request, Actor.Id);
        return NoContent();
    }

    [HttpGet("workspace")]
    public async Task<IActionResult> Get()
    {
        if (!ValidIdentity) return Unauthorized();
        Response.Headers.CacheControl = "no-store";
        return Ok(await Snapshot(await Read()));
    }

    private async Task<object> Snapshot(EkipoWorkspace state)
    {
        var own = state.Times.Where(x => x.UserId == Actor.Id).ToArray();
        var now = DateTime.UtcNow;
        var zone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Sofia");
        var local = TimeZoneInfo.ConvertTimeFromUtc(now, zone);
        var month = new DateTime(local.Year, local.Month, 1);
        var from = TimeZoneInfo.ConvertTimeToUtc(month, zone);
        var until = TimeZoneInfo.ConvertTimeToUtc(month.AddMonths(1), zone);
        return new {
            leave = LeaveSnapshot(state, Actor.Id, local.Year),
            trainingCourses = state.TrainingCourses,
            trainingProgress = state.TrainingProgress.Where(x => Manager || x.UserId == Actor.Id),
            tasks = state.Tasks, messages = state.Messages.Where(m => m.Room == "general").TakeLast(500),
            team = await TeamSnapshot(state),
            shifts = state.Shifts.Where(x => x.UserId == Actor.Id),
            lateIds = Manager ? Roster.Late(state, now).Select(x=>x.Id) : [],
            paused = own.Any(x=>x.End==null && x.Breaks?.Any(b=>b.End==null)==true),
            sessions = own.Where(x => x.End != null).SelectMany(WorkSegments),
            activeShiftStartedAt = own.SingleOrDefault(x => x.End == null)?.Start,
            actor = new { Actor.Id, Actor.Name, Actor.Role, Actor.Email }, restaurant = tenant.TenantName,
            payroll = new { month = month.ToString("yyyy-MM"), currency = "EUR", estimatedGross = EkipoRules.Pay(own, from, until),
                hourlyRate = state.Rates.TryGetValue(Actor.Id, out var rate) ? (decimal?)rate : null,
                hasUnratedTime = own.Any(x => x.HourlyRate == null && (x.End ?? now) > from && x.Start < until),
                note = "Estimate from completed clock sessions; excludes tax, overtime and statutory adjustments." }
        };
    }

    private static IEnumerable<object> WorkSegments(EkipoTime t)
    {
        var start=t.Start;
        foreach(var b in (t.Breaks??[]).Where(x=>!x.Paid)){
            if(start<b.Start) yield return new {start,end=b.Start};
            start=b.End!.Value;
        }
        if(start<t.End) yield return new {start,end=t.End};
    }

    // PostgreSQL advisory lock covers read/modify/write across API replicas. All
    // writes use this boundary; server timestamps and pay rates are never client supplied.
    private async Task<IActionResult> ChangeAsync(Func<EkipoWorkspace, Task<IActionResult?>> command)
    {
        if (!ValidIdentity) return Unauthorized();
        await using var tx = await store.BeginCommandAsync();
        var state = await Read();
        var key = Request.Headers["X-Idempotency-Key"].ToString();
        if (key.Length > 100) return BadRequest(new { message = "Invalid idempotency key." });
        var fingerprint = $"{Request.Method}:{Request.Path}:{HttpContext.Items["EkipoFingerprint"]}";
        if (key.Length > 0) {
            var receipt = state.Receipts.SingleOrDefault(x => x.UserId == Actor.Id && x.Key == key);
            if (receipt != null) return receipt.Fingerprint == fingerprint ? Ok(await Snapshot(state)) : Conflict(new { message = "Idempotency key reused for another command." });
        }
        var error = await command(state);
        if (error != null) return error;
        if (key.Length > 0) {
            state.Receipts.Add(new(Actor.Id, key, fingerprint));
            state.Receipts = state.Receipts.GroupBy(x => x.UserId).SelectMany(x => x.TakeLast(500)).ToList();
        }
        var setting = await store.Documents.SingleOrDefaultAsync(x => x.Key == Key);
        if (setting == null) { setting = new AppSetting { Key = Key }; store.Documents.Add(setting); }
        setting.Value = JsonSerializer.Serialize(state, Json);
        setting.UpdatedAtUtc = DateTime.UtcNow;
        await store.SaveChangesAsync();
        await tx.CommitAsync();
        return Ok(await Snapshot(state));
    }
    private Task<IActionResult> Change(Func<EkipoWorkspace, IActionResult?> command) => ChangeAsync(s => Task.FromResult(command(s)));

    private void Audit(string action, string target, object? before, object? after)
    {
        // Added to the same DbContext/transaction as the business mutation: a wage
        // change cannot commit without its actor and before/after evidence.
        store.AuditEntries.Add(new AuditLog { AdminUserId = Actor.Id, AdminName = Actor.Name, Action = action,
            Entity = "Ekipo", EntityId = target, BeforeJson = before == null ? null : JsonSerializer.Serialize(before, Json),
            AfterJson = after == null ? null : JsonSerializer.Serialize(after, Json),
            IpAddress = HttpContext.Connection.RemoteIpAddress?.ToString(), CreatedAtUtc = DateTime.UtcNow });
    }

    [HttpPatch("tasks/{id}")]
    public Task<IActionResult> MoveTask(string id, StatusInput input) => Change(s => {
        var index = s.Tasks.FindIndex(x => x.Id == id);
        if (index < 0) return NotFound();
        var task = s.Tasks[index];
        if (input.ExpectedRevision is int expected && task.Revision != expected)
            return TaskRevisionConflict();
        if (!EkipoRules.Statuses.Contains(input.Status)) return BadRequest(new { message = "Invalid status." });
        s.Tasks[index] = task with { Status = input.Status, Revision = checked(task.Revision + 1) };
        return null;
    });
    public sealed record VoiceData(string MimeType, string Base64);
    [HttpPost("voice"), RequestSizeLimit(2200000)]
    public async Task<IActionResult> Voice([FromForm] IFormFile file, [FromForm] int durationSeconds, [FromForm] string room = "general", [FromForm] string? reply = null)
    {
        if (!ValidIdentity) return Unauthorized();
        if (file == null || file.Length < 1 || file.Length > 2 * 1024 * 1024 || durationSeconds < 1 || durationSeconds > 60 ||
            !new[] { "audio/mp4", "audio/webm", "audio/ogg" }.Contains(file.ContentType)) return BadRequest(new { message = "Voice must be MP4, WebM or Ogg, at most 60 seconds and 2 MiB." });
        using var buffer = new MemoryStream();
        await file.CopyToAsync(buffer);
        var bytes = buffer.ToArray();
        // Check the container signature as well as the untrusted MIME field.
        var valid = file.ContentType switch {
            "audio/mp4" => bytes.Length >= 12 && System.Text.Encoding.ASCII.GetString(bytes, 4, 4) == "ftyp",
            "audio/ogg" => bytes.Length >= 4 && System.Text.Encoding.ASCII.GetString(bytes, 0, 4) == "OggS",
            "audio/webm" => bytes.Length >= 4 && bytes[0] == 0x1a && bytes[1] == 0x45 && bytes[2] == 0xdf && bytes[3] == 0xa3,
            _ => false
        };
        if (!valid) return BadRequest(new { message = "Invalid audio container." });
        HttpContext.Items["EkipoFingerprint"] = $"{file.ContentType}:{durationSeconds}:" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes));
        if (room != "general" || reply != null) HttpContext.Items["EkipoFingerprint"] += $":{room}:{reply}";
        return await Change(s => {
            if (!CanPost(s,room) || !ValidReply(s,room,reply)) return NotFound();
            if (s.Messages.Count(x => x.Voice && x.AuthorId == Actor.Id && x.CreatedAt > DateTime.UtcNow.AddMinutes(-1)) >= 5)
                return StatusCode(429, new { message = "Voice upload rate exceeded. Try again in a minute." });
            // Bounded database-backed media for the initial rollout. Full object
            // storage, duration probing and retention administration are later work.
            if (s.Messages.Count(x => x.Voice) >= 50)
                return Conflict(new { message = "Restaurant voice storage limit reached (50 clips). Delete old voice messages before adding more." });
            var id = Guid.NewGuid().ToString();
            store.Documents.Add(new AppSetting { Key = "ekipo.voice." + id, Value = JsonSerializer.Serialize(new VoiceData(file.ContentType, Convert.ToBase64String(bytes)), Json) });
            s.Messages.Add(new(id, "", Actor.Name, Actor.Id, DateTime.UtcNow, null, true, file.ContentType, durationSeconds, room, reply));
            return null;
        });
    }
    [HttpGet("voice/{messageId}")]
    public async Task<IActionResult> ReadVoice(string messageId)
    {
        if (!ValidIdentity) return Unauthorized();
        var state = await Read();
        if (!state.Messages.Any(x => x.Id == messageId && x.Voice && Visible(state,x.Room) != null)) return NotFound();
        var data = await store.Documents.Where(x => x.Key == "ekipo.voice." + messageId).Select(x => x.Value).FirstOrDefaultAsync();
        if (data == null) return NotFound();
        var voice = JsonSerializer.Deserialize<VoiceData>(data, Json)!;
        Response.Headers.CacheControl = "private, no-store";
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        return File(Convert.FromBase64String(voice.Base64), voice.MimeType);
    }
    [HttpDelete("messages/{id}")]
    public Task<IActionResult> DeleteMessage(string id) => Change(s => {
        var message = s.Messages.SingleOrDefault(x => x.Id == id);
        if (message == null || !CanPost(s,message.Room)) return NotFound();
        if (message.AuthorId != Actor.Id) return StatusCode(403);
        s.Messages.Remove(message);
        var room = Visible(s,message.Room)!;
        if (room.Pin == id) room.Pin = null;
        RemoveMedia(message);
        return null;
    });
    [HttpPost("time/start")]
    public Task<IActionResult> Start() => Change(s => {
        if (s.Times.Any(x => x.UserId == Actor.Id && x.End == null)) return Conflict(new { message = "Shift already started." });
        var entry = new EkipoTime(Guid.NewGuid().ToString(), Actor.Id, DateTime.UtcNow, null, s.Rates.TryGetValue(Actor.Id, out var rate) ? rate : null);
        s.Times.Add(entry); Audit("ekipo.clock-in", entry.Id, null, entry);
        return null;
    });
    [HttpPost("time/stop")]
    public Task<IActionResult> Stop() => Change(s => {
        var index = s.Times.FindIndex(x => x.UserId == Actor.Id && x.End == null);
        if (index < 0) return Conflict(new { message = "No active shift." });
        var before = s.Times[index];
        var now=DateTime.UtcNow;
        s.Times[index] = before with { End = now, Revision=before.Revision+1,
            Breaks=before.Breaks?.Select(b=>b.End==null?b with {End=now}:b).ToList() };
        Audit("ekipo.clock-out", before.Id, before, s.Times[index]); return null;
    });
    [HttpPut("rates/{userId:int}")]
    public Task<IActionResult> SetRate(int userId, RateInput input) => ChangeAsync(async s => {
        if (!Owner) return StatusCode(403);
        if (input.Currency != "EUR" || input.HourlyRate < 0 || input.HourlyRate > 10000 || !await db.AdminUsers.AnyAsync(x => x.Id == userId && x.IsActive)) return BadRequest();
        var before = s.Rates.TryGetValue(userId, out var previous) ? (decimal?)previous : null;
        s.Rates[userId] = input.HourlyRate; Audit("ekipo.rate-change", userId.ToString(), new { hourlyRate = before }, input); return null;
    });
    [HttpPost("shifts")]
    public Task<IActionResult> AddShift(ShiftInput input) => ChangeAsync(async s => {
        if (!Manager) return StatusCode(403);
        if (input.Date==default || string.IsNullOrWhiteSpace(input.Department) || !await db.AdminUsers.AnyAsync(x=>x.Id==input.UserId && x.IsActive)) return BadRequest();
        var shift=new EkipoShift(Roster.Id(),input.UserId,DateTime.SpecifyKind(input.Date.Date,DateTimeKind.Unspecified),input.Start,input.End,input.Department.Trim());
        if (Roster.Check(s,shift) is string issue) return Issue(issue);
        s.PlanVersion++;
        s.Shifts.Add(shift); Audit("ekipo.shift-created", shift.Id, null, shift); return null;
    });
    [HttpGet("payroll")]
    public async Task<IActionResult> Payroll([FromQuery] string month)
    {
        if (!ValidIdentity) return Unauthorized();
        if (!Owner) return StatusCode(403);
        if (!DateTime.TryParseExact(month, "yyyy-MM", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var period) || period.Year < 2020 || period.Year > 2100) return BadRequest();
        var state = await Read();
        var zone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Sofia");
        var from = TimeZoneInfo.ConvertTimeToUtc(period, zone);
        var until = TimeZoneInfo.ConvertTimeToUtc(period.AddMonths(1), zone);
        var users = await db.AdminUsers.Select(x => new { x.Id, x.Name }).ToListAsync();
        Response.Headers.CacheControl = "no-store";
        return Ok(new { items = users.Select(u => new { u.Id, u.Name, currency = "EUR", estimatedGross = EkipoRules.Pay(state.Times.Where(x => x.UserId == u.Id), from, until),
            hoursWorked = Math.Round(state.Times.Where(x => x.UserId == u.Id && x.End != null).Sum(x => Roster.Worked(x,from,until)), 2),
            hourlyRate = state.Rates.TryGetValue(u.Id, out var rate) ? (decimal?)rate : null,
            hasUnratedTime = state.Times.Any(x => x.UserId == u.Id && x.HourlyRate == null && (x.End ?? DateTime.UtcNow) > from && x.Start < until) }) });
    }
}
