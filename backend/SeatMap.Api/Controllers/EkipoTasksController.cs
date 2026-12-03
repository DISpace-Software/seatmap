using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Models;
using SeatMap.Api.Services.Ekipo;

namespace SeatMap.Api.Controllers;

public sealed partial class EkipoController
{
    public sealed record TaskFileInput(string? Id, string Name, string? Base64);
    [HttpGet("task-people")]
    public async Task<IActionResult> TaskPeople() => !ValidIdentity ? Unauthorized() : Ok(new { people = await db.AdminUsers.Where(x => x.IsActive).Select(x => new { x.Id, x.Name }).ToArrayAsync() });

    [HttpPost("tasks"), RequestSizeLimit(9000000)]
    public Task<IActionResult> AddTask(TaskInput input) => SaveTask(null, input);
    [HttpPut("tasks/{id}"), RequestSizeLimit(9000000)]
    public Task<IActionResult> EditTask(string id, TaskInput input) => SaveTask(id, input);

    private Task<IActionResult> SaveTask(string? id, TaskInput input) => ChangeAsync(async s => {
        var previous = id == null ? null : s.Tasks.SingleOrDefault(x => x.Id == id);
        if (id != null && previous == null) return NotFound();
        if (string.IsNullOrWhiteSpace(input.Title) || input.Title.Length > 160 || string.IsNullOrWhiteSpace(input.Department) || input.Department.Length > 50 || !EkipoRules.Priorities.Contains(input.Priority) || input.Due == default || (input.Description?.Length ?? 0) > 4000)
            return BadRequest(new { message = "Invalid task details." });
        if (input.AssigneeId != null && !await db.AdminUsers.AnyAsync(x => x.Id == input.AssigneeId && x.IsActive)) return BadRequest(new { message = "Choose an active employee." });
        // Null preserves attachments for older clients. An explicit empty list removes them.
        var inputs = input.Attachments ?? (previous?.Attachments ?? []).Select(x => new TaskFileInput(x.Id, x.Name, null)).ToArray();
        if (inputs.Length > 3) return BadRequest(new { message = "Maximum three attachments." });
        var files = new List<EkipoTaskFile>();
        var documents = new List<AppSetting>();
        foreach (var f in inputs) {
            if (f.Id != null) {
                var existing = previous?.Attachments?.SingleOrDefault(x => x.Id == f.Id);
                if (existing == null || files.Any(x => x.Id == f.Id) || f.Base64 != null) return BadRequest();
                files.Add(existing); continue;
            }
            byte[] bytes;
            try { bytes = Convert.FromBase64String(f.Base64 ?? ""); } catch (FormatException) { return BadRequest(); }
            if (bytes.Length < 4 || bytes.Length > 2 * 1024 * 1024 || string.IsNullOrWhiteSpace(f.Name) || f.Name.Length > 180) return BadRequest();
            var mime = bytes.AsSpan().StartsWith("%PDF-"u8) ? "application/pdf" : bytes.AsSpan().StartsWith(new byte[]{137,80,78,71,13,10,26,10}) ? "image/png" : bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255 ? "image/jpeg" : null;
            if (mime == null) return BadRequest(new { message = "Use PDF, PNG or JPEG up to 2 MiB." });
            var fileId = Guid.NewGuid().ToString();
            var safeName = Path.GetFileName(f.Name.Replace('\\', '/'));
            if (safeName.Any(char.IsControl)) return BadRequest();
            files.Add(new(fileId, safeName, mime, bytes.Length));
            documents.Add(new AppSetting { Key = "ekipo.taskfile." + fileId, Value = JsonSerializer.Serialize(new VoiceData(mime, Convert.ToBase64String(bytes)), Json), UpdatedAtUtc = DateTime.UtcNow });
        }
        if (await store.Documents.CountAsync(x => x.Key.StartsWith("ekipo.taskfile.")) + documents.Count > 300) return Conflict(new { message = "Attachment storage limit reached." });
        var task = new EkipoTask(id ?? Guid.NewGuid().ToString(), input.Title.Trim(), input.Department.Trim(), input.Priority, previous?.Status ?? "new", input.Due.ToUniversalTime(), (input.Description ?? "").Trim(), input.AssigneeId, files.ToArray());
        foreach (var old in previous?.Attachments ?? []) {
            if (files.Any(x => x.Id == old.Id)) continue;
            var doc = await store.Documents.SingleOrDefaultAsync(x => x.Key == "ekipo.taskfile." + old.Id);
            if (doc != null) store.Documents.Remove(doc);
        }
        store.Documents.AddRange(documents);
        if (previous == null) s.Tasks.Add(task); else s.Tasks[s.Tasks.IndexOf(previous)] = task;
        Audit("ekipo.task-save", task.Id, null, new { task.AssigneeId, attachmentCount = files.Count });
        return null;
    });

    [HttpGet("tasks/{taskId}/files/{fileId}")]
    public async Task<IActionResult> TaskFile(string taskId, string fileId)
    {
        if (!ValidIdentity) return Unauthorized();
        var file = (await Read()).Tasks.SingleOrDefault(x => x.Id == taskId)?.Attachments?.SingleOrDefault(x => x.Id == fileId);
        if (file == null) return NotFound();
        var raw = await store.Documents.Where(x => x.Key == "ekipo.taskfile." + fileId).Select(x => x.Value).FirstOrDefaultAsync();
        if (raw == null) return NotFound();
        var data = JsonSerializer.Deserialize<VoiceData>(raw, Json)!;
        Response.Headers.CacheControl = "private, no-store";
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        return File(Convert.FromBase64String(data.Base64), data.MimeType, file.Name);
    }
}
