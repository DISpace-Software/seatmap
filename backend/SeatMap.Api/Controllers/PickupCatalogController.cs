using Microsoft.AspNetCore.Mvc;
using SeatMap.Api.Application.Pickup;
using SeatMap.Api.Filters;
using SeatMap.Api.Services;

namespace SeatMap.Api.Controllers;

[ApiController, Route("api/pickup")]
[ResponseCache(Location = ResponseCacheLocation.None, NoStore = true)]
public sealed class PickupCatalogController(PickupCatalogService service, AuditService audit) : ControllerBase
{
    [HttpGet("~/api/v1/restaurants/{restaurantId}/pickup")]
    public async Task<IActionResult> Get([FromQuery] string language = "bg", [FromQuery] bool catalog = false,
        CancellationToken ct = default)
    {
        if (language is not ("bg" or "en" or "ru")) return BadRequest(new { code = "INVALID_LANGUAGE" });
        var current = await service.GetAsync(language, catalog, ct);
        // Keep checking availability on every read. A tab with the exact current
        // revision can reuse its local photo without caching the schedule.
        if (current.Lunch is { Revision.Length: > 0 } lunch &&
            Request.Headers["X-Lunch-Revision"].ToString() == lunch.Revision)
            current = current with { Lunch = lunch with { Photo = "" } };
        return Ok(current);
    }

    [HttpGet("settings"), AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator)]
    public async Task<IActionResult> Settings(CancellationToken ct) => Ok(await service.GetSettingsAsync(ct));

    [HttpPut("settings"), AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator)]
    [RequestSizeLimit(16 * 1024)]
    public async Task<IActionResult> SaveSettings([FromBody] PickupSettings request, CancellationToken ct)
    {
        if (!request.IsValid()) return BadRequest(new { code = "INVALID_SETTINGS" });
        var saved = await service.SaveSettingsAsync(request, HttpContext, audit, ct);
        return saved == null ? Conflict(new { code = "VERSION_CONFLICT" }) : Ok(saved);
    }

    [HttpGet("lunch/{date}"), AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator)]
    public async Task<IActionResult> Lunch(string date, CancellationToken ct)
    {
        if (!LunchMenu.ValidDate(date)) return BadRequest(new { code = "INVALID_DATE" });
        return Ok(await service.GetLunchAsync(date, ct));
    }

    [HttpGet("lunch-dictionary"), AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator)]
    public async Task<IActionResult> LunchDictionary(CancellationToken ct) =>
        Ok(await service.GetLunchDictionaryAsync(ct));

    [HttpPut("lunch/{date}"), AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator)]
    [RequestSizeLimit(2 * 1024 * 1024)]
    public async Task<IActionResult> SaveLunch(string date, [FromBody] LunchMenu request, CancellationToken ct)
    {
        if (!request.IsValid(date)) return BadRequest(new { code = "INVALID_LUNCH" });
        var saved = await service.SaveLunchAsync(request, HttpContext, audit, ct);
        return saved == null ? Conflict(new { code = "VERSION_CONFLICT" }) : Ok(saved);
    }
}
