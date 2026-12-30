using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SeatMap.Api.Application.Pickup;
using SeatMap.Api.Filters;
using SeatMap.Api.Services;

namespace SeatMap.Api.Controllers;

[ApiController, Route("api/pickup/orders")]
[ResponseCache(Location = ResponseCacheLocation.None, NoStore = true)]
public sealed class PickupOrdersController(PickupOrderService orders) : ControllerBase
{
    private const string GuestRoute = "~/api/v1/restaurants/{restaurantId}/pickup/orders";

    [HttpPost(GuestRoute), RequestSizeLimit(32 * 1024), EnableRateLimiting("guest-pickup")]
    public Task<IActionResult> Place([FromBody] PickupRequest request, CancellationToken ct) =>
        Respond(orders.PlaceAsync(request, ct));

    [HttpPost("~/api/v1/restaurants/{restaurantId}/pickup/groups"), RequestSizeLimit(16384), EnableRateLimiting("pickup-groups")]
    public Task<IActionResult> Group(string restaurantId, [FromBody] GroupAction action, CancellationToken ct) =>
        restaurantId == "casa-di-fratelli" && action.Action is "read" or "join" or "save" or "lock" ? Respond(orders.GroupAsync(action, ct)) :
            Task.FromResult<IActionResult>(NotFound());

    [HttpPost("~/api/v1/restaurants/{restaurantId}/pickup/groups/orders"), RequestSizeLimit(16384), EnableRateLimiting("guest-pickup")]
    public Task<IActionResult> GroupOrder(string restaurantId, [FromBody] GroupAction action, CancellationToken ct) =>
        restaurantId == "casa-di-fratelli" && action.Action is "create" or "checkout" ? Respond(orders.GroupAsync(action, ct)) :
            Task.FromResult<IActionResult>(NotFound());

    // A client that lost the POST response can recover its receipt without
    // persisting contact details or submitting another order.
    [HttpGet(GuestRoute + "/current")]
    public Task<IActionResult> Current([FromHeader(Name = "X-Pickup-Token")] string? token, CancellationToken ct) =>
        Respond(orders.StatusAsync(null, token, ct));

    [HttpGet(GuestRoute + "/{id:guid}")]
    public Task<IActionResult> Status(Guid id, [FromHeader(Name = "X-Pickup-Token")] string? token, CancellationToken ct) =>
        Respond(orders.StatusAsync(id, token, ct));

    [HttpGet, AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator, AdminRoleAccess.Waiter)]
    public Task<IActionResult> Queue([FromQuery] bool summary, CancellationToken ct) =>
        Respond(orders.QueueAsync(summary, ct));

    [HttpGet("history"), AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator)]
    public Task<IActionResult> History([FromQuery] DateOnly from, [FromQuery] DateOnly to, CancellationToken ct) =>
        Respond(orders.HistoryAsync(from, to, ct));

    [HttpGet("{id:guid}"), AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator, AdminRoleAccess.Waiter)]
    public Task<IActionResult> StaffOrder(Guid id, CancellationToken ct) =>
        Respond(orders.StaffOrderAsync(id, ct));

    [HttpPatch("{id:guid}"), RequestSizeLimit(8 * 1024)]
    [AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator, AdminRoleAccess.Waiter)]
    public Task<IActionResult> Update(Guid id, [FromBody] PickupUpdate request, CancellationToken ct) =>
        Respond(orders.UpdateAsync(id, request, HttpContext, ct));

    private async Task<IActionResult> Respond<T>(Task<T> action)
    {
        try { return Ok(await action); }
        catch (PickupProblem problem) { return StatusCode(problem.Status, new { code = problem.Message }); }
    }
}
