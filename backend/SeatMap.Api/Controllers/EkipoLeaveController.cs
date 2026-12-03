using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Models;
using SeatMap.Api.Services.Ekipo;

namespace SeatMap.Api.Controllers;

public sealed partial class EkipoController
{
    public sealed record LeaveInput(string Kind, DateOnly From, DateOnly Until);
    public sealed record LeaveDecision(string Action, string? Note);
    private static EkipoLeavePolicy Policy(EkipoWorkspace s, int user, int year) =>
        s.LeavePolicies.GetValueOrDefault($"{user}:{year}") ?? new();
    private object LeaveSnapshot(EkipoWorkspace s, int user, int year) => new {
        year, policy = Policy(s, user, year),
        paidUsed = EkipoLeaveRules.Used(s.LeaveRequests, user, year, "paid"),
        unpaidUsed = EkipoLeaveRules.Used(s.LeaveRequests, user, year, "unpaid"),
        requests = s.LeaveRequests.Where(x => x.UserId == user && x.From.Year == year)
    };
    [HttpGet("leave")]
    public async Task<IActionResult> Leaves([FromQuery] int year)
    {
        if (!ValidIdentity) return Unauthorized();
        if (year < 2020 || year > 2100) return BadRequest();
        var s = await Read();
        Response.Headers.CacheControl = "private, no-store";
        var users = Owner ? await db.AdminUsers.Where(x => x.IsActive).Select(x => new { x.Id, x.Name }).ToListAsync() : [];
        return Ok(new { mine = LeaveSnapshot(s, Actor.Id, year), canApprove = Owner,
            team = Owner ? s.LeaveRequests.Where(x => x.From.Year == year).ToArray() : [],
            conflicts = Owner ? s.Shifts.Where(x => s.LeaveRequests.Any(r => r.Status == "pending" && r.UserId == x.UserId && r.From.Year == year && r.From <= DateOnly.FromDateTime(x.Date) && r.Until >= DateOnly.FromDateTime(x.Date))).ToArray() : [],
            staff = users.Select(u => new { u.Id, u.Name, balance = LeaveSnapshot(s, u.Id, year) }) });
    }
    public sealed record ShiftRemoval(string Reason);
    [HttpPost("shifts/{id}/remove")]
    public Task<IActionResult> RemoveLeaveConflictShift(string id, ShiftRemoval input) => Change(s => {
        if (!Owner) return StatusCode(403);
        if (string.IsNullOrWhiteSpace(input.Reason) || input.Reason.Length > 500) return BadRequest();
        var shift = s.Shifts.SingleOrDefault(x => x.Id == id); if (shift == null) return NotFound();
        s.Shifts.Remove(shift); Audit("ekipo.shift-removed", id, shift, new { reason = input.Reason.Trim() }); return null;
    });
    [HttpPost("leave")]
    public Task<IActionResult> RequestLeave(LeaveInput input) => Change(s => {
        if (input.From.Year < 2020 || input.From.Year > 2100) return BadRequest();
        DateOnly[] dates;
        try { dates = EkipoLeaveRules.CountDates(input.From, input.Until, input.Kind, Policy(s, Actor.Id, input.From.Year)); }
        catch (ArgumentException e) { return BadRequest(new { message = e.Message }); }
        if (dates.Length == 0) return BadRequest(new { message = "No chargeable days in range." });
        if (s.LeaveRequests.Any(x => x.UserId == Actor.Id && x.Status is "pending" or "approved" && x.From <= input.Until && x.Until >= input.From)) return Conflict(new { message = "Absence overlaps an existing request." });
        var request = new EkipoLeave(Guid.NewGuid().ToString(), Actor.Id, Actor.Name, input.Kind, input.From, input.Until, dates, "pending", DateTime.UtcNow);
        s.LeaveRequests.Add(request); Audit("ekipo.leave-request", request.Id, null, new { request.Kind, request.From, request.Until });
        return null;
    });
    [HttpPost("leave/{id}/decision")]
    public Task<IActionResult> DecideLeave(string id, LeaveDecision input) => Change(s => {
        var i = s.LeaveRequests.FindIndex(x => x.Id == id); if (i < 0) return NotFound();
        var before = s.LeaveRequests[i];
        if (input.Note?.Length > 500) return BadRequest();
        if (input.Action == "withdraw") {
            if (before.UserId != Actor.Id || before.Status != "pending") return StatusCode(403);
        } else {
            if (!Owner) return StatusCode(403);
            if (!new[] { "approve", "reject", "cancel" }.Contains(input.Action)) return BadRequest();
            if ((input.Action == "cancel" && before.Status != "approved") || (input.Action != "cancel" && before.Status != "pending")) return Conflict();
            if (input.Action is "reject" or "cancel" && string.IsNullOrWhiteSpace(input.Note)) return BadRequest(new { message = "A reason is required." });
            if (input.Action == "approve") {
                if (before.Kind == "sick" && before.DocumentId == null) return Conflict(new { message = "Attach medical certificate first." });
                var policy = Policy(s, before.UserId, before.From.Year);
                var limit = before.Kind == "paid" ? policy.Paid : policy.Unpaid;
                if (before.Kind != "sick" && EkipoLeaveRules.Used(s.LeaveRequests, before.UserId, before.From.Year, before.Kind) + before.Dates.Length > limit) return Conflict(new { message = "Insufficient leave balance." });
                if (s.Shifts.Any(x => x.UserId == before.UserId && DateOnly.FromDateTime(x.Date) >= before.From && DateOnly.FromDateTime(x.Date) <= before.Until)) return Conflict(new { message = "Published shifts conflict. Reassign or remove them first." });
            }
        }
        var status = input.Action switch { "approve" => "approved", "reject" => "rejected", _ => "cancelled" };
        s.LeaveRequests[i] = before with { Status = status, DecidedBy = Actor.Id, DecidedAt = DateTime.UtcNow, DecisionNote = input.Note?.Trim() };
        Audit("ekipo.leave-" + input.Action, id, new { before.Status }, new { status });
        return null;
    });
    [HttpPut("leave/policy/{userId:int}/{year:int}")]
    public Task<IActionResult> LeavePolicy(int userId, int year, EkipoLeavePolicy input) => ChangeAsync(async s => {
        if (!Owner) return StatusCode(403);
        if (year < 2020 || year > 2100 || input.Paid < 0 || input.Paid > 366 || input.Unpaid < 0 || input.Unpaid > 366 || input.Days.Length == 0 || input.Days.Any(x => x < 0 || x > 6) || (input.Holidays ?? []).Any(x => x.Year != year) || !await db.AdminUsers.AnyAsync(x => x.Id == userId && x.IsActive)) return BadRequest();
        if (input.Paid < EkipoLeaveRules.Used(s.LeaveRequests, userId, year, "paid") || input.Unpaid < EkipoLeaveRules.Used(s.LeaveRequests, userId, year, "unpaid")) return Conflict();
        var key = $"{userId}:{year}"; var before = Policy(s, userId, year);
        s.LeavePolicies[key] = input; Audit("ekipo.leave-policy", key, before, input); return null;
    });
    [HttpPost("leave/{id}/document"), RequestSizeLimit(5600000)]
    public async Task<IActionResult> LeaveDocument(string id, [FromForm] IFormFile file)
    {
        if (!ValidIdentity) return Unauthorized();
        if (file == null || file.Length < 4 || file.Length > 5 * 1024 * 1024) return BadRequest();
        using var buffer = new MemoryStream(); await file.CopyToAsync(buffer); var bytes = buffer.ToArray();
        var mime = bytes.AsSpan().StartsWith("%PDF-"u8) ? "application/pdf" : bytes.AsSpan().StartsWith(new byte[]{137,80,78,71,13,10,26,10}) ? "image/png" : bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255 ? "image/jpeg" : null;
        if (mime == null) return BadRequest(new { message = "Use PDF, PNG or JPEG up to 5 MiB." });
        HttpContext.Items["EkipoFingerprint"] = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(bytes));
        return await ChangeAsync(async s => {
            var i = s.LeaveRequests.FindIndex(x => x.Id == id); if (i < 0) return NotFound();
            var request = s.LeaveRequests[i];
            if (request.UserId != Actor.Id || request.Status != "pending" || request.Kind != "sick") return StatusCode(403);
            var key = "ekipo.medical." + id;
            var doc = await store.Documents.SingleOrDefaultAsync(x => x.Key == key);
            if (doc == null) {
                if (await store.Documents.CountAsync(x => x.Key.StartsWith("ekipo.medical.")) >= 100) return Conflict(new { message = "Document storage limit reached." });
                doc = new AppSetting { Key = key }; store.Documents.Add(doc);
            }
            doc.Value = JsonSerializer.Serialize(new VoiceData(mime, Convert.ToBase64String(bytes)), Json); doc.UpdatedAtUtc = DateTime.UtcNow;
            s.LeaveRequests[i] = request with { DocumentId = id, DocumentMime = mime };
            // No filename, diagnosis, bytes or certificate text in audit logs.
            Audit("ekipo.leave-document", id, null, new { attached = true }); return null;
        });
    }
    [HttpGet("leave/{id}/document")]
    public async Task<IActionResult> GetLeaveDocument(string id)
    {
        if (!ValidIdentity) return Unauthorized();
        var request = (await Read()).LeaveRequests.SingleOrDefault(x => x.Id == id);
        if (request == null || (!Owner && request.UserId != Actor.Id)) return NotFound();
        var raw = await store.Documents.Where(x => x.Key == "ekipo.medical." + id).Select(x => x.Value).FirstOrDefaultAsync();
        if (raw == null) return NotFound();
        var doc = JsonSerializer.Deserialize<VoiceData>(raw, Json)!;
        Response.Headers.CacheControl = "private, no-store"; Response.Headers["X-Content-Type-Options"] = "nosniff";
        return File(Convert.FromBase64String(doc.Base64), doc.MimeType, "certificate" + (doc.MimeType == "application/pdf" ? ".pdf" : doc.MimeType == "image/png" ? ".png" : ".jpg"));
    }
}
