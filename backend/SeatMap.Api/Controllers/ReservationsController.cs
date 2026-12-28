using System.Text.Json.Serialization;
using SeatMap.Api.Services.Customers;
using SeatMap.Api.Services.FloorPlans;
using Microsoft.AspNetCore.Mvc.Filters;
using SeatMap.Api.Data;
using SeatMap.Api.Dtos;
using SeatMap.Api.Models;
using SeatMap.Api.Filters;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Services;
using System.Net;
using System.Security.Cryptography;
using SeatMap.Api.Services.Tenancy;
using SeatMap.Api.Services.Reservations;

namespace SeatMap.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class ReservationsController : ControllerBase, IAsyncActionFilter
{
    private int PublicMaxReservationDaysAhead => _brand.PublicMaxReservationDaysAhead;
    private const string ReservationStatusAwaitingEmailConfirmation = "AwaitingEmailConfirmation";
    private const string ReservationStatusPending = "Pending";
    private const string ReservationStatusApproved = "Approved";
    private const string ReservationStatusCancelled = "Cancelled";
    private const string ReservationStatusReleased = "Released";
    private readonly AppDbContext _db;
    private readonly EmailService _emailService;
    private readonly IConfiguration _configuration;
    private readonly ReservationConflictService _reservationConflictService;
    private readonly AdminAuthService _adminAuth;
    private readonly AuditService _audit;
    private readonly ProductTierService _tiers;
    private readonly SeasonalZoneService _seasonalZones;
    private readonly VisitFeedbackEmailService _visitFeedback;
    private readonly ICurrentTenant _currentTenant;
    private readonly TenantBrandingService _branding;
    private readonly ReservationBookingService _booking;
    private readonly TimeProvider _clock;
    private TenantBrandingSettings _brand = new();
    private string HtmlRestaurantName => WebUtility.HtmlEncode(_brand.Name);

    async Task IAsyncActionFilter.OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        _brand = await _branding.GetAsync();
        await next();
    }


    public ReservationsController(
        AppDbContext db,
        EmailService emailService,
        IConfiguration configuration,
        ReservationConflictService reservationConflictService,
        AdminAuthService adminAuth,
        AuditService audit,
        ProductTierService tiers,
        ICurrentTenant currentTenant,
        TenantBrandingService branding,
        ReservationBookingService booking,
        VisitFeedbackEmailService? visitFeedback = null,
        TimeProvider? clock = null)
    {
        _db = db;
        _seasonalZones = new SeasonalZoneService(db, new FloorPlanService(db, currentTenant));
        _emailService = emailService;
        _configuration = configuration;
        _reservationConflictService = reservationConflictService;
        _adminAuth = adminAuth;
        _audit = audit;
        _tiers = tiers;
        _booking = booking;
        _clock = clock ?? TimeProvider.System;
        _currentTenant = currentTenant;
        _branding = branding;
        _visitFeedback = visitFeedback ?? new VisitFeedbackEmailService(db, emailService, branding);
    }

    private DateTime GetRestaurantNow() => ReservationTimeRules.GetRestaurantNow(_brand, _clock);

    private bool IsPastReservationTime(DateOnly reservedDate, string reservedTime) =>
        ReservationTimeRules.IsPast(reservedDate, reservedTime, GetRestaurantNow());

    private bool IsReservationTimeAllowed(string reservedTime, bool createdByAdmin) =>
        ReservationTimeRules.IsAllowed(reservedTime, createdByAdmin, _brand);

    private static string CreateOrderAccessToken()
    {
        return Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant();
    }

    private string GetFrontendUrl() => RestaurantPublicLinks.GetFrontendUrl(_currentTenant, _configuration);

    // Blocks share the reservations table and may also be addressed through
    // ordinary visit actions. Keep the block permission on those routes too.
    private bool DenyHallBlockChange(Reservation reservation) =>
        reservation is { CreatedByAdmin: true, GuestName: "Admin block", Phone: "admin", GuestCount: 0 } &&
        AdminAuthService.Current(HttpContext)?.Role is not
            (AdminRoleAccess.Administrator or AdminRoleAccess.Owner or AdminRoleAccess.Developer);

    private sealed record ReservationListItem(
        int Id, string GuestName, string Phone, string? Email, int GuestCount, string Area,
        DateOnly ReservedDate, string ReservedTime, DateOnly? BirthDate, bool MarketingConsent,
        bool PrivacyConsent, string? Notes, bool CreatedByAdmin, int? CreatedByAdminUserId,
        string? CreatedByAdminName, bool IsWalkIn, string? InternalNote, bool IsArrived,
        bool IsNoShow, bool IsBlacklisted, string Status, DateTime CreatedAtUtc,
        string BookingOrigin, List<string> TableIds,
        [property: JsonIgnore] int? CustomerProfileId, [property: JsonIgnore] bool HasCompletedVisit)
    {
        [JsonIgnore] public CustomerSignal? Signal { get; set; }
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public bool? IsVip => Signal?.IsVip;
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public bool? IsRegularCustomer => Signal?.IsRegularCustomer;
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public bool? FrequentNoShow => Signal?.FrequentNoShow;
        [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public int? RecentNoShows => Signal?.RecentNoShows;

        public Reservation Attendance() => new()
        {
            GuestName = GuestName, Phone = Phone, Email = Email, GuestCount = GuestCount, Status = Status,
            IsWalkIn = IsWalkIn, CreatedByAdmin = CreatedByAdmin, IsArrived = IsArrived, IsNoShow = IsNoShow,
            ReservedDate = ReservedDate, HasCompletedVisit = HasCompletedVisit, CustomerProfileId = CustomerProfileId
        };
    }

    [HttpGet]
    [AdminAuthorize]
    public async Task<IActionResult> GetAll()
    {
        var admin = AdminAuthService.Current(HttpContext);
        var role = AdminRoleAccess.Normalize(admin?.Role);

        var poll = await AdminListRevision.ReadAsync(_db, HttpContext, admin, orders: false);
        if (poll?.Unchanged == true) return Ok(poll);

        var query = _db.Reservations
            .Where(x =>
                x.Status != ReservationStatusAwaitingEmailConfirmation &&
                x.DeleteReason != GuestReservationService.UnverifiedCancellationReason &&
                !(x.Status == ReservationStatusPending && x.EmailConfirmedAtUtc == null));

        if (role == AdminRoleAccess.Waiter && admin != null)
        {
            query = query.Where(reservation =>
                !_db.DiningOrders.Any(order =>
                    order.ReservationId == reservation.Id &&
                    order.Status != "Cancelled" &&
                    order.AssignedWaiterId.HasValue &&
                    order.AssignedWaiterId.Value != admin.Id));
        }

        // A waitlist acceptance creates a public booking, but the system selected
        // its tables. Keep this as a single SQL subquery on full snapshots only.
        var waitlistReservationIds = _db.WaitlistEntries
            .Where(entry => entry.ReservationId.HasValue)
            .Select(entry => entry.ReservationId!.Value);
        var reservations = await query
            .OrderBy(x => x.ReservedDate)
            .ThenBy(x => x.ReservedTime)
            .ThenBy(x => x.CreatedAtUtc)
            .ThenBy(x => x.Id)
            .Select(x => new ReservationListItem(
                x.Id, x.GuestName, x.Phone, x.Email, x.GuestCount, x.Area, x.ReservedDate, x.ReservedTime,
                x.BirthDate, x.MarketingConsent, x.PrivacyConsent, x.Notes, x.CreatedByAdmin, x.CreatedByAdminUserId,
                x.CreatedByAdminName, x.IsWalkIn, x.InternalNote, x.IsArrived, x.IsNoShow, x.IsBlacklisted,
                x.Status, x.CreatedAtUtc,
                // Both web and Flutter use this workflow. Neither the URL nor
                // the contact details identify which client submitted it.
                x.CreatedByAdmin || x.IsWalkIn || x.CreatedByAdminUserId.HasValue ||
                    !string.IsNullOrWhiteSpace(x.CreatedByAdminName)
                    ? "staff" : waitlistReservationIds.Contains(x.Id) ? "waitlist" : "guest",
                x.Tables.Select(t => t.TableCode).ToList(), x.CustomerProfileId, x.HasCompletedVisit))
            .ToListAsync(HttpContext.RequestAborted);

        if (reservations.Count > 0 && AdminRoleAccess.CanManageAdmins(admin?.Role))
        {
            var contacts = await CustomerDirectory.ContactsAsync(_db, HttpContext.RequestAborted);
            var attendance = reservations.Where(r => r.IsNoShow || r.IsArrived || r.HasCompletedVisit)
                .Select(r => r.Attendance());
            var signals = CustomerDirectory.BuildSignals(contacts, attendance, DateOnly.FromDateTime(GetRestaurantNow()));
            var unknown = new CustomerSignal(false);
            foreach (var row in reservations)
                row.Signal = signals.Resolve(row.Phone, row.Email, row.CustomerProfileId) ?? unknown;
        }

        return Ok(poll?.Snapshot(reservations) ?? reservations);
    }

    [HttpGet("blocked-slots")]
    [HttpGet("~/api/v1/restaurants/{restaurantId}/reservations/blocked-slots")]
    public async Task<IActionResult> GetBlockedSlots()
    {
        Response.Headers.CacheControl = "no-store";
        var today = DateOnly.FromDateTime(GetRestaurantNow());
        var lastPublicReservationDate = today.AddDays(PublicMaxReservationDaysAhead);
        var reservations = await _db.Reservations
            .AsNoTracking()
            .Where(x =>
                x.Status == ReservationStatusApproved &&
                x.ReservedDate >= today &&
                x.ReservedDate <= lastPublicReservationDate)
            .Select(x => new
            {
                x.ReservedDate,
                x.ReservedTime,
                IsHallBlock = x.CreatedByAdmin && x.Phone == "admin" && x.GuestName == "Admin block",
                TableIds = x.Tables.Select(t => t.TableCode).ToList()
            })
            .ToListAsync();

        var holds = await _db.PublicTableHolds
            .AsNoTracking()
            .Where(x => x.ReservedDate >= today && x.ReservedDate <= lastPublicReservationDate)
            .ToListAsync();

        var blocked = reservations.Cast<object>().Concat(holds.Select(hold => (object)new
        {
            hold.ReservedDate,
            ReservedTime = "00:00 - 23:59",
            TableIds = PublicTableHoldsController.DeserializeTableIds(hold.TableIdsJson),
            IsPublicHold = true
        }));

        // Installed mobile clients only understand a single closure. Publish every
        // closed day as unavailable on the current plan within the booking window.
        var closure = await new RestaurantClosureService(_db, _currentTenant).GetAsync();
        if (closure.Enabled && closure.Periods().Any(p => p.StartDate <= lastPublicReservationDate && p.EndDate >= today))
        {
            var plan = await _seasonalZones.Plans.GetAsync();
            var tables = plan.Tables.Where(t => t.IsActive).Select(t => t.Id).ToArray();
            var closedDays = Enumerable.Range(0, PublicMaxReservationDaysAhead + 1)
                .Select(today.AddDays).Where(day => RestaurantClosureService.Contains(closure, day));
            blocked = blocked.Concat(closedDays.Select(day => (object)new
            {
                ReservedDate = day, ReservedTime = "00:00 - 23:59", TableIds = tables,
                IsPublicHold = true, IsRestaurantClosure = true
            }));
        }

        var offerNow = DateTime.UtcNow;
        var offers = await _db.WaitlistEntries.AsNoTracking().Where(x => x.Status == "offered" && x.ExpiresAtUtc > offerNow && x.Date >= today && x.Date <= lastPublicReservationDate).ToListAsync();
        return Ok(blocked.Concat(offers.Select(x => (object)new {
            ReservedDate = x.Date, ReservedTime = x.OfferTime, TableIds = System.Text.Json.JsonSerializer.Deserialize<List<string>>(x.TableIdsJson), IsWaitlistHold = true
        })));
    }

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateReservationRequest request)
    {
        AdminPrincipal? administrator = null;
        if (request.CreatedByAdmin)
        {
            if (!await _adminAuth.IsAuthorizedAsync(Request))
                return Unauthorized(new { message = "Admin password is required." });
            administrator = AdminAuthService.Current(HttpContext);
        }
        return (await _booking.CreateAsync(request, administrator)).ToActionResult();
    }

    [HttpPost("walk-in")]
    [AdminAuthorize]
    public async Task<IActionResult> CreateWalkIn([FromBody] CreateWalkInReservationRequest request)
    {
        await using var transaction = await RestaurantWriteTransaction.BeginAsync(_db);
        var admin = AdminAuthService.Current(HttpContext);
        if (admin == null)
            return Unauthorized(new { message = "Admin session is required." });

        var tableIds = ReservationConflictService.NormalizeTableIds(request.TableIds);
        if (await _seasonalZones.IsSelectionClosedAsync(request.Area, tableIds))
            return Conflict(new { message = "Тази зона е затворена за сезона. Моля, изберете друга зона.", code = "ZONE_SEASONALLY_CLOSED" });

        if (tableIds.Count == 0)
            return BadRequest(new { message = "At least one table must be selected." });

        // Retain the legacy staff walk-in ceiling while selection still rejects
        // non-positive counts and invalid tables/zones.
        var guestCount = Math.Min(request.GuestCount, 40);
        var selection = await _seasonalZones.Plans.SelectAsync(tableIds, request.Area, guestCount, allowCapacityOverride: true, allowStaffCombinations: true);
        if (selection.Error != null) return BadRequest(new { message = selection.Error });
        tableIds = selection.TableIds;

        var canonicalIds = tableIds.Concat(tableIds.Select(id => id.ToUpperInvariant())).Distinct(StringComparer.Ordinal).ToList();
        var now = GetRestaurantNow();
        var openingTime = TimeOnly.Parse(_brand.WalkInOpeningTime);
        var latestWalkInTime = TimeOnly.Parse(_brand.WalkInLatestTime);
        var currentTime = TimeOnly.FromDateTime(now);

        if (currentTime < openingTime || currentTime > latestWalkInTime)
        {
            return BadRequest(new
            {
                message = $"Walk-in seating is available only during restaurant working hours: {_brand.WalkInOpeningTime}-{_brand.WalkInLatestTime}."
            });
        }

        var reservedDate = DateOnly.FromDateTime(now);
        var reservedTime = $"{now.Hour:00}:{now.Minute:00}";
        if (await _reservationConflictService.FindWaitlistConflictAsync(reservedDate, reservedTime, tableIds) is { } waitlistConflict)
            return Conflict(ReservationConflictService.ToConflictResponse(waitlistConflict));
        var occupiedReservation = await _db.Reservations
            .Include(x => x.Tables)
            .FirstOrDefaultAsync(x =>
                x.ReservedDate == reservedDate &&
                x.Status == ReservationStatusApproved &&
                x.IsArrived &&
                !x.IsNoShow &&
                x.Tables.Any(t => canonicalIds.Contains(t.TableCode.ToUpper())));

        if (occupiedReservation != null)
        {
            return Conflict(new
            {
                message = "One or more selected tables are currently occupied.",
                occupiedReservation.Id,
                occupiedReservation.ReservedTime,
                TableIds = occupiedReservation.Tables.Select(t => t.TableCode).ToList()
            });
        }

        var nextReservation = await _db.Reservations
            .Include(x => x.Tables)
            .Where(x =>
                x.ReservedDate == reservedDate &&
                x.Status != ReservationStatusCancelled &&
                x.Status != ReservationStatusReleased &&
                !(x.CreatedByAdmin && x.Phone == "admin" && x.GuestName == "Admin block") &&
                !x.IsNoShow &&
                !x.IsArrived &&
                x.Tables.Any(t => canonicalIds.Contains(t.TableCode.ToUpper())))
            .ToListAsync();

        var upcomingReservation = nextReservation
            .Select(x => new
            {
                Reservation = x,
                Time = TimeOnly.TryParse(x.ReservedTime, out var parsedTime) ? parsedTime : (TimeOnly?)null
            })
            .Where(x => x.Time.HasValue)
            .Select(x => new
            {
                x.Reservation,
                Minutes = (x.Reservation.ReservedDate.ToDateTime(x.Time!.Value) - now).TotalMinutes
            })
            .Where(x => x.Minutes > 0)
            .OrderBy(x => x.Minutes)
            .FirstOrDefault();

        if (upcomingReservation is { Minutes: <= 60 })
        {
            return Conflict(new
            {
                message = $"Walk-in seating closes one hour before the next reservation. The next reservation starts in {Math.Ceiling(upcomingReservation.Minutes)} minutes.",
                upcomingReservation.Reservation.Id,
                upcomingReservation.Reservation.ReservedTime,
                TableIds = upcomingReservation.Reservation.Tables.Select(t => t.TableCode).ToList()
            });
        }

        var reservation = new Reservation
        {
            GuestName = "Walk-in",
            Phone = string.Empty,
            Email = string.Empty,
            GuestCount = guestCount,
            Area = selection.Area,
            ReservedDate = reservedDate,
            ReservedTime = reservedTime,
            Status = ReservationStatusApproved,
            CreatedAtUtc = DateTime.UtcNow,
            CreatedByAdmin = true,
            CreatedByAdminUserId = admin.Id,
            CreatedByAdminName = admin.Name,
            IsWalkIn = true,
            IsArrived = true,
            PrivacyConsent = true,
            InternalNote = string.IsNullOrWhiteSpace(request.InternalNote)
                ? upcomingReservation == null
                    ? "Walk-in guest seated without customer details."
                    : $"Walk-in guest seated until the next reservation at {upcomingReservation.Reservation.ReservedTime}."
                : request.InternalNote.Trim(),
            OrderAccessToken = CreateOrderAccessToken(),
            EmailConfirmedAtUtc = DateTime.UtcNow,
            Tables = tableIds.Select(id => new ReservationTable { TableCode = id }).ToList()
        };

        _db.Reservations.Add(reservation);
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        await _audit.RecordAsync(HttpContext, "walk-in", "Reservation", reservation.Id.ToString(), after: new
        {
            reservation.Id,
            reservation.Area,
            reservation.GuestCount,
            TableIds = tableIds,
            CreatedBy = admin.Name
        });

        return Ok(new
        {
            reservation.Id,
            reservation.GuestName,
            reservation.GuestCount,
            reservation.Area,
            reservation.ReservedDate,
            reservation.ReservedTime,
            reservation.Status,
            reservation.IsWalkIn,
            reservation.IsArrived,
            AutoReleaseAt = upcomingReservation?.Reservation.ReservedTime,
            TableIds = reservation.Tables.Select(t => t.TableCode).ToList()
        });
    }

    [HttpGet("confirm")]
    public async Task<IActionResult> ConfirmByEmail([FromQuery] string token) =>
        (await _booking.ConfirmByEmailAsync(token)).ToActionResult();

    private static bool IsUnconfirmed(Reservation row) =>
        row.Status == ReservationStatusAwaitingEmailConfirmation ||
        (row.Status == ReservationStatusPending && !row.EmailConfirmedAtUtc.HasValue);

    private async Task ApproveBookingAsync(Reservation row)
    {
        if (IsUnconfirmed(row))
        {
            row.EmailConfirmationTokenHash = null;
            row.EmailConfirmationExpiresAtUtc = null;
            await CustomerIdentityWriter.LinkConfirmedAsync(_db, row, _clock.GetUtcNow().UtcDateTime, HttpContext.RequestAborted);
        }
        row.Status = ReservationStatusApproved;
    }

    [HttpPatch("{id}/approve")]
    [AdminAuthorize]
    public async Task<IActionResult> Approve(int id)
    {
        await using var transaction = await RestaurantWriteTransaction.BeginAsync(_db);
        var reservation = await _db.Reservations
            .Include(x => x.Tables)
            .FirstOrDefaultAsync(x => x.Id == id);

        if (reservation == null)
            return NotFound();
        if (DenyHallBlockChange(reservation))
            return StatusCode(StatusCodes.Status403Forbidden);

        if (reservation.IsNoShow || reservation.HasCompletedVisit ||
            reservation.Status is ReservationStatusCancelled or ReservationStatusReleased)
            return Conflict(new { message = "Reservation changed. Please refresh before approval." });

        var tableIds = reservation.Tables.Select(t => t.TableCode).ToList();
        var selection = await _seasonalZones.Plans.SelectAsync(tableIds, reservation.Area, reservation.GuestCount,
            allowCapacityOverride: AdminAuthService.Current(HttpContext) != null,
            allowStaffCombinations: AdminAuthService.Current(HttpContext) != null);
        if (selection.Error != null) return BadRequest(new { message = selection.Error });

        var conflict = await _reservationConflictService.FindStaffConflictAsync(
            _currentTenant.TenantId, AdminAuthService.Current(HttpContext),
            reservation.ReservedDate, reservation.ReservedTime, tableIds, id,
            keepExistingSlot: reservation.Status == ReservationStatusApproved, seating: reservation.IsArrived);

        if (conflict != null)
        {
            return Conflict(ReservationConflictService.ToConflictResponse(conflict));
        }

        await ApproveBookingAsync(reservation);
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        await _audit.RecordAsync(HttpContext, "approve", "Reservation", reservation.Id.ToString(), after: new { reservation.Id, reservation.Status });

        if (!string.IsNullOrWhiteSpace(reservation.Email))
{
    await _emailService.SendAsync(
        reservation.Email,
        $"Вашата резервация е потвърдена · {_brand.Name}",
        $"""
        <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937">
          <h2>Вашата резервация е потвърдена</h2>
          <p>Здравейте, {reservation.GuestName},</p>
          <p>С радост потвърждаваме Вашата резервация в <strong>{HtmlRestaurantName}</strong>.</p>
          <p><strong>Дата:</strong> {reservation.ReservedDate:dd.MM.yyyy} г.</p>
          <p><strong>Час:</strong> {reservation.ReservedTime}</p>
          <p><strong>Маси:</strong> {string.Join(", ", reservation.Tables.Select(t => t.TableCode))}</p>
          <p>Очакваме Ви!</p>
          <p style="color:#6b7280">Ако закъснеете с повече от 15 минути, резервацията може да бъде освободена.</p>
        </div>
        """
    );
}

        return Ok(new
        {
            reservation.Id,
            reservation.Status
        });
    }

    [HttpPatch("{id}/arrive")]
    [AdminAuthorize]
    public async Task<IActionResult> MarkArrived(int id)
    {
        await using var transaction = await RestaurantWriteTransaction.BeginAsync(_db);
        var reservation = await _db.Reservations
            .Include(x => x.Tables)
            .FirstOrDefaultAsync(x => x.Id == id);

        if (reservation == null)
            return NotFound();
        if (DenyHallBlockChange(reservation))
            return StatusCode(StatusCodes.Status403Forbidden);

        if (reservation.Status == "Cancelled")
            return BadRequest("Cancelled reservations cannot be marked as arrived.");
        if (reservation.IsNoShow || reservation.HasCompletedVisit || reservation.Status == ReservationStatusReleased)
            return Conflict(new { message = "Reservation changed. Please refresh before seating." });

        var selection = await _seasonalZones.Plans.SelectAsync(reservation.Tables.Select(t => t.TableCode), reservation.Area, reservation.GuestCount,
            allowCapacityOverride: AdminAuthService.Current(HttpContext) != null,
            allowStaffCombinations: AdminAuthService.Current(HttpContext) != null);
        if (selection.Error != null) return BadRequest(new { message = selection.Error });
        var conflict = await _reservationConflictService.FindStaffConflictAsync(
            _currentTenant.TenantId, AdminAuthService.Current(HttpContext),
            reservation.ReservedDate, reservation.ReservedTime, selection.TableIds, id,
            keepExistingSlot: reservation.Status == ReservationStatusApproved, seating: true);
        if (conflict != null) return Conflict(ReservationConflictService.ToConflictResponse(conflict));
        await ApproveBookingAsync(reservation);
        reservation.IsArrived = true;
        var isPro = await _tiers.IsProAsync();
        if (isPro)
        {
            reservation.OrderAccessToken ??= CreateOrderAccessToken();
        }
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        await _audit.RecordAsync(HttpContext, "arrive", "Reservation", reservation.Id.ToString(), after: new { reservation.Id, reservation.Status, reservation.IsArrived });

        if (isPro && !string.IsNullOrWhiteSpace(reservation.Email))
        {
            var orderAccessToken = reservation.OrderAccessToken ?? string.Empty;
            var menuUrl = $"{GetFrontendUrl()}/menu?reservation={reservation.Id}&token={Uri.EscapeDataString(orderAccessToken)}";

            await _emailService.SendAsync(
                reservation.Email,
                $"Можете да поръчате от дигиталното меню · {_brand.Name}",
                $"""
                <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937">
                  <h2>Добре дошли в {HtmlRestaurantName}</h2>
                  <p>Здравейте, {reservation.GuestName},</p>
                  <p>Можете да разгледате дигиталното ни меню и да изпратите поръчка директно от телефона си, без да чакате сервитьор.</p>
                  <p><strong>Маса:</strong> {string.Join(", ", reservation.Tables.Select(t => t.TableCode))}</p>
                  <p>
                    <a href="{menuUrl}" style="display:inline-block;background:#c9a56a;color:#111827;padding:12px 18px;border-radius:12px;text-decoration:none;font-weight:700">
                      Отвори дигиталното меню
                    </a>
                  </p>
                  <p style="color:#6b7280">Ако имате въпроси или специални желания, нашият екип е на разположение.</p>
                </div>
                """
            );
        }

        return Ok(new
        {
            reservation.Id,
            reservation.Status,
            reservation.IsArrived,
            reservation.IsNoShow
        });
    }

    [HttpPatch("{id}/no-show")]
    [AdminAuthorize]
    public async Task<IActionResult> MarkNoShow(int id)
    {
        await using var transaction = await RestaurantWriteTransaction.BeginAsync(_db);
        var reservation = await _db.Reservations.SingleOrDefaultAsync(x => x.Id == id);
        if (reservation == null) return NotFound();
        if (DenyHallBlockChange(reservation)) return StatusCode(StatusCodes.Status403Forbidden);

        // A stale tablet must not turn a cancellation, a seated party or
        // a future booking into a no-show. Use the restaurant's local clock.
        if (reservation.Status is not (ReservationStatusApproved or ReservationStatusPending) ||
            IsUnconfirmed(reservation) || !CustomerAttendance.IsBooking(reservation) || reservation.IsNoShow ||
            reservation.IsArrived || reservation.HasCompletedVisit ||
            !TimeOnly.TryParse(reservation.ReservedTime, out var time) ||
            reservation.ReservedDate.ToDateTime(time) > GetRestaurantNow().AddMinutes(-10))
            return Conflict(new { code = "NO_SHOW_NOT_ALLOWED", message = "Refresh the reservation. A no-show requires an active booking at least 10 minutes past its start." });

        reservation.Status = ReservationStatusCancelled;
        var cancelledBy = AdminAuthService.Current(HttpContext);
        reservation.DeletedAtUtc = _clock.GetUtcNow().UtcDateTime;
        reservation.DeletedByAdminUserId = cancelledBy?.Id;
        reservation.DeletedByAdminName = cancelledBy?.Name;
        reservation.DeleteReason = "Marked as no-show by admin";
        reservation.IsNoShow = true;
        await _audit.RecordAsync(HttpContext, "no-show", "Reservation", reservation.Id.ToString(), after: new { reservation.Id, reservation.Status, reservation.IsNoShow });
        await transaction.CommitAsync();

        return Ok(new
        {
            reservation.Id,
            reservation.Status,
            reservation.IsArrived,
            reservation.IsNoShow
        });
    }

    // Compare the operator's displayed selection inside RestaurantWriteTransaction,
    // before touching any table, contact, order or audit data. Older clients omit it.
    private ConflictObjectResult? CheckExpectedTables(Reservation reservation, List<string>? expected)
    {
        if (expected == null) return null;
        var current = reservation.Tables.Select(x => x.TableCode).ToArray();
        var expectedSet = ReservationConflictService.NormalizeTableIds(expected)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        if (expectedSet.SetEquals(current)) return null;
        return Conflict(new
        {
            code = "RESERVATION_TABLES_CHANGED",
            message = "The assigned tables have changed. Reload the reservation before moving it.",
            tableIds = current
        });
    }

    [HttpPatch("{id}/tables")]
    [AdminAuthorize]
    public async Task<IActionResult> UpdateTables(int id, [FromBody] UpdateReservationTablesRequest request)
    {
        await using var transaction = await RestaurantWriteTransaction.BeginAsync(_db);
        var reservation = await _db.Reservations
            .Include(x => x.Tables)
            .FirstOrDefaultAsync(x => x.Id == id);

        if (reservation == null)
            return NotFound();
        if (DenyHallBlockChange(reservation))
            return StatusCode(StatusCodes.Status403Forbidden);

        if (reservation.Status == "Cancelled")
            return BadRequest("Cancelled reservations cannot be moved.");

        if (CheckExpectedTables(reservation, request.ExpectedTableIds) is { } changed)
            return changed;

        var tableIds = ReservationConflictService.NormalizeTableIds(request.TableIds);

        if (tableIds.Count == 0)
            return BadRequest("At least one valid table must be selected.");

        var nextGuestCount = request.GuestCount ?? reservation.GuestCount;
        if (nextGuestCount <= 0)
            return BadRequest("Invalid guests.");

        var selection = await _seasonalZones.Plans.SelectAsync(tableIds, request.Area, nextGuestCount,
            allowCapacityOverride: AdminAuthService.Current(HttpContext) != null,
            allowStaffCombinations: AdminAuthService.Current(HttpContext) != null);
        if (selection.Error != null) return BadRequest(new { message = selection.Error });
        tableIds = selection.TableIds;

        var nextReservedDate = request.ReservedDate ?? reservation.ReservedDate;
        var nextReservedTime = string.IsNullOrWhiteSpace(request.ReservedTime)
            ? reservation.ReservedTime
            : request.ReservedTime.Trim();

        var changesReservationTime = request.ReservedDate.HasValue || !string.IsNullOrWhiteSpace(request.ReservedTime);
        if (changesReservationTime && IsPastReservationTime(nextReservedDate, nextReservedTime))
            return BadRequest("Reservation date or time has already passed.");

        if (!IsReservationTimeAllowed(nextReservedTime, createdByAdmin: true))
            return BadRequest("Admin reservations are available until 23:00.");

        var sameSlot = nextReservedDate == reservation.ReservedDate && nextReservedTime == reservation.ReservedTime &&
            tableIds.ToHashSet(StringComparer.OrdinalIgnoreCase).SetEquals(reservation.Tables.Select(t => t.TableCode));
        var conflict = await _reservationConflictService.FindStaffConflictAsync(
            _currentTenant.TenantId, AdminAuthService.Current(HttpContext),
            nextReservedDate, nextReservedTime, tableIds, id, request.ConfirmedReservationIds,
            keepExistingSlot: sameSlot && reservation.Status == ReservationStatusApproved, seating: reservation.IsArrived);

        if (conflict != null)
            return Conflict(ReservationConflictService.ToConflictResponse(conflict));

        var beforeTables = new
        {
            reservation.Area,
            reservation.GuestCount,
            reservation.ReservedDate,
            reservation.ReservedTime,
            TableIds = reservation.Tables.Select(t => t.TableCode).ToList()
        };

        _db.ReservationTables.RemoveRange(reservation.Tables);
        reservation.Tables = tableIds.Select(tableId => new ReservationTable
        {
            TableCode = tableId,
            ReservationId = reservation.Id
        }).ToList();

        reservation.Area = selection.Area;

        if (request.GuestCount.HasValue)
            reservation.GuestCount = request.GuestCount.Value;

        reservation.ReservedDate = nextReservedDate;
        reservation.ReservedTime = nextReservedTime;

        await _db.SaveChangesAsync();
        var nextTableLabel = string.Join(", ", reservation.Tables.Select(t => t.TableCode));
        await _db.DiningOrders
            .Where(order => order.ReservationId == reservation.Id)
            .ExecuteUpdateAsync(setters => setters.SetProperty(order => order.TableLabel, nextTableLabel));
        await transaction.CommitAsync();
        await _audit.RecordAsync(HttpContext, "move-tables", "Reservation", reservation.Id.ToString(), beforeTables, new
        {
            reservation.Area,
            reservation.GuestCount,
            reservation.ReservedDate,
            reservation.ReservedTime,
            TableIds = reservation.Tables.Select(t => t.TableCode).ToList()
        });

        return Ok(new
        {
            reservation.Id,
            reservation.Area,
            reservation.GuestCount,
            reservation.ReservedDate,
            reservation.ReservedTime,
            TableIds = reservation.Tables.Select(t => t.TableCode).ToList()
        });
    }

    [HttpPatch("{id}")]
    [AdminAuthorize(AdminRoleAccess.Administrator, AdminRoleAccess.Owner, AdminRoleAccess.Developer)]
    public async Task<IActionResult> UpdateReservation(int id, [FromBody] UpdateReservationRequest request)
    {
        await using var transaction = await RestaurantWriteTransaction.BeginAsync(_db);
        var reservation = await _db.Reservations
            .Include(x => x.Tables)
            .FirstOrDefaultAsync(x => x.Id == id);

        if (reservation == null)
            return NotFound();
        if (DenyHallBlockChange(reservation))
            return StatusCode(StatusCodes.Status403Forbidden);

        if (reservation.Status == ReservationStatusCancelled)
            return BadRequest("Cancelled reservations cannot be edited.");

        if (CheckExpectedTables(reservation, request.ExpectedTableIds) is { } changed)
            return changed;

        var guestName = request.GuestName.Trim();
        var phone = request.Phone.Trim();
        var email = request.Email.Trim();
        var area = request.Area.Trim();
        var requestedTime = request.ReservedTime.Trim();
        var tableIds = ReservationConflictService.NormalizeTableIds(request.TableIds)
            .Select(tableId => tableId.ToUpperInvariant())
            .ToList();

        if (guestName.Length is < 2 or > 120)
            return BadRequest("Guest name must be between 2 and 120 characters.");
        if (phone.Length > 50 || email.Length > 120 || area.Length is < 1 or > 50)
            return BadRequest("One or more reservation fields are too long.");
        if (!string.IsNullOrWhiteSpace(email) && !new System.ComponentModel.DataAnnotations.EmailAddressAttribute().IsValid(email))
            return BadRequest("Invalid email address.");
        if (request.GuestCount <= 0)
            return BadRequest("Invalid guests.");
        if (tableIds.Count == 0)
            return BadRequest("At least one valid table must be selected.");
        if (!TimeOnly.TryParse(requestedTime, out var parsedTime))
            return BadRequest("Invalid reservation time.");
        var reservedTime = parsedTime.ToString("HH:mm");
        if (!IsReservationTimeAllowed(reservedTime, createdByAdmin: true))
            return BadRequest("Admin reservations are available until 23:00.");
        var selection = await _seasonalZones.Plans.SelectAsync(tableIds, area, request.GuestCount,
            allowCapacityOverride: AdminAuthService.Current(HttpContext) != null,
            allowStaffCombinations: AdminAuthService.Current(HttpContext) != null);
        if (selection.Error != null) return BadRequest(new { message = selection.Error });
        tableIds = selection.TableIds;
        area = selection.Area;
        if ((request.Notes?.Length ?? 0) > 2000 || (request.InternalNote?.Length ?? 0) > 2000)
            return BadRequest("Reservation notes are too long.");

        var slotChanged = request.ReservedDate != reservation.ReservedDate ||
            !string.Equals(reservedTime, reservation.ReservedTime, StringComparison.Ordinal) ||
            !tableIds.OrderBy(x => x).SequenceEqual(reservation.Tables.Select(x => x.TableCode).OrderBy(x => x));
        if (slotChanged && IsPastReservationTime(request.ReservedDate, reservedTime))
            return BadRequest("Reservation date or time has already passed.");

        var conflict = await _reservationConflictService.FindStaffConflictAsync(
            _currentTenant.TenantId, AdminAuthService.Current(HttpContext),
            request.ReservedDate, reservedTime, tableIds, reservation.Id, request.ConfirmedReservationIds,
            keepExistingSlot: !slotChanged && reservation.Status == ReservationStatusApproved, seating: reservation.IsArrived);
        if (conflict != null)
            return Conflict(ReservationConflictService.ToConflictResponse(conflict));

        var before = new
        {
            reservation.GuestName, reservation.Phone, reservation.Email, reservation.GuestCount,
            reservation.Area, reservation.ReservedDate, reservation.ReservedTime,
            reservation.Notes, reservation.InternalNote,
            TableIds = reservation.Tables.Select(x => x.TableCode).ToList()
        };
        var wasUnconfirmed = IsUnconfirmed(reservation);
        var emailChanged = !string.Equals(reservation.Email?.Trim() ?? "", email, StringComparison.OrdinalIgnoreCase);

        var guestChanged = CustomerIdentity.IsGuestChange(reservation, guestName, phone, email);
        if (!guestChanged && (emailChanged || phone != reservation.Phone))
        {
            var contacts = await CustomerIdentity.LoadAsync(_db, HttpContext.RequestAborted);
            var prior = contacts.Resolve(reservation.Phone, reservation.Email, reservation.CustomerProfileId);
            var target = contacts.Resolve(phone, email);
            if (contacts.IsAmbiguous(phone, email) || (prior.HasValue && target.HasValue && target != prior))
                return Conflict(new { code = "CONTACT_IN_USE", message = "These contacts belong to a different guest." });
        }
        if (guestChanged && (reservation.IsArrived || reservation.HasCompletedVisit ||
            reservation.Status == ReservationStatusReleased || reservation.OrderAccessToken != null ||
            await _db.DiningOrders.IgnoreQueryFilters().AnyAsync(x => x.ReservationId == id) ||
            await _db.ReservationPreorders.AnyAsync(x => x.ReservationId == id) ||
            await _db.WaitlistEntries.AnyAsync(x => x.ReservationId == id)))
            return Conflict(new { code = "RESERVATION_GUEST_LOCKED", message = "A linked order, waitlist entry or visit cannot be transferred to another guest." });

        _db.ReservationTables.RemoveRange(reservation.Tables);
        reservation.Tables = tableIds.Select(tableId => new ReservationTable
        {
            ReservationId = reservation.Id,
            TableCode = tableId
        }).ToList();
        reservation.GuestName = guestName;
        reservation.Phone = phone;
        reservation.Email = string.IsNullOrWhiteSpace(email) ? null : email;
        reservation.IsBlacklisted = (await BlacklistContacts.ReadAsync(_db)).Contains(phone, email);
        reservation.GuestCount = request.GuestCount;
        reservation.Area = area;
        reservation.ReservedDate = request.ReservedDate;
        reservation.ReservedTime = reservedTime;
        reservation.Notes = string.IsNullOrWhiteSpace(request.Notes) ? null : request.Notes.Trim();
        reservation.InternalNote = string.IsNullOrWhiteSpace(request.InternalNote) ? null : request.InternalNote.Trim();
        if (emailChanged || guestChanged)
        {
            // Previous links must no longer authorize cancellation, viewing
            // preorders, confirming a booking or placing an order at the table.
            reservation.GuestManagementTokenHash = null;
            reservation.OrderAccessToken = null;
            if (guestChanged) reservation.BirthDate = null;
            reservation.EmailConfirmedAtUtc = null;
            reservation.EmailConfirmationTokenHash = null;
            reservation.EmailConfirmationExpiresAtUtc = null;
            reservation.MarketingConsent = false;
            if (wasUnconfirmed) await ApproveBookingAsync(reservation);
        }

        if (!wasUnconfirmed)
            await CustomerIdentityWriter.EditAsync(_db, reservation, before.GuestName, before.Phone, before.Email,
                _clock.GetUtcNow().UtcDateTime, HttpContext.RequestAborted);

        await _db.SaveChangesAsync();
        var tableLabel = string.Join(", ", tableIds);
        await _db.DiningOrders
            .Where(order => order.ReservationId == reservation.Id)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(order => order.TableLabel, tableLabel)
                .SetProperty(order => order.GuestName, guestName));
        await transaction.CommitAsync();
        await _audit.RecordAsync(HttpContext, "update", "Reservation", reservation.Id.ToString(), before, new
        {
            reservation.GuestName, reservation.Phone, reservation.Email, reservation.GuestCount,
            reservation.Area, reservation.ReservedDate, reservation.ReservedTime,
            reservation.Notes, reservation.InternalNote, TableIds = tableIds
        });

        return Ok(new
        {
            reservation.Id, reservation.GuestName, reservation.Phone, reservation.Email,
            reservation.GuestCount, reservation.Area, reservation.ReservedDate,
            reservation.ReservedTime, reservation.Notes, reservation.InternalNote,
            TableIds = tableIds
        });
    }

    [HttpPatch("{id}/note")]
    [AdminAuthorize]
    public async Task<IActionResult> UpdateNote(int id, [FromBody] UpdateReservationNoteRequest request)
    {
        var reservation = await _db.Reservations.FindAsync(id);

        if (reservation == null)
            return NotFound();
        if (DenyHallBlockChange(reservation))
            return StatusCode(StatusCodes.Status403Forbidden);

        var beforeNote = reservation.InternalNote;
        reservation.InternalNote = string.IsNullOrWhiteSpace(request.InternalNote)
            ? null
            : request.InternalNote.Trim();

        await _db.SaveChangesAsync();
        await _audit.RecordAsync(HttpContext, "update-note", "Reservation", reservation.Id.ToString(), new { InternalNote = beforeNote }, new { reservation.InternalNote });

        return Ok(new
        {
            reservation.Id,
            reservation.InternalNote
        });
    }

    [HttpPost("block")]
    [AdminAuthorize(AdminRoleAccess.Administrator, AdminRoleAccess.Owner, AdminRoleAccess.Developer)]
    public async Task<IActionResult> BlockTables([FromBody] CreateHallBlockRequest request)
    {
        await using var transaction = await RestaurantWriteTransaction.BeginAsync(_db);
        var tableIds = ReservationConflictService.NormalizeTableIds(request.TableIds);
        var times = ReservationConflictService.NormalizeTimes(request.Times);
        var selection = await _seasonalZones.Plans.SelectAsync(tableIds, request.Area, 0, block: true);
        if (selection.Error != null) return BadRequest(new { message = selection.Error });
        tableIds = selection.TableIds;

        if (tableIds.Count == 0)
            return BadRequest("At least one table must be selected.");

        if (times.Count == 0)
            return BadRequest("At least one time must be selected.");

        var note = string.IsNullOrWhiteSpace(request.Note)
            ? "Admin block"
            : request.Note.Trim();

        var blockTime = times.Count == 1
            ? times[0]
            : $"{times.First()} - {times.Last()}";

        // Compare the entire set under the same restaurant lock as the insert.
        // A partial overlap (or an existing guest booking) remains valid.
        var existing = await _db.Reservations.AsNoTracking()
            .Where(x => x.CreatedByAdmin && x.GuestName == "Admin block" && x.Phone == "admin" &&
                x.GuestCount == 0 && x.Status == ReservationStatusApproved &&
                x.ReservedDate == request.ReservedDate && x.ReservedTime == blockTime)
            .Select(x => x.Tables.Select(t => t.TableCode).ToList())
            .ToListAsync();
        var requested = tableIds.ToHashSet(StringComparer.OrdinalIgnoreCase);
        if (existing.Any(requested.SetEquals))
            return Conflict(new { code = "HALL_BLOCK_EXISTS" });

        if (await _reservationConflictService.FindWaitlistConflictAsync(request.ReservedDate, blockTime, tableIds) is { } waitlistConflict)
            return Conflict(ReservationConflictService.ToConflictResponse(waitlistConflict));
        var block = new Reservation
        {
            GuestName = "Admin block",
            Phone = "admin",
            Email = string.Empty,
            GuestCount = 0,
            Area = selection.Area,
            ReservedDate = request.ReservedDate,
            ReservedTime = blockTime,
            Notes = note,
            InternalNote = "Hall/table block created from admin panel.",
            Status = "Approved",
            CreatedAtUtc = DateTime.UtcNow,
            CreatedByAdmin = true,
            Tables = tableIds.Select(tableId => new ReservationTable
            {
                TableCode = tableId
            }).ToList()
        };

        _db.Reservations.Add(block);
        await _db.SaveChangesAsync();
        await transaction.CommitAsync();
        await _audit.RecordAsync(HttpContext, "block-hall", "Reservation", block.Id.ToString(), after: new { block.ReservedDate, block.ReservedTime, TableIds = tableIds });

        return Ok(new
        {
            Created = 1,
            request.ReservedDate,
            Times = times,
            TableIds = tableIds
        });
    }

    [HttpPatch("blocks/{id:int}/unblock")]
    [AdminAuthorize(AdminRoleAccess.Administrator, AdminRoleAccess.Owner, AdminRoleAccess.Developer)]
    public async Task<IActionResult> UnblockHall(int id)
    {
        var block = await _db.Reservations.FirstOrDefaultAsync(x => x.Id == id);
        if (block == null) return NotFound();
        if (!block.CreatedByAdmin || block.Phone != "admin" || block.GuestName != "Admin block")
            return BadRequest(new { message = "This record is not a hall block." });
        if (block.Status == ReservationStatusReleased) return Ok(new { block.Id, block.Status });
        block.Status = ReservationStatusReleased;
        await _db.SaveChangesAsync();
        await _audit.RecordAsync(HttpContext, "unblock-hall", "Reservation", block.Id.ToString(), after: new { block.Id, block.Status });
        return Ok(new { block.Id, block.Status });
    }

    [HttpPatch("{id}/release")]
    [AdminAuthorize]
    public async Task<IActionResult> Release(int id)
    {
        var reservation = await _db.Reservations
            .Include(x => x.Tables)
            .FirstOrDefaultAsync(x => x.Id == id);

        if (reservation == null)
            return NotFound();
        if (DenyHallBlockChange(reservation))
            return StatusCode(StatusCodes.Status403Forbidden);

        if (reservation.Status == ReservationStatusReleased)
        {
            // Retrying a release must never queue another message or change visit state.
            return Ok(new { reservation.Id, reservation.Status, reservation.IsArrived, reservation.IsNoShow,
                FeedbackEmailStatus = await _visitFeedback.DispatchForReservationAsync(reservation.Id) });
        }
        if (reservation.Status != ReservationStatusApproved || reservation.IsNoShow || reservation.GuestCount <= 0)
            return BadRequest(new { message = "Only an active guest reservation can be released." });

        var attended = reservation.IsArrived;
        await using (var transaction = await RestaurantWriteTransaction.BeginAsync(_db))
        {
            var changed = await _db.Reservations.Where(x => x.Id == id && x.Status == ReservationStatusApproved && !x.IsNoShow && x.IsArrived == attended)
                .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.Status, ReservationStatusReleased).SetProperty(x => x.IsArrived, false).SetProperty(x => x.HasCompletedVisit, attended));
            if (changed == 0)
                return Conflict(new { message = "Reservation changed. Please refresh and try again." });
            reservation.Status = ReservationStatusReleased;
            reservation.IsArrived = false;
            reservation.HasCompletedVisit = attended;
            if (attended) await _visitFeedback.QueueAsync(reservation, GetFrontendUrl());
            await _db.SaveChangesAsync();
            await transaction.CommitAsync();
        }
        await _audit.RecordAsync(HttpContext, "release", "Reservation", reservation.Id.ToString(), after: new { reservation.Id, reservation.Status });
        var feedbackEmailStatus = attended
            ? string.IsNullOrWhiteSpace(reservation.Email) ? "missing-email" : await _visitFeedback.DispatchForReservationAsync(reservation.Id)
            : "not-visited";

        return Ok(new
        {
            reservation.Id,
            reservation.Status,
            reservation.IsArrived,
            reservation.IsNoShow,
            FeedbackEmailStatus = feedbackEmailStatus
        });
    }

    [HttpPatch("{id}/cancel")]
    [AdminAuthorize]
    public async Task<IActionResult> Cancel(int id)
    {
        await using var transaction = await RestaurantWriteTransaction.BeginAsync(_db);
        var reservation = await _db.Reservations.Include(x => x.Tables).SingleOrDefaultAsync(x => x.Id == id);
        if (reservation == null) return NotFound();
        if (DenyHallBlockChange(reservation)) return StatusCode(StatusCodes.Status403Forbidden);
        if (reservation.IsNoShow || reservation.IsArrived || reservation.HasCompletedVisit ||
            reservation.Status is ReservationStatusCancelled or ReservationStatusReleased)
            return Conflict(new { code = "RESERVATION_CHANGED", message = "Reservation changed. Please refresh before cancelling." });

        var wasUnconfirmed = IsUnconfirmed(reservation);
        reservation.Status = ReservationStatusCancelled;
        var cancelledBy = AdminAuthService.Current(HttpContext);
        reservation.DeletedAtUtc = _clock.GetUtcNow().UtcDateTime;
        reservation.DeletedByAdminUserId = cancelledBy?.Id;
        reservation.DeletedByAdminName = cancelledBy?.Name;
        reservation.DeleteReason = wasUnconfirmed
            ? GuestReservationService.UnverifiedCancellationReason : "Cancelled by admin";
        reservation.EmailConfirmationTokenHash = null;
        reservation.EmailConfirmationExpiresAtUtc = null;
        await _audit.RecordAsync(HttpContext, "cancel", "Reservation", reservation.Id.ToString(), after: new { reservation.Id, reservation.Status });
        await transaction.CommitAsync();

        if (!string.IsNullOrWhiteSpace(reservation.Email))
{
    await _emailService.SendAsync(
        reservation.Email,
        $"Вашата резервация е отменена · {_brand.Name}",
        $"""
        <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937">
          <h2>Вашата резервация е отменена</h2>
          <p>Здравейте, {reservation.GuestName},</p>
          <p>Информираме Ви, че резервацията Ви в <strong>{HtmlRestaurantName}</strong> беше отменена.</p>
          <p><strong>Дата:</strong> {reservation.ReservedDate:dd.MM.yyyy} г.</p>
          <p><strong>Час:</strong> {reservation.ReservedTime}</p>
          <p>Ако желаете, можете да направите нова резервация през сайта.</p>
        </div>
        """
    );
}

        return Ok(new
        {
            reservation.Id,
            reservation.Status
        });
    }
}
