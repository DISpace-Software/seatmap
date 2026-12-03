using Microsoft.AspNetCore.Mvc;
using SeatMap.Api.Filters;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Ekipo.Calendar;

namespace SeatMap.Api.Controllers;

[ApiController, Route("api/ekipo/google"), Microsoft.AspNetCore.RateLimiting.EnableRateLimiting("guest-auth")]
public sealed class EkipoGoogleCalendarController(GoogleCalendarSync calendar) : ControllerBase
{
    private int UserId => AdminAuthService.Current(HttpContext)?.Id ?? 0;
    [HttpGet("status"), AdminAuthorize]
    public async Task<IActionResult> Status()
    {
        if (UserId <= 0) return Unauthorized();
        Response.Headers.CacheControl = "no-store";
        var link = await calendar.Read(UserId);
        return Ok(new { configured = calendar.Configured, connected = link.RefreshToken != null, status = link.Status, lastSyncedAt = link.LastSyncedAt });
    }
    [HttpPost("connect"), AdminAuthorize]
    public async Task<IActionResult> Connect()
    {
        if (UserId <= 0) return Unauthorized();
        if (!calendar.Configured) return StatusCode(503, new { message = "Google Calendar is not configured." });
        Response.Headers.CacheControl = "no-store";
        return Ok(new { url = await calendar.Start(UserId) });
    }
    [HttpPost("sync"), AdminAuthorize]
    public async Task<IActionResult> Sync()
    {
        if (UserId <= 0) return Unauthorized();
        if (!calendar.Configured) return StatusCode(503);
        await calendar.Sync(UserId); return await Status();
    }
    [HttpDelete("connection"), AdminAuthorize]
    public async Task<IActionResult> Disconnect()
    {
        if (UserId <= 0) return Unauthorized();
        await calendar.Disconnect(UserId); return await Status();
    }
    [HttpGet("authorize/{restaurantId}")]
    public async Task<IActionResult> Authorize(string ticket)
    {
        if (!calendar.Configured || ticket.Length > 100) return BadRequest();
        Response.Headers.CacheControl = "no-store"; Response.Headers["Referrer-Policy"] = "no-referrer";
        var result = await calendar.Authorize(ticket); if (result == null) return BadRequest();
        Response.Cookies.Append("__Host-ekipo-calendar", result.Value.Cookie, new CookieOptions { HttpOnly = true, Secure = true, SameSite = SameSiteMode.Lax, Path = "/", MaxAge = TimeSpan.FromMinutes(10) });
        return Redirect(result.Value.Url);
    }
    [HttpGet("callback/{restaurantId}")]
    public async Task<IActionResult> Callback(string? state, string? code, string? error)
    {
        Response.Headers.CacheControl = "no-store"; Response.Headers["Referrer-Policy"] = "no-referrer";
        Response.Headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'";
        if (!calendar.Configured || state == null || state.Length > 100 || code?.Length > 4096) return BadRequest();
        var ok = false;
        try { ok = await calendar.Complete(state, Request.Cookies["__Host-ekipo-calendar"] ?? "", error == null ? code : null); }
        catch (GoogleCalendarException) { }
        Response.Cookies.Delete("__Host-ekipo-calendar", new CookieOptions { Secure = true, Path = "/" });
        return Content(ok ? "Google Календар е свързан. Върнете се в EKIPO. / Calendar connected. Return to EKIPO." : "Свързването не е завършено. Опитайте отново от EKIPO. / Connection incomplete. Try again from EKIPO.", "text/plain; charset=utf-8");
    }
}
