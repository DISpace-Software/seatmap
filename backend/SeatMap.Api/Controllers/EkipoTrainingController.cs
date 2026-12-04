using Microsoft.AspNetCore.Mvc;
using SeatMap.Api.Services.Ekipo;
namespace SeatMap.Api.Controllers;

public sealed partial class EkipoController
{
    public sealed record TrainingStepInput(string Title, string Body, string? Url);
    public sealed record TrainingInput(string? Id, int? Revision, string Title, string Department, string? Description, TrainingStepInput[] Steps);
    public sealed record TrainingCompleteInput(int Revision, string StepId);
    public sealed record TrainingReviewInput(int Revision, int UserId, string Decision, string? Feedback);
    public sealed record TrainingRevisionInput(int Revision);
    [HttpPost("training"), RequestSizeLimit(300000)]
    public Task<IActionResult> SaveTraining(TrainingInput input) => Change(s => {
        if (!Manager) return StatusCode(403);
        var old = input.Id == null ? null : s.TrainingCourses.SingleOrDefault(x => x.Id == input.Id);
        if (input.Id != null && old == null) return NotFound();
        if (old != null && old.Revision != input.Revision) return Conflict(new { message = "Training changed. Reload before editing." });
        if (string.IsNullOrWhiteSpace(input.Title) || input.Title.Length > 160 || (input.Description?.Length ?? 0) > 2000 || !new[]{"kitchen","service","bar","management","general"}.Contains(input.Department) || input.Steps == null || input.Steps.Length is < 1 or > 20 || input.Steps.Any(x => x == null || string.IsNullOrWhiteSpace(x.Title) || x.Title.Length > 160 || string.IsNullOrWhiteSpace(x.Body) || x.Body.Length > 10000 || (x.Url?.Length ?? 0) > 2000 || !TrainingUrl(x.Url))) return BadRequest(new { message = "Invalid training details or material URL." });
        if (old == null && s.TrainingCourses.Count >= 100) return Conflict();
        var course = new EkipoTrainingCourse(old?.Id ?? Guid.NewGuid().ToString(), input.Title.Trim(), input.Department, input.Description?.Trim() ?? "", (old?.Revision ?? 0) + 1, input.Steps.Select(x => new EkipoTrainingStep(Guid.NewGuid().ToString(), x.Title.Trim(), x.Body.Trim(), x.Url ?? "")).ToArray());
        if (old == null) s.TrainingCourses.Add(course); else s.TrainingCourses[s.TrainingCourses.IndexOf(old)] = course;
        Audit("ekipo.training-save", course.Id, old?.Revision, course.Revision);
        return null;
    });
    private static bool TrainingUrl(string? url) => string.IsNullOrEmpty(url) || Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme == "https" && u.UserInfo.Length == 0;

    [HttpPost("training/{id}/complete")]
    public Task<IActionResult> CompleteTraining(string id, TrainingCompleteInput input) => Change(s => {
        var course = s.TrainingCourses.SingleOrDefault(x => x.Id == id);
        if (course == null) return NotFound();
        if (course.Revision != input.Revision) return Conflict();
        var progress = s.TrainingProgress.SingleOrDefault(x => x.CourseId == id && x.UserId == Actor.Id && x.Revision == input.Revision);
        var completed = progress?.CompletedStepIds ?? [];
        if (progress != null && progress.Status != "progress" || completed.Length >= course.Steps.Length || course.Steps[completed.Length].Id != input.StepId) return BadRequest();
        var updated = new EkipoTrainingProgress(id, Actor.Id, input.Revision, [..completed, input.StepId], completed.Length + 1 == course.Steps.Length ? "review" : "progress", "", null, DateTime.UtcNow);
        if (progress == null) s.TrainingProgress.Add(updated); else s.TrainingProgress[s.TrainingProgress.IndexOf(progress)] = updated;
        Audit("ekipo.training-stage", id, null, new { Actor.Id, input.StepId });
        return null;
    });
    [HttpPost("training/{id}/review")]
    public Task<IActionResult> ReviewTraining(string id, TrainingReviewInput input) => Change(s => {
        if (!Manager || input.UserId == Actor.Id) return StatusCode(403);
        var course = s.TrainingCourses.SingleOrDefault(x => x.Id == id);
        if (course == null || course.Revision != input.Revision) return Conflict();
        var progress = s.TrainingProgress.SingleOrDefault(x => x.CourseId == id && x.UserId == input.UserId && x.Revision == input.Revision);
        if (progress?.Status != "review" || !new[]{"approved","returned"}.Contains(input.Decision) || (input.Feedback?.Length ?? 0) > 2000 || input.Decision == "returned" && string.IsNullOrWhiteSpace(input.Feedback)) return BadRequest();
        s.TrainingProgress[s.TrainingProgress.IndexOf(progress)] = progress with { Status = input.Decision, Feedback = input.Feedback ?? "", ReviewedBy = Actor.Id, UpdatedAt = DateTime.UtcNow };
        Audit("ekipo.training-review", id, null, new { input.UserId, input.Decision });
        return null;
    });
    [HttpPost("training/{id}/resubmit")]
    public Task<IActionResult> ResubmitTraining(string id, TrainingRevisionInput input) => Change(s => {
        var course = s.TrainingCourses.SingleOrDefault(x => x.Id == id);
        var progress = s.TrainingProgress.SingleOrDefault(x => x.CourseId == id && x.UserId == Actor.Id && x.Revision == input.Revision);
        if (course?.Revision != input.Revision || progress?.Status != "returned") return Conflict();
        s.TrainingProgress[s.TrainingProgress.IndexOf(progress)] = progress with { Status = "review", UpdatedAt = DateTime.UtcNow };
        Audit("ekipo.training-resubmit", id, null, Actor.Id);
        return null;
    });
}
