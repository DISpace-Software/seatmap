using SeatMap.Api.Services.Tenancy;
using SeatMap.Api.Data;
using SeatMap.Api.Filters;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using System.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace SeatMap.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class MenuController : ControllerBase
{
    private const int MaxInlineImageLength = 650_000;
    private readonly AppDbContext _db;
    private readonly EmailService _emailService;
    private readonly ILogger<MenuController> _logger;
    private readonly AuditService _audit;
    private readonly TenantBrandingService _branding;

    public MenuController(
        AppDbContext db,
        EmailService emailService,
        ILogger<MenuController> logger,
        AuditService audit, TenantBrandingService branding)
    {
        _db = db;
        _emailService = emailService;
        _logger = logger;
        _audit = audit;
        _branding = branding;
    }

    private static void AddParameter(IDbCommand command, string name, object? value)
    {
        var parameter = command.CreateParameter();
        parameter.ParameterName = name;
        parameter.Value = value ?? DBNull.Value;
        command.Parameters.Add(parameter);
    }

    private static object? ToAuditSnapshot(MenuItem? item)
    {
        if (item == null) return null;

        return new
        {
            item.Id,
            item.NameBg,
            item.NameEn,
            item.NameRu,
            item.DescriptionBg,
            item.DescriptionEn,
            item.DescriptionRu,
            HasImage = !string.IsNullOrWhiteSpace(item.ImageUrl),
            ImageUrlLength = item.ImageUrl?.Length ?? 0,
            item.Weight,
            item.Price,
            item.Department,
            item.Category,
            item.IsActive,
            item.NotifySubscribers
        };
    }

    private static string NormalizeImageUrl(string? imageUrl)
    {
        return imageUrl?.Trim() ?? string.Empty;
    }

    private static bool IsImageUrlTooLarge(string imageUrl)
    {
        return imageUrl.StartsWith("data:", StringComparison.OrdinalIgnoreCase) &&
            imageUrl.Length > MaxInlineImageLength;
    }

    private async Task EnsureConnectionOpenAsync()
    {
        var connection = _db.Database.GetDbConnection();

        if (connection.State != ConnectionState.Open)
        {
            await connection.OpenAsync();
        }
    }

    private static bool ReadBoolean(IDataRecord reader, int index, bool fallback = false)
    {
        if (reader.IsDBNull(index)) return fallback;

        var value = reader.GetValue(index);
        return value switch
        {
            bool boolValue => boolValue,
            int intValue => intValue != 0,
            long longValue => longValue != 0,
            short shortValue => shortValue != 0,
            string stringValue => stringValue.Equals("true", StringComparison.OrdinalIgnoreCase) || stringValue == "1",
            _ => Convert.ToBoolean(value)
        };
    }

    private async Task<List<object>> ReadMenuItemsAsync()
    {
        await EnsureConnectionOpenAsync();

        await using var command = _db.Database.GetDbConnection().CreateCommand();
        command.CommandText = """
            SELECT
                "Id",
                "NameBg",
                "NameEn",
                "NameRu",
                "DescriptionBg",
                "DescriptionEn",
                "DescriptionRu",
                "ImageUrl",
                "Weight",
                "Price",
                "Department",
                "Category",
                "IsActive",
                "NotifySubscribers"
            FROM "MenuItems"
            ORDER BY "Department", "Category", "NameBg";
            """;

        var items = new List<object>();
        await using var reader = await command.ExecuteReaderAsync();

        while (await reader.ReadAsync())
        {
            items.Add(new
            {
                Id = reader.GetInt32(0),
                NameBg = reader.IsDBNull(1) ? string.Empty : reader.GetString(1),
                NameEn = reader.IsDBNull(2) ? string.Empty : reader.GetString(2),
                NameRu = reader.IsDBNull(3) ? string.Empty : reader.GetString(3),
                DescriptionBg = reader.IsDBNull(4) ? string.Empty : reader.GetString(4),
                DescriptionEn = reader.IsDBNull(5) ? string.Empty : reader.GetString(5),
                DescriptionRu = reader.IsDBNull(6) ? string.Empty : reader.GetString(6),
                ImageUrl = CasaDrinkPhotos.Resolve(
                    reader.IsDBNull(7) ? string.Empty : reader.GetString(7),
                    _branding.IsCasa,
                    reader.IsDBNull(10) ? "Kitchen" : reader.GetString(10),
                    reader.IsDBNull(1) ? string.Empty : reader.GetString(1),
                    reader.IsDBNull(8) ? string.Empty : reader.GetString(8)),
                Weight = reader.IsDBNull(8) ? string.Empty : reader.GetString(8),
                Price = reader.IsDBNull(9) ? 0m : Convert.ToDecimal(reader.GetValue(9)),
                Department = reader.IsDBNull(10) ? "Kitchen" : reader.GetString(10),
                Category = reader.IsDBNull(11) ? "main" : reader.GetString(11),
                IsActive = ReadBoolean(reader, 12, true),
                NotifySubscribers = ReadBoolean(reader, 13)
            });
        }

        return items;
    }

    [HttpGet]
    [HttpGet("~/api/v1/restaurants/{restaurantId}/menu")]
    public async Task<IActionResult> Get()
    {
        try
        {
            var items = await ReadMenuItemsAsync();

            return Ok(items);
        }
        catch (Exception error)
        {
            _logger.LogError(error, "Failed to load menu items.");
            return StatusCode(500, new { message = "Failed to load menu items." });
        }
    }

    [HttpPost("seed")]
    [AdminAuthorize(AdminRoleAccess.Administrator, AdminRoleAccess.Owner, AdminRoleAccess.Developer)]
    public async Task<IActionResult> Seed()
    {
        // This catalogue belongs to Casa. Other restaurants manage their own menu.
        if (!_branding.IsCasa)
            return Conflict(new { code = "DEFAULT_MENU_UNAVAILABLE", message = "No default menu is configured for this restaurant." });

        try
        {
            var created = await MenuSeedData.SeedAsync(_db);
            var total = await _db.MenuItems.CountAsync();

            return Ok(new
            {
                Created = created,
                Total = total
            });
        }
        catch (Exception error)
        {
            _logger.LogError(error, "Failed to seed menu items.");
            return StatusCode(500, new { message = "Failed to seed menu items." });
        }
    }

    [HttpPost]
    [AdminAuthorize(AdminRoleAccess.Administrator, AdminRoleAccess.Owner, AdminRoleAccess.Developer)]
    public async Task<IActionResult> Create([FromBody] MenuItem item)
    {
        try
        {
            await EnsureConnectionOpenAsync();

            if (string.IsNullOrWhiteSpace(item.NameBg))
                return BadRequest(new { message = "Dish name is required." });

            if (item.Price <= 0)
                return BadRequest(new { message = "Dish price must be greater than zero." });

            item.NameBg = item.NameBg.Trim();
            item.NameEn = string.IsNullOrWhiteSpace(item.NameEn) ? item.NameBg : item.NameEn.Trim();
            item.NameRu = string.IsNullOrWhiteSpace(item.NameRu) ? item.NameBg : item.NameRu.Trim();
            item.DescriptionBg = item.DescriptionBg?.Trim() ?? string.Empty;
            item.DescriptionEn = item.DescriptionEn?.Trim() ?? string.Empty;
            item.DescriptionRu = item.DescriptionRu?.Trim() ?? string.Empty;
            item.ImageUrl = NormalizeImageUrl(item.ImageUrl);
            if (IsImageUrlTooLarge(item.ImageUrl))
                return StatusCode(StatusCodes.Status413PayloadTooLarge, new { message = "Dish photo is too large. Please upload a smaller image." });
            item.Weight = item.Weight?.Trim() ?? string.Empty;
            item.Department = string.IsNullOrWhiteSpace(item.Department) ? "Kitchen" : item.Department.Trim();
            item.Category = string.IsNullOrWhiteSpace(item.Category) ? "main" : item.Category.Trim();
            item.CreatedAtUtc = DateTime.UtcNow;

            await using var command = _db.Database.GetDbConnection().CreateCommand();
            command.CommandText = """
                INSERT INTO "MenuItems"
                ("NameBg", "NameEn", "NameRu", "DescriptionBg", "DescriptionEn", "DescriptionRu", "ImageUrl", "Weight", "Price", "Department", "Category", "IsActive", "NotifySubscribers", "CreatedAtUtc")
                VALUES
                (@nameBg, @nameEn, @nameRu, @descriptionBg, @descriptionEn, @descriptionRu, @imageUrl, @weight, @price, @department, @category, @isActive, @notifySubscribers, now())
                RETURNING "Id";
                """;
            AddParameter(command, "@nameBg", item.NameBg);
            AddParameter(command, "@nameEn", item.NameEn);
            AddParameter(command, "@nameRu", item.NameRu);
            AddParameter(command, "@descriptionBg", item.DescriptionBg);
            AddParameter(command, "@descriptionEn", item.DescriptionEn);
            AddParameter(command, "@descriptionRu", item.DescriptionRu);
            AddParameter(command, "@imageUrl", item.ImageUrl);
            AddParameter(command, "@weight", item.Weight);
            AddParameter(command, "@price", item.Price);
            AddParameter(command, "@department", item.Department);
            AddParameter(command, "@category", item.Category);
            AddParameter(command, "@isActive", item.IsActive);
            AddParameter(command, "@notifySubscribers", item.NotifySubscribers);

            item.Id = Convert.ToInt32(await command.ExecuteScalarAsync());
            await _audit.RecordAsync(HttpContext, "create", "MenuItem", item.Id.ToString(), after: ToAuditSnapshot(item));

            if (item.NotifySubscribers)
            {
                var branding = await _branding.GetAsync();
                var subscribers = await _db.CustomerProfiles
                    .Where(x => x.MarketingConsent && !string.IsNullOrWhiteSpace(x.Email))
                    .ToListAsync();

                foreach (var customer in subscribers)
                {
                    try
                    {
                        await _emailService.SendAsync(
                            customer.Email!,
                            $"Ново предложение · {branding.Name}",
                            $"""
                            <div style="font-family:Arial,sans-serif">
                                <h2>{item.NameBg}</h2>
                                <p>{item.DescriptionBg}</p>

                                <p>
                                    <strong>{item.Weight}</strong>
                                    ·
                                    <strong>€{item.Price:F2}</strong>
                                </p>

                                <p>
                                    Очакваме Ви в {System.Net.WebUtility.HtmlEncode(branding.Name)}.
                                </p>
                            </div>
                            """
                        );
                    }
                    catch
                    {
                    }
                }
            }

            return Ok(new
            {
                item.Id,
                item.NameBg,
                item.NameEn,
                item.NameRu,
                item.DescriptionBg,
                item.DescriptionEn,
                item.DescriptionRu,
                item.ImageUrl,
                item.Weight,
                item.Price,
                item.Department,
                item.Category,
                item.IsActive,
                item.NotifySubscribers
            });
        }
        catch (Exception error)
        {
            _logger.LogError(error, "Failed to create menu item.");
            return StatusCode(500, new { message = "Failed to create menu item." });
        }
    }

    [HttpPut("{id}")]
    [AdminAuthorize(AdminRoleAccess.Administrator, AdminRoleAccess.Owner, AdminRoleAccess.Developer)]
    public async Task<IActionResult> Update(int id, [FromBody] MenuItem updated)
    {
        try
        {
            await EnsureConnectionOpenAsync();

            var imageUrl = NormalizeImageUrl(updated.ImageUrl);
            if (IsImageUrlTooLarge(imageUrl))
                return StatusCode(StatusCodes.Status413PayloadTooLarge, new { message = "Dish photo is too large. Please upload a smaller image." });

            updated.NameBg = updated.NameBg?.Trim() ?? string.Empty;
            updated.NameEn = string.IsNullOrWhiteSpace(updated.NameEn) ? updated.NameBg : updated.NameEn.Trim();
            updated.NameRu = string.IsNullOrWhiteSpace(updated.NameRu) ? updated.NameBg : updated.NameRu.Trim();
            updated.DescriptionBg = updated.DescriptionBg?.Trim() ?? string.Empty;
            updated.DescriptionEn = updated.DescriptionEn?.Trim() ?? string.Empty;
            updated.DescriptionRu = updated.DescriptionRu?.Trim() ?? string.Empty;
            updated.ImageUrl = imageUrl;
            updated.Weight = updated.Weight?.Trim() ?? string.Empty;
            updated.Department = string.IsNullOrWhiteSpace(updated.Department) ? "Kitchen" : updated.Department.Trim();
            updated.Category = string.IsNullOrWhiteSpace(updated.Category) ? "main" : updated.Category.Trim();

            var before = await _db.MenuItems.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
            await using var command = _db.Database.GetDbConnection().CreateCommand();
            command.CommandText = """
                UPDATE "MenuItems"
                SET
                    "NameBg" = @nameBg,
                    "NameEn" = @nameEn,
                    "NameRu" = @nameRu,
                    "DescriptionBg" = @descriptionBg,
                    "DescriptionEn" = @descriptionEn,
                    "DescriptionRu" = @descriptionRu,
                    "ImageUrl" = @imageUrl,
                    "Weight" = @weight,
                    "Price" = @price,
                    "Department" = @department,
                    "Category" = @category,
                    "IsActive" = @isActive,
                    "NotifySubscribers" = @notifySubscribers,
                    "UpdatedAtUtc" = now()
                WHERE "Id" = @id;
                """;
            AddParameter(command, "@id", id);
            AddParameter(command, "@nameBg", updated.NameBg);
            AddParameter(command, "@nameEn", updated.NameEn);
            AddParameter(command, "@nameRu", updated.NameRu);
            AddParameter(command, "@descriptionBg", updated.DescriptionBg);
            AddParameter(command, "@descriptionEn", updated.DescriptionEn);
            AddParameter(command, "@descriptionRu", updated.DescriptionRu);
            AddParameter(command, "@imageUrl", updated.ImageUrl);
            AddParameter(command, "@weight", updated.Weight);
            AddParameter(command, "@price", updated.Price);
            AddParameter(command, "@department", updated.Department);
            AddParameter(command, "@category", updated.Category);
            AddParameter(command, "@isActive", updated.IsActive);
            AddParameter(command, "@notifySubscribers", updated.NotifySubscribers);

            var affectedRows = await command.ExecuteNonQueryAsync();
            if (affectedRows == 0)
                return NotFound();

            await _audit.RecordAsync(HttpContext, "update", "MenuItem", id.ToString(), ToAuditSnapshot(before), ToAuditSnapshot(updated));

            return Ok(new
            {
                Id = id,
                updated.NameBg,
                updated.NameEn,
                updated.NameRu,
                updated.DescriptionBg,
                updated.DescriptionEn,
                updated.DescriptionRu,
                updated.ImageUrl,
                updated.Weight,
                updated.Price,
                updated.Department,
                updated.Category,
                updated.IsActive,
                updated.NotifySubscribers
            });
        }
        catch (Exception error)
        {
            _logger.LogError(error, "Failed to update menu item {MenuItemId}.", id);
            return StatusCode(500, new { message = "Failed to update menu item." });
        }
    }

    [HttpDelete("{id}")]
    [AdminAuthorize(AdminRoleAccess.Administrator, AdminRoleAccess.Owner, AdminRoleAccess.Developer)]
    public async Task<IActionResult> Delete(int id)
    {
        await EnsureConnectionOpenAsync();

        var before = await _db.MenuItems.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id);
        await using var command = _db.Database.GetDbConnection().CreateCommand();
        command.CommandText = """
            DELETE FROM "MenuItems"
            WHERE "Id" = @id;
            """;
        AddParameter(command, "@id", id);

        var affectedRows = await command.ExecuteNonQueryAsync();
        if (affectedRows == 0)
            return NotFound();

        await _audit.RecordAsync(HttpContext, "delete", "MenuItem", id.ToString(), ToAuditSnapshot(before));

        return Ok();
    }
}
