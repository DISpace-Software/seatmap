using SeatMap.Api.Services.Customers;
using SeatMap.Api.Services.Reservations;
using Microsoft.EntityFrameworkCore.Storage;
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
[AdminAuthorize(AdminRoleAccess.Administrator, AdminRoleAccess.Owner, AdminRoleAccess.Developer)]
public class BlacklistController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly ILogger<BlacklistController> _logger;
    private readonly AuditService _audit;

    public BlacklistController(AppDbContext db, ILogger<BlacklistController> logger, AuditService audit)
    {
        _db = db;
        _logger = logger;
        _audit = audit;
    }

    private static void AddParameter(IDbCommand command, string name, object? value)
    {
        var parameter = command.CreateParameter();
        parameter.ParameterName = name;
        parameter.Value = value ?? DBNull.Value;
        command.Parameters.Add(parameter);
    }

    private async Task EnsureConnectionOpenAsync()
    {
        var connection = _db.Database.GetDbConnection();

        if (connection.State != ConnectionState.Open)
        {
            await connection.OpenAsync();
        }
    }

    [HttpGet]
    public async Task<IActionResult> Get()
    {
        try
        {
            await EnsureConnectionOpenAsync();

            await using var command = _db.Database.GetDbConnection().CreateCommand();
            command.CommandText = """
                SELECT
                    "Id",
                    "GuestName",
                    "Phone",
                    "Email",
                    "Reason",
                    "Notes",
                    "CreatedAtUtc"::text
                FROM "BlacklistEntries"
                ORDER BY "CreatedAtUtc" DESC, "Id" DESC;
                """;

            var list = new List<object>();
            await using var reader = await command.ExecuteReaderAsync();

            while (await reader.ReadAsync())
            {
                list.Add(new
                {
                    Id = reader.GetInt32(0),
                    GuestName = reader.IsDBNull(1) ? null : reader.GetString(1),
                    Phone = reader.IsDBNull(2) ? null : reader.GetString(2),
                    Email = reader.IsDBNull(3) ? null : reader.GetString(3),
                    Reason = reader.IsDBNull(4) ? string.Empty : reader.GetString(4),
                    Notes = reader.IsDBNull(5) ? null : reader.GetString(5),
                    CreatedAtUtc = reader.IsDBNull(6) ? null : reader.GetString(6)
                });
            }

            return Ok(list);
        }
        catch (Exception error)
        {
            _logger.LogError(error, "Failed to load blacklist entries.");
            return StatusCode(500, new { message = "Failed to load blacklist entries." });
        }
    }

    [HttpPost]
    public async Task<IActionResult> Add([FromBody] BlacklistEntry entry)
    {
        try
        {
            await using var tx = await RestaurantWriteTransaction.BeginAsync(_db);
            await EnsureConnectionOpenAsync();

            entry.GuestName = entry.GuestName?.Trim();
            entry.Phone = entry.Phone?.Trim();
            entry.Email = entry.Email?.Trim();
            entry.Reason = string.IsNullOrWhiteSpace(entry.Reason) ? "Manual review" : entry.Reason.Trim();
            entry.Notes = entry.Notes?.Trim();

            await using var command = _db.Database.GetDbConnection().CreateCommand();
            command.Transaction = _db.Database.CurrentTransaction?.GetDbTransaction();
            command.CommandText = """
                INSERT INTO "BlacklistEntries"
                ("GuestName", "Phone", "Email", "Reason", "Notes", "CreatedAtUtc")
                VALUES
                (@guestName, @phone, @email, @reason, @notes, now())
                RETURNING "Id";
                """;
            AddParameter(command, "@guestName", entry.GuestName);
            AddParameter(command, "@phone", entry.Phone);
            AddParameter(command, "@email", entry.Email);
            AddParameter(command, "@reason", entry.Reason);
            AddParameter(command, "@notes", entry.Notes);

            entry.Id = Convert.ToInt32(await command.ExecuteScalarAsync());
            await BlacklistContacts.RefreshAsync(_db);
            await _audit.RecordAsync(HttpContext, "create", "BlacklistEntry", entry.Id.ToString(), after: entry);
            await tx.CommitAsync();

            return Ok(new
            {
                entry.Id,
                entry.GuestName,
                entry.Phone,
                entry.Email,
                entry.Reason,
                entry.Notes
            });
        }
        catch (Exception error)
        {
            _logger.LogError(error, "Failed to add blacklist entry.");
            return StatusCode(500, new { message = "Failed to add blacklist entry." });
        }
    }

    [HttpDelete("{id}")]
    public async Task<IActionResult> Delete(int id)
    {
        try
        {
            await using var tx = await RestaurantWriteTransaction.BeginAsync(_db);
            await EnsureConnectionOpenAsync();
            var entry = await _db.BlacklistEntries.AsNoTracking().FirstOrDefaultAsync(item => item.Id == id);
            if (entry == null)
                return NotFound();

            await using var command = _db.Database.GetDbConnection().CreateCommand();
            command.Transaction = _db.Database.CurrentTransaction?.GetDbTransaction();
            command.CommandText = """
                DELETE FROM "BlacklistEntries"
                WHERE "Id" = @id;
                """;
            AddParameter(command, "@id", id);

            var affectedRows = await command.ExecuteNonQueryAsync();
            if (affectedRows == 0) return NotFound();

            await BlacklistContacts.RefreshAsync(_db);
            await _audit.RecordAsync(HttpContext, "delete", "BlacklistEntry", id.ToString(), before: entry);
            await tx.CommitAsync();

            return Ok();
        }
        catch (Exception error)
        {
            _logger.LogError(error, "Failed to delete blacklist entry.");
            return StatusCode(500, new { message = "Failed to delete blacklist entry." });
        }
    }
}
