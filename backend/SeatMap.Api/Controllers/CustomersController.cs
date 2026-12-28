using SeatMap.Api.Data;
using SeatMap.Api.Filters;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Customers;
using SeatMap.Api.Services.Reservations;
using SeatMap.Api.Services.Tenancy;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace SeatMap.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
[AdminAuthorize(AdminRoleAccess.Administrator, AdminRoleAccess.Owner, AdminRoleAccess.Developer)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class CustomersController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly AuditService _audit;
    private readonly TenantBrandingService _branding;
    private readonly TimeProvider _clock;

    public CustomersController(AppDbContext db, AuditService audit, TenantBrandingService branding, TimeProvider clock)
    {
        _db = db;
        _audit = audit;
        _branding = branding;
        _clock = clock;
    }

    private async Task<DateTime> RestaurantNowAsync() =>
        ReservationTimeRules.GetRestaurantNow(await _branding.GetAsync(), _clock);

    [HttpGet]
    public async Task<IActionResult> Get() =>
        Ok(await CustomerDirectory.LoadAsync(_db, await RestaurantNowAsync(), HttpContext.RequestAborted));

    // Keep contact data out of URLs, and staff notes out of the reservation form.
    [HttpPost("lookup")]
    public async Task<IActionResult> Lookup([FromBody] CustomerLookupRequest request)
    {
        if (request.Phone?.Length > 50 || request.Email?.Length > 120)
            return BadRequest(new { code = "INVALID_CONTACT" });
        if (CustomerIdentity.NormalizePhone(request.Phone).Length == 0 &&
            CustomerIdentity.NormalizeEmail(request.Email).Length == 0)
            return Ok(new { Matched = false });

        var result = await CustomerDirectory.LookupAsync(_db, request.Phone, request.Email,
            DateOnly.FromDateTime(await RestaurantNowAsync()), HttpContext.RequestAborted);

        if (result == null) return Ok(new { Matched = false });
        return Ok(new
        {
            Matched = true, result.Visits, result.NoShows, result.RecentNoShows,
            result.IsVip, result.IsRegularCustomer, result.FrequentNoShow
        });
    }

    [HttpPatch("{id:int}/crm")]
    public async Task<IActionResult> UpdateCrm(int id, [FromBody] UpdateCustomerCrmRequest request)
    {
        if (request.CrmRevision is null or < 0 || request.CrmRevision == int.MaxValue ||
            (request.IsVip == null && request.StaffNote == null))
            return BadRequest(new { code = "INVALID_CUSTOMER_UPDATE" });
        if (request.StaffNote?.Length > 1000 || request.StaffNote?.Contains('\0') == true)
            return BadRequest(new { code = "INVALID_STAFF_NOTE" });

        var ct = HttpContext.RequestAborted;
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        var current = await _db.CustomerProfiles.AsNoTracking().Where(x => x.Id == id)
            .Select(x => new { x.IsVip, x.StaffNote, x.CrmRevision }).SingleOrDefaultAsync(ct);
        if (current == null) return NotFound(new { code = "CUSTOMER_NOT_FOUND" });
        if (current.CrmRevision != request.CrmRevision) return Conflict(new { code = "CUSTOMER_CHANGED" });

        var isVip = request.IsVip ?? current.IsVip;
        var note = request.StaffNote?.Trim() ?? current.StaffNote;
        var next = current.CrmRevision + 1;
        // The revision predicate covers another device writing after our read.
        // Couple the write and audit record, never copy internal free text to logs.
        var changed = await _db.CustomerProfiles.Where(x => x.Id == id && x.CrmRevision == current.CrmRevision)
            .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.IsVip, isVip)
                .SetProperty(x => x.StaffNote, note).SetProperty(x => x.CrmRevision, next), ct);
        if (changed != 1) return Conflict(new { code = "CUSTOMER_CHANGED" });
        await _audit.RecordAsync(HttpContext, "update-crm", "CustomerProfile", id.ToString(),
            before: new { current.IsVip, current.CrmRevision },
            after: new { IsVip = isVip, NoteChanged = note != current.StaffNote, CrmRevision = next });
        await tx.CommitAsync(ct);

        return Ok(new { Id = id, IsVip = isVip, StaffNote = note, CrmRevision = next });
    }

    [HttpPost]
    public async Task<IActionResult> Create([FromBody] CreateCustomerRequest request)
    {
        var guestName = request.GuestName?.Trim();
        var phone = request.Phone?.Trim();
        var email = request.Email?.Trim();
        if (string.IsNullOrWhiteSpace(guestName) || guestName.Length > 120)
            return BadRequest(new { message = "Guest name is required and must be at most 120 characters." });
        var phoneKey = CustomerIdentity.NormalizePhone(phone);
        var emailKey = CustomerIdentity.NormalizeEmail(email);
        if (phone?.Length > 50 || email?.Length > 120 || (phoneKey.Length == 0 && emailKey.Length == 0))
            return BadRequest(new { message = "Phone or email is required." });

        var ct = HttpContext.RequestAborted;
        await using var tx = await RestaurantWriteTransaction.BeginAsync(_db);
        var identity = await CustomerIdentity.LoadAsync(_db, ct);
        var profileId = identity.Resolve(phone, email);
        if (profileId == null && identity.IsAmbiguous(phone, email))
            return Conflict(new { code = "AMBIGUOUS_CONTACT" });

        var now = _clock.GetUtcNow().UtcDateTime;
        var customer = profileId is int id
            ? await _db.CustomerProfiles.SingleAsync(x => x.Id == id, ct)
            : new CustomerProfile { FirstReservationAtUtc = now };
        if (profileId != null)
        {
            if (!string.Equals(customer.GuestName?.Trim(), guestName, StringComparison.OrdinalIgnoreCase) ||
                (request.BirthDate.HasValue && customer.BirthDate.HasValue && request.BirthDate != customer.BirthDate) ||
                (phoneKey.Length > 0 && !string.IsNullOrWhiteSpace(customer.Phone) && phoneKey != CustomerIdentity.NormalizePhone(customer.Phone)) ||
                (emailKey.Length > 0 && !string.IsNullOrWhiteSpace(customer.Email) && emailKey != CustomerIdentity.NormalizeEmail(customer.Email)))
                return Conflict(new { code = "CONTACT_IN_USE", customer.Id });
        }
        else
        {
            customer.AddedAtUtc = now;
            customer.AddedManually = true;
            customer.LastReservationAtUtc = now;
        }
        customer.GuestName = guestName;
        if (phoneKey.Length > 0 && string.IsNullOrWhiteSpace(customer.Phone)) customer.Phone = phone;
        if (emailKey.Length > 0 && string.IsNullOrWhiteSpace(customer.Email))
        {
            customer.Email = email;
            customer.MarketingConsent = request.MarketingConsent;
        }
        else if (emailKey.Length > 0 && emailKey == CustomerIdentity.NormalizeEmail(customer.Email))
            customer.MarketingConsent |= request.MarketingConsent;
        customer.BirthDate = request.BirthDate ?? customer.BirthDate;
        if (profileId == null) _db.CustomerProfiles.Add(customer);
        await _db.SaveChangesAsync(ct);
        await _audit.RecordAsync(HttpContext, profileId == null ? "create-manual" : "update-manual",
            "CustomerProfile", customer.Id.ToString(), after: new { customer.Id, customer.MarketingConsent });
        await tx.CommitAsync(ct);
        return Ok(new
        {
            customer.Id, customer.GuestName, customer.Phone, customer.Email, customer.BirthDate,
            customer.MarketingConsent, customer.FirstReservationAtUtc, customer.LastReservationAtUtc
        });
    }

    [HttpGet("archive")]
    public async Task<IActionResult> ArchiveList() =>
        Ok(await _db.CustomerProfiles.IgnoreQueryFilters().AsNoTracking()
            .Where(x => x.ArchivedAtUtc != null).OrderByDescending(x => x.ArchivedAtUtc)
            .Select(x => new { x.Id, x.GuestName, x.Phone, x.Email, x.ArchivedAtUtc, x.CrmRevision })
            .ToListAsync(HttpContext.RequestAborted));

    [HttpPost("{id:int}/restore")]
    public async Task<IActionResult> Restore(int id, [FromQuery] int? revision)
    {
        var ct = HttpContext.RequestAborted;
        await using var tx = await RestaurantWriteTransaction.BeginAsync(_db);
        var archived = _db.CustomerProfiles.IgnoreQueryFilters().Where(x => x.Id == id && x.ArchivedAtUtc != null);
        var profile = await archived.AsNoTracking().SingleOrDefaultAsync(ct);
        if (profile == null) return NotFound();
        var index = await CustomerIdentity.LoadAsync(_db, ct);
        if (index.Resolve(profile.Phone, profile.Email) != null || index.IsAmbiguous(profile.Phone, profile.Email))
            return Conflict(new { code = "CONTACT_IN_USE" });
        var changed = await archived.Where(x => x.CrmRevision == revision)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.ArchivedAtUtc, (DateTime?)null)
                .SetProperty(x => x.CrmRevision, x => x.CrmRevision + 1), ct);
        if (changed != 1) return Conflict(new { code = "CUSTOMER_CHANGED" });
        await _audit.RecordAsync(HttpContext, "restore", "CustomerProfile", id.ToString());
        await tx.CommitAsync(ct);
        return NoContent();
    }

    [HttpPost("{id:int}/archive")]
    public async Task<IActionResult> Archive(int id, [FromQuery] int? revision)
    {
        var ct = HttpContext.RequestAborted;
        await using var tx = await RestaurantWriteTransaction.BeginAsync(_db);
        var customer = await _db.CustomerProfiles.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (customer == null) return NotFound(new { message = "Customer not found." });

        // Pin legacy matches to this ID before removing it. A new customer
        // receiving a recycled number must not inherit the deleted profile.
        await CustomerIdentityWriter.BindHistoryAsync(_db, id, await CustomerIdentity.LoadAsync(_db, ct), ct);
        var now = _clock.GetUtcNow().UtcDateTime;
        var changed = await _db.CustomerProfiles.Where(x => x.Id == id && x.CrmRevision == revision)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.ArchivedAtUtc, now)
                .SetProperty(x => x.CrmRevision, x => x.CrmRevision + 1), ct);
        if (changed != 1) return Conflict(new { code = "CUSTOMER_CHANGED" });
        await _audit.RecordAsync(HttpContext, "archive", "CustomerProfile", id.ToString(),
            before: new { customer.Id, customer.CrmRevision, customer.IsVip });
        await tx.CommitAsync(ct);
        return NoContent();
    }
}

public sealed record UpdateCustomerCrmRequest(bool? IsVip, string? StaffNote, int? CrmRevision);
public sealed record CustomerLookupRequest(string? Phone, string? Email);

public sealed class CreateCustomerRequest
{
    public string? GuestName { get; set; }
    public string? Phone { get; set; }
    public string? Email { get; set; }
    public DateOnly? BirthDate { get; set; }
    public bool MarketingConsent { get; set; }
}
