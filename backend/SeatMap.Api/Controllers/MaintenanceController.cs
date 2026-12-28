using SeatMap.Api.Services.Reservations;
using SeatMap.Api.Services.FloorPlans;
using SeatMap.Api.Data;
using SeatMap.Api.Filters;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace SeatMap.Api.Controllers;

[ApiController]
[Route("api/maintenance")]
[AdminAuthorize]
public class MaintenanceController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly AuditService _audit;
    private readonly BackupExportService _backups;
    private readonly ReservationConflictService _conflicts;
    private readonly FloorPlanService _plans;

    public MaintenanceController(AppDbContext db, AuditService audit, BackupExportService backups, ReservationConflictService conflicts, FloorPlanService plans)
    {
        _db = db;
        _audit = audit;
        _backups = backups;
        _conflicts = conflicts;
        _plans = plans;
    }

    [HttpPost("clear-reservations-and-orders")]
    public async Task<IActionResult> ClearReservationsAndOrders([FromBody] ClearReservationsAndOrdersRequest? request)
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanClearOperationalData(admin?.Role))
            return Forbid();

        if (request?.ConfirmationCode != "2215")
            return BadRequest(new { message = "Invalid confirmation code." });

        var reason = string.IsNullOrWhiteSpace(request.Reason) ? "Legacy clear reservations and orders" : request.Reason.Trim();
        var reservations = await SoftDeleteReservationsAsync(_db.Reservations, admin, reason);
        var orders = await SoftDeleteOrdersAsync(_db.DiningOrders.Include(x => x.Items), admin, reason);

        var result = new { Reservations = reservations, Orders = orders };
        await _audit.RecordAsync(HttpContext, "soft-clear", "OperationalData", "reservations-and-orders", after: result);

        return Ok(new { Message = "Reservations and dining orders were soft deleted.", Deleted = result });
    }

    [HttpPost("reservations/delete")]
    public async Task<IActionResult> DeleteReservations([FromBody] MaintenanceDeleteRequest request)
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanDeleteReservations(admin?.Role))
            return Forbid();

        if (!request.HasValidScope())
            return BadRequest(new { code = "INVALID_DELETE_SCOPE", message = "Select a record, a valid date range or explicitly request all records." });

        var query = _db.Reservations.AsQueryable();
        query = ApplyReservationPeriod(query, request);
        var count = await SoftDeleteReservationsAsync(query, admin, RequireReason(request));
        await _audit.RecordAsync(HttpContext, "soft-delete-bulk", "Reservation", request.EntityId?.ToString() ?? "bulk", after: new { Count = count, request.FromDate, request.ToDate, request.Reason });
        return Ok(new { Count = count });
    }

    [HttpPost("reservations/{id:int}/delete")]
    public async Task<IActionResult> DeleteReservation(int id, [FromBody] MaintenanceDeleteRequest request)
    {
        request.EntityId = id;
        return await DeleteReservations(request);
    }

    [HttpPost("reservations/{id:int}/restore")]
    public async Task<IActionResult> RestoreReservation(int id)
    {
        await using var transaction = await RestaurantWriteTransaction.BeginAsync(_db);
        var admin = AdminAuthService.Current(HttpContext);
        if (admin == null || !AdminRoleAccess.CanRestoreReservations(admin.Role))
            return Forbid();

        var reservation = await _db.Reservations.IgnoreQueryFilters().Include(x => x.Tables).FirstOrDefaultAsync(x => x.Id == id);
        if (reservation == null) return NotFound();

        if (!reservation.IsDeleted && reservation.Status != "Cancelled")
            return BadRequest(new { message = "Only reservations in the trash can be restored." });

        var nextStatus = reservation.Status == "Cancelled" ? "Approved" : reservation.Status;
        if (nextStatus is "Approved" or "Pending")
        {
            var selection = await _plans.SelectAsync(reservation.Tables.Select(t => t.TableCode), reservation.Area, reservation.GuestCount,
                block: reservation.GuestCount == 0, allowCapacityOverride: true, allowStaffCombinations: true);
            if (selection.Error != null) return BadRequest(new { message = selection.Error });
            var tables = reservation.Tables.Select(x => x.TableCode).ToList();
            var conflict = reservation.GuestCount == 0
                ? await _conflicts.FindTableConflictAsync(reservation.ReservedDate, reservation.ReservedTime,
                    tables, reservation.Id, includeHallBlocks: false)
                : await _conflicts.FindStaffConflictAsync(_plans.TenantId, admin, reservation.ReservedDate,
                    reservation.ReservedTime, tables, reservation.Id, seating: reservation.IsArrived);
            if (conflict != null) return Conflict(ReservationConflictService.ToConflictResponse(conflict));
        }
        var before = new { reservation.Id, reservation.IsDeleted, reservation.DeleteReason, reservation.Status };
        reservation.Status = nextStatus;
        if (before.Status == "Cancelled") reservation.IsNoShow = false;
        reservation.IsDeleted = false;
        reservation.DeletedAtUtc = null;
        reservation.DeletedByAdminUserId = null;
        reservation.DeletedByAdminName = null;
        reservation.DeleteReason = null;
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        await _audit.RecordAsync(HttpContext, "restore", "Reservation", id.ToString(), before, after: new { reservation.Id, reservation.IsDeleted });
        return Ok(new { reservation.Id, reservation.IsDeleted });
    }

    [HttpDelete("reservations/{id:int}/permanent")]
    public async Task<IActionResult> PermanentlyDeleteReservation(int id)
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanDeleteReservations(admin?.Role)) return Forbid();

        await using var transaction = await _db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
        var reservation = await _db.Reservations.IgnoreQueryFilters()
            .Include(x => x.Tables).FirstOrDefaultAsync(x => x.Id == id);
        if (reservation == null) return NotFound();
        if (!reservation.IsDeleted && reservation.Status != "Cancelled")
            return BadRequest(new { message = "Only reservations in the trash can be permanently deleted." });
        var linkedOrders = await _db.DiningOrders.IgnoreQueryFilters()
            .Where(x => x.ReservationId == id).ToListAsync();
        var now = DateTime.UtcNow;
        foreach (var order in linkedOrders)
        {
            order.ReservationId = null;
            order.Reservation = null;
            if (order.IsDeleted) continue;
            order.IsDeleted = true;
            order.DeletedAtUtc = now;
            order.DeletedByAdminUserId = admin?.Id;
            order.DeletedByAdminName = admin?.Name;
            order.DeleteReason = $"Reservation #{id} permanently deleted; order preserved in archive";
        }
        await _audit.RecordAsync(HttpContext, "permanent-delete", "Reservation", id.ToString(),
            before: new { reservation.Id, reservation.Status, reservation.IsDeleted, ArchivedOrderIds = linkedOrders.Select(x => x.Id).ToList() });
        _db.ReservationTables.RemoveRange(reservation.Tables);
        _db.Reservations.Remove(reservation);
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        return NoContent();
    }

    [HttpPost("reservations/deleted/restore")]
    public async Task<IActionResult> RestoreAllDeletedReservations()
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanRestoreReservations(admin?.Role)) return Forbid();
        var ids = await _db.Reservations.IgnoreQueryFilters()
            .Where(x => x.IsDeleted || x.Status == "Cancelled").OrderBy(x => x.Id)
            .Select(x => x.Id).ToListAsync();
        return await ProcessReservationTrashAsync(ids, RestoreReservation);
    }

    [HttpDelete("reservations/deleted/permanent")]
    public async Task<IActionResult> PermanentlyDeleteAllDeletedReservations()
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanDeleteReservations(admin?.Role)) return Forbid();
        var ids = await _db.Reservations.IgnoreQueryFilters()
            .Where(x => x.IsDeleted || x.Status == "Cancelled").OrderBy(x => x.Id)
            .Select(x => x.Id).ToListAsync();
        return await ProcessReservationTrashAsync(ids, PermanentlyDeleteReservation);
    }

    private static async Task<IActionResult> ProcessReservationTrashAsync(List<int> ids, Func<int, Task<IActionResult>> action)
    {
        var succeeded = 0;
        var errors = new List<object>();
        foreach (var id in ids)
        {
            // Each record uses the existing authorization, transaction, conflict
            // checks, order archival and audit behavior. Conflicts stay in trash.
            var result = await action(id);
            if (result is OkObjectResult or NoContentResult) succeeded++;
            else if (errors.Count < 10)
                errors.Add(new { id, detail = (result as ObjectResult)?.Value ?? "Reservation could not be processed." });
        }
        return new OkObjectResult(new { succeeded, failed = ids.Count - succeeded, errors });
    }

    [HttpGet("reservations/deleted")]
    public async Task<IActionResult> GetDeletedReservations()
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanViewDeletedOperationalData(admin?.Role))
            return Forbid();

        var reservations = await _db.Reservations
            .IgnoreQueryFilters()
            .Where(x => x.IsDeleted || x.Status == "Cancelled")
            .Include(x => x.Tables)
            .OrderByDescending(x => x.DeletedAtUtc)
            .Take(200)
            .Select(x => new
            {
                x.Id,
                x.GuestName,
                x.Phone,
                x.Email,
                x.ReservedDate,
                x.ReservedTime,
                x.Status,
                x.GuestCount,
                x.DeletedAtUtc,
                x.DeletedByAdminName,
                x.DeleteReason,
                TableIds = x.Tables.Select(t => t.TableCode).ToList()
            })
            .ToListAsync();

        return Ok(reservations);
    }

    [HttpGet("reservations/archive")]
    public async Task<IActionResult> GetReservationArchive([FromQuery] string kind = "upcoming", [FromQuery] DateOnly? fromDate = null, [FromQuery] DateOnly? toDate = null)
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanViewDeletedOperationalData(admin?.Role))
            return Forbid();

        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var normalizedKind = NormalizeArchiveKind(kind);
        var query = normalizedKind == "deleted"
            ? _db.Reservations.IgnoreQueryFilters().Where(x => x.IsDeleted || x.Status == "Cancelled")
            : _db.Reservations.AsQueryable();

        if (fromDate.HasValue) query = query.Where(x => x.ReservedDate >= fromDate.Value);
        if (toDate.HasValue) query = query.Where(x => x.ReservedDate <= toDate.Value);
        if (normalizedKind != "walkins" && normalizedKind != "deleted")
            query = query.Where(x => !x.IsWalkIn);

        query = normalizedKind switch
        {
            "upcoming" => query.Where(x => !x.IsDeleted && x.ReservedDate >= today && x.Status != "Cancelled" && x.Status != "Released" && !x.IsNoShow),
            "completed" => query.Where(x => !x.IsDeleted && (x.ReservedDate < today || x.Status == "Released" || x.IsArrived || x.IsNoShow || x.Status == "Cancelled")),
            "walkins" => query.Where(x => !x.IsDeleted && x.IsWalkIn),
            "deleted" => query,
            _ => query
        };

        var reservations = await query
            .Include(x => x.Tables)
            .OrderByDescending(x => normalizedKind == "deleted" ? x.DeletedAtUtc : x.ReservedDate.ToDateTime(TimeOnly.MinValue))
            .ThenBy(x => x.ReservedTime)
            .Take(300)
            .Select(x => new
            {
                x.Id,
                x.GuestName,
                x.Phone,
                x.Email,
                x.ReservedDate,
                x.ReservedTime,
                x.GuestCount,
                x.Status,
                x.IsArrived,
                x.IsNoShow,
                x.IsWalkIn,
                x.DeletedAtUtc,
                x.DeletedByAdminName,
                x.DeleteReason,
                TableIds = x.Tables.Select(t => t.TableCode).ToList()
            })
            .ToListAsync();

        return Ok(reservations);
    }

    [HttpPost("orders/delete")]
    public async Task<IActionResult> DeleteOrders([FromBody] MaintenanceDeleteRequest request)
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanDeleteOrders(admin?.Role))
            return Forbid();

        if (!request.HasValidScope())
            return BadRequest(new { code = "INVALID_DELETE_SCOPE", message = "Select a record, a valid date range or explicitly request all records." });

        var query = _db.DiningOrders.Include(x => x.Items).AsQueryable();
        query = ApplyOrderPeriodAndRole(query, request, admin);
        var count = await SoftDeleteOrdersAsync(query, admin, RequireReason(request));
        await _audit.RecordAsync(HttpContext, "soft-delete-bulk", "DiningOrder", request.EntityId?.ToString() ?? "bulk", after: new { Count = count, request.FromDate, request.ToDate, request.Reason });
        return Ok(new { Count = count });
    }

    [HttpPost("orders/{id:int}/delete")]
    public async Task<IActionResult> DeleteOrder(int id, [FromBody] MaintenanceDeleteRequest request)
    {
        request.EntityId = id;
        return await DeleteOrders(request);
    }

    [HttpPost("orders/{id:int}/restore")]
    public async Task<IActionResult> RestoreOrder(int id)
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanRestoreOrders(admin?.Role))
            return Forbid();

        var order = await _db.DiningOrders
            .IgnoreQueryFilters()
            .Include(x => x.Items)
            .FirstOrDefaultAsync(x => x.Id == id);
        if (order == null) return NotFound();

        var before = new { order.Id, order.IsDeleted, order.DeleteReason };
        ClearDelete(order, restoreItems: true);
        await _db.SaveChangesAsync();
        await _audit.RecordAsync(HttpContext, "restore", "DiningOrder", id.ToString(), before, after: new { order.Id, order.IsDeleted });
        return Ok(new { order.Id, order.IsDeleted });
    }

    [HttpGet("orders/deleted")]
    public async Task<IActionResult> GetDeletedOrders()
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanViewDeletedOperationalData(admin?.Role))
            return Forbid();

        var orders = await _db.DiningOrders
            .IgnoreQueryFilters()
            .Where(x => x.IsDeleted)
            .Include(x => x.Items)
            .OrderByDescending(x => x.DeletedAtUtc)
            .Take(200)
            .Select(x => new
            {
                x.Id,
                x.GuestName,
                x.TableLabel,
                x.Status,
                x.TotalPrice,
                x.DeletedAtUtc,
                x.DeletedByAdminName,
                x.DeleteReason,
                Items = x.Items.Count
            })
            .ToListAsync();

        return Ok(orders);
    }

    [HttpGet("orders/archive")]
    public async Task<IActionResult> GetOrderArchive([FromQuery] string kind = "active", [FromQuery] DateOnly? fromDate = null, [FromQuery] DateOnly? toDate = null)
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanViewDeletedOperationalData(admin?.Role))
            return Forbid();

        var normalizedKind = NormalizeArchiveKind(kind);
        var query = normalizedKind == "deleted"
            ? _db.DiningOrders.IgnoreQueryFilters().Where(x => x.IsDeleted)
            : _db.DiningOrders.AsQueryable();

        if (fromDate.HasValue)
        {
            var from = fromDate.Value.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            query = query.Where(x => x.CreatedAtUtc >= from);
        }

        if (toDate.HasValue)
        {
            var to = toDate.Value.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            query = query.Where(x => x.CreatedAtUtc < to);
        }

        query = normalizedKind switch
        {
            "active" or "upcoming" => query.Where(x => !x.IsDeleted && x.Status != "Done" && x.Status != "Paid" && x.Status != "Completed" && x.Status != "Cancelled"),
            "completed" => query.Where(x => !x.IsDeleted && (x.Status == "Done" || x.Status == "Paid" || x.Status == "Completed" || x.Status == "Cancelled")),
            "deleted" => query,
            _ => query
        };

        var orders = await query
            .Include(x => x.Items)
            .OrderByDescending(x => normalizedKind == "deleted" ? x.DeletedAtUtc : x.CreatedAtUtc)
            .Take(300)
            .Select(x => new
            {
                x.Id,
                x.GuestName,
                x.TableLabel,
                x.Status,
                x.TotalPrice,
                x.CreatedAtUtc,
                x.DeletedAtUtc,
                x.DeletedByAdminName,
                x.DeleteReason,
                Items = x.Items.Count
            })
            .ToListAsync();

        return Ok(orders);
    }

    [HttpGet("backups")]
    public async Task<IActionResult> ListBackups()
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanManageBackups(admin?.Role))
            return Forbid();

        return Ok(await _backups.ListBackupsAsync());
    }

    [HttpGet("backups/settings")]
    public async Task<IActionResult> GetBackupSettings()
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanManageBackups(admin?.Role))
            return Forbid();

        return Ok(await _backups.GetScheduleSettingsAsync());
    }

    [HttpPut("backups/settings")]
    public async Task<IActionResult> SaveBackupSettings([FromBody] BackupScheduleSettings settings)
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanManageBackups(admin?.Role))
            return Forbid();

        var saved = await _backups.SaveScheduleSettingsAsync(settings);
        await _audit.RecordAsync(HttpContext, "save-settings", "DataBackup", "schedule", after: saved);
        return Ok(saved);
    }

    [HttpPost("backups")]
    public async Task<IActionResult> CreateBackup()
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanManageBackups(admin?.Role))
            return Forbid();

        var backup = await _backups.CreateBackupFileAsync("manual");
        await _audit.RecordAsync(HttpContext, "create", "DataBackup", backup.FileName, after: backup);
        return Ok(backup);
    }

    [HttpGet("backups/{fileName}")]
    public IActionResult DownloadBackup(string fileName)
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanManageBackups(admin?.Role))
            return Forbid();

        var path = _backups.GetBackupPath(fileName);
        if (path == null) return NotFound();

        return PhysicalFile(path, "application/json", Path.GetFileName(path));
    }

    private IQueryable<Reservation> ApplyReservationPeriod(IQueryable<Reservation> query, MaintenanceDeleteRequest request)
    {
        if (request.EntityId.HasValue) query = query.Where(x => x.Id == request.EntityId.Value);
        if (request.FromDate.HasValue) query = query.Where(x => x.ReservedDate >= request.FromDate.Value);
        if (request.ToDate.HasValue) query = query.Where(x => x.ReservedDate <= request.ToDate.Value);
        return query;
    }

    private static IQueryable<DiningOrder> ApplyOrderPeriodAndRole(IQueryable<DiningOrder> query, MaintenanceDeleteRequest request, AdminPrincipal? admin)
    {
        var role = AdminRoleAccess.Normalize(admin?.Role);
        if (request.EntityId.HasValue) query = query.Where(x => x.Id == request.EntityId.Value);
        if (request.FromDate.HasValue)
        {
            var from = request.FromDate.Value.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            query = query.Where(x => x.CreatedAtUtc >= from);
        }
        if (request.ToDate.HasValue)
        {
            var to = request.ToDate.Value.AddDays(1).ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            query = query.Where(x => x.CreatedAtUtc < to);
        }

        return role switch
        {
            AdminRoleAccess.Waiter when admin != null => query.Where(x => x.AssignedWaiterId == admin.Id),
            AdminRoleAccess.Kitchen => query.Where(x => x.Items.Any(item => item.Kind == "Dish")),
            AdminRoleAccess.Bar => query.Where(x => x.Items.Any(item => item.Kind == "Drink")),
            _ => query
        };
    }

    private static string RequireReason(MaintenanceDeleteRequest request)
    {
        return string.IsNullOrWhiteSpace(request.Reason) ? "Maintenance cleanup" : request.Reason.Trim();
    }

    private static string NormalizeArchiveKind(string? kind)
    {
        var value = (kind ?? string.Empty).Trim().ToLowerInvariant();
        return value switch
        {
            "active" => "active",
            "completed" or "past" or "held" => "completed",
            "walkins" or "walk-ins" or "walkin" => "walkins",
            "deleted" or "removed" => "deleted",
            _ => "upcoming"
        };
    }

    private async Task<int> SoftDeleteReservationsAsync(IQueryable<Reservation> query, AdminPrincipal? admin, string reason)
    {
        var now = DateTime.UtcNow;
        var reservations = await query.Where(x => !x.IsDeleted).ToListAsync();
        foreach (var reservation in reservations)
            MarkDeleted(reservation, admin, reason, now);

        if (reservations.Count > 0)
            await _db.SaveChangesAsync();

        return reservations.Count;
    }

    private async Task<int> SoftDeleteOrdersAsync(IQueryable<DiningOrder> query, AdminPrincipal? admin, string reason)
    {
        var now = DateTime.UtcNow;
        var role = AdminRoleAccess.Normalize(admin?.Role);
        var limitedItemKind = role switch
        {
            AdminRoleAccess.Kitchen => "Dish",
            AdminRoleAccess.Bar => "Drink",
            _ => null
        };

        var orders = await query.Where(x => !x.IsDeleted || x.Items.Any(item => !item.IsDeleted)).ToListAsync();
        var touched = 0;
        foreach (var order in orders)
        {
            var items = order.Items
                .Where(item => !item.IsDeleted)
                .Where(item => limitedItemKind == null || item.Kind == limitedItemKind)
                .ToList();

            if (limitedItemKind != null)
            {
                if (items.Count == 0) continue;

                foreach (var item in items)
                    MarkDeleted(item, admin, reason, now);

                if (order.Items.All(item => item.IsDeleted || items.Contains(item)))
                    MarkDeleted(order, admin, reason, now);

                touched++;
                continue;
            }

            MarkDeleted(order, admin, reason, now);

            foreach (var item in items)
                MarkDeleted(item, admin, reason, now);

            touched++;
        }

        if (touched > 0)
            await _db.SaveChangesAsync();

        return touched;
    }

    private static void MarkDeleted(Reservation reservation, AdminPrincipal? admin, string reason, DateTime now)
    {
        reservation.IsDeleted = true;
        reservation.DeletedAtUtc = now;
        reservation.DeletedByAdminUserId = admin?.Id;
        reservation.DeletedByAdminName = admin?.Name;
        if (reservation.DeleteReason != SeatMap.Api.Services.Reservations.GuestReservationService.UnverifiedCancellationReason)
            reservation.DeleteReason = reason;
    }

    private static void MarkDeleted(DiningOrder order, AdminPrincipal? admin, string reason, DateTime now)
    {
        order.IsDeleted = true;
        order.DeletedAtUtc = now;
        order.DeletedByAdminUserId = admin?.Id;
        order.DeletedByAdminName = admin?.Name;
        order.DeleteReason = reason;
    }

    private static void MarkDeleted(DiningOrderItem item, AdminPrincipal? admin, string reason, DateTime now)
    {
        item.IsDeleted = true;
        item.DeletedAtUtc = now;
        item.DeletedByAdminUserId = admin?.Id;
        item.DeletedByAdminName = admin?.Name;
        item.DeleteReason = reason;
    }

    private static void ClearDelete(DiningOrder order, bool restoreItems)
    {
        order.IsDeleted = false;
        order.DeletedAtUtc = null;
        order.DeletedByAdminUserId = null;
        order.DeletedByAdminName = null;
        order.DeleteReason = null;

        if (!restoreItems) return;

        foreach (var item in order.Items)
        {
            item.IsDeleted = false;
            item.DeletedAtUtc = null;
            item.DeletedByAdminUserId = null;
            item.DeletedByAdminName = null;
            item.DeleteReason = null;
        }
    }
}

public sealed record ClearReservationsAndOrdersRequest(string? ConfirmationCode, string? Reason);

public sealed class MaintenanceDeleteRequest
{
    public bool AllRecords { get; set; }
    public bool HasValidScope()
    {
        if (EntityId.HasValue) return EntityId > 0 && !AllRecords && !FromDate.HasValue && !ToDate.HasValue;
        if (AllRecords) return !FromDate.HasValue && !ToDate.HasValue;
        return FromDate.HasValue && ToDate.HasValue && FromDate <= ToDate && ToDate < DateOnly.MaxValue;
    }

    public int? EntityId { get; set; }
    public DateOnly? FromDate { get; set; }
    public DateOnly? ToDate { get; set; }
    public string? Reason { get; set; }
}
