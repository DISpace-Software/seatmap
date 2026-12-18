using SeatMap.Api.Filters;
using SeatMap.Api.Services;
using Microsoft.AspNetCore.Mvc;

namespace SeatMap.Api.Controllers;

[ApiController]
[Route("api/restaurant-closure")]
public class RestaurantClosureController : ControllerBase
{
    private readonly RestaurantClosureService _closures;

    public RestaurantClosureController(RestaurantClosureService closures)
    {
        _closures = closures;
    }

    [HttpGet]
    [HttpGet("~/api/v1/restaurants/{restaurantId}/closure")]
    public async Task<IActionResult> Get()
    {
        Response.Headers.CacheControl = "no-store";
        var settings = await _closures.GetAsync();
        return Ok(ToResponse(settings));
    }

    [HttpPut]
    [AdminAuthorize(AdminRoleAccess.Administrator, AdminRoleAccess.Owner, AdminRoleAccess.Developer)]
    public async Task<IActionResult> Save([FromBody] RestaurantClosureSettings request)
    {
        if (request.StartDate == default || request.EndDate == default)
            return BadRequest(new { message = "Началната и крайната дата са задължителни." });
        if (request.EndDate < request.StartDate)
            return BadRequest(new { message = "Крайната дата не може да бъде преди началната." });
        if (string.IsNullOrWhiteSpace(request.Message))
            return BadRequest(new { message = "Текстът на уведомлението е задължителен." });

        try { return Ok(ToResponse(await _closures.SaveAsync(request))); }
        catch (RestaurantClosureChangedException) { return Conflict(new { code = "CLOSURE_CHANGED" }); }
        catch (ArgumentException error) { return BadRequest(new { message = error.Message }); }
    }

    private object ToResponse(RestaurantClosureSettings settings)
    {
        var today = RestaurantClosureService.GetRestaurantToday();
        var display = settings.ForDisplay(today);
        return new
        {
            display.Enabled,
            display.StartDate,
            display.EndDate,
            display.ReopenDate,
            display.Message,
            Revision = _closures.RevisionFor(settings),
            AdditionalPeriods = display.AdditionalPeriods ?? [],
            IsActive = RestaurantClosureService.Contains(display, today)
        };
    }
}
