using System.ComponentModel.DataAnnotations;
using SeatMap.Api.Application.Sommelier;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;
using SeatMap.Api.Filters;
using SeatMap.Api.Platform.Data;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Sommelier;
namespace SeatMap.Api.Controllers;

[ApiController, Route("api/sommelier")]
public sealed class SommelierController(AppDbContext db, IServiceProvider services, AuditService audit) : ControllerBase
{
    private PlatformDbContext? Platform => services.GetService<PlatformDbContext>();
    [HttpGet("~/api/v1/restaurants/{restaurantId}/sommelier")]
    public async Task<IActionResult> Recommend([FromQuery] SommelierRequest request)
    {
        Response.Headers.CacheControl = "no-store";
        var result = await new GetDishPairings(db, Platform).Recommend(request, HttpContext.RequestAborted);
        return result == null ? NotFound(new { code = "DISH_NOT_FOUND" }) : Ok(result);
    }

    [HttpGet("~/api/v1/restaurants/{restaurantId}/sommelier/menu")]
    public async Task<IActionResult> Menu([FromQuery, RegularExpression("^(bg|en|ru)$")] string language = "bg")
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await new GetDishPairings(db, Platform).Menu(language, HttpContext.RequestAborted));
    }

    [HttpGet("configuration"), AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator)]
    public async Task<IActionResult> Configuration()
    {
        Response.Headers.CacheControl = "no-store";
        var platform = Platform;
        return Ok(new {
            profiles = await db.SommelierProfiles.AsNoTracking().OrderBy(x => x.MenuItemId).ToListAsync(),
            wines = platform == null ? [] : await platform.SommelierWines.AsNoTracking().OrderBy(x => x.Name).ToListAsync(),
            canEditCatalogue = AdminAuthService.Current(HttpContext)?.Role == AdminRoleAccess.Developer,
            platformAvailable = platform != null
        });
    }
    [HttpPut("profiles/{id:int}"), AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator)]
    public async Task<IActionResult> SaveProfile(int id, SommelierProfile profile)
    {
        if (id != profile.MenuItemId || !await db.MenuItems.AnyAsync(x => x.Id == id)) return BadRequest(new { code = "MENU_ITEM_INVALID" });
        if (profile.Kind == "wine" && (profile.WineId == null || Platform == null || !await Platform.SommelierWines.AnyAsync(x => x.Id == profile.WineId && (!profile.Verified || x.Verified))))
            return BadRequest(new { code = "WINE_PROFILE_REQUIRED" });
        var old = await db.SommelierProfiles.AsNoTracking().SingleOrDefaultAsync(x => x.MenuItemId == id);
        profile.UpdatedAtUtc = DateTime.UtcNow;
        if (old == null) db.SommelierProfiles.Add(profile); else db.SommelierProfiles.Update(profile);
        await audit.RecordAsync(HttpContext, "SommelierProfile.Update", "MenuItem", id.ToString(), old, profile);
        return Ok(profile);
    }
    // Only a platform developer may alter knowledge shared by all restaurants.
    [HttpPut("wines/{id:guid}"), AdminAuthorize(AdminRoleAccess.Developer)]
    public async Task<IActionResult> SaveWine(Guid id, SommelierWine wine)
    {
        var platform = Platform;
        if (platform == null) return StatusCode(503, new { code = "PLATFORM_UNAVAILABLE" });
        if (id == Guid.Empty || id != wine.Id || string.IsNullOrWhiteSpace(wine.Name) || string.IsNullOrWhiteSpace(wine.Source)) return BadRequest();
        var old = await platform.SommelierWines.AsNoTracking().SingleOrDefaultAsync(x => x.Id == id);
        if (old == null) platform.SommelierWines.Add(wine); else platform.SommelierWines.Update(wine);
        await platform.SaveChangesAsync();
        await audit.RecordAsync(HttpContext, "SommelierWine.Update", "SommelierWine", id.ToString(), old, wine);
        return Ok(wine);
    }
}
