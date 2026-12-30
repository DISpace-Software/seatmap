using SeatMap.Api.Data;
using SeatMap.Api.Filters;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Ekipo;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Services.Tenancy;
using SeatMap.Api.Services.Reservations;

namespace SeatMap.Api.Controllers;

[ApiController]
[Route("api/admin")]
public class AdminAuthController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly AdminAuthService _auth;
    private readonly AuditService _audit;
    private readonly EmailService _emailService;
    private readonly IConfiguration _configuration;
    private readonly ProductTierService _tiers;
    private readonly ICurrentTenant _currentTenant;
    private readonly TenantBrandingService _branding;
    private readonly EkipoLoginLimiter? _ekipoLogins;

    public AdminAuthController(
        AppDbContext db,
        AdminAuthService auth,
        AuditService audit,
        EmailService emailService,
        IConfiguration configuration,
        ProductTierService tiers,
        ICurrentTenant currentTenant, TenantBrandingService branding,
        EkipoLoginLimiter? ekipoLogins = null)
    {
        _db = db;
        _auth = auth;
        _audit = audit;
        _emailService = emailService;
        _configuration = configuration;
        _tiers = tiers;
        _currentTenant = currentTenant;
        _branding = branding;
        _ekipoLogins = ekipoLogins;
    }

    public sealed record AdminLoginRequest(string Email, string Password);
    public sealed record RequestPasswordResetRequest(string Email);
    public sealed record ResetPasswordRequest(string Email, string Token, string Password);
    public sealed record ChangeOwnPasswordRequest(string CurrentPassword, string NewPassword);
    public sealed record CreateAdminRequest(string Name, string Email, string Password, string Role);
    public sealed record UpdateAdminRequest(string Name, string Email, string? Password, string Role, bool IsActive);
    public sealed record DeviceLoginRequest(string CredentialToken);
    public sealed record DeviceRegisterRequest(string Label, string CredentialToken);

    [HttpGet("context")]
    public IActionResult GetContext()
    {
        Response.Headers.CacheControl = "no-store";
        if (!_currentTenant.IsResolved)
            return NotFound(new { code = "TENANT_NOT_FOUND", message = "No active restaurant is selected." });

        // Bootstrap the shared login without publishing unlisted restaurants in the catalogue.
        return Ok(new
        {
            tenantId = _currentTenant.TenantId,
            name = _currentTenant.TenantName,
            frontendUrl = _currentTenant.FrontendUrl,
            notificationsEnabled = _currentTenant.NotificationsEnabled,
            reservationDictation = ReservationDictationPolicy.Get(_configuration)
        });
    }

    private string GetAdminUrl()
    {
        if (!string.IsNullOrWhiteSpace(_currentTenant.FrontendUrl))
            return $"{_currentTenant.FrontendUrl.TrimEnd('/')}/admin";

        var configuredFrontendUrl = _configuration["FRONTEND_URL"];
        var configuredAdminUrl = _configuration["ADMIN_URL"];

        if (!string.IsNullOrWhiteSpace(configuredFrontendUrl))
            return $"{configuredFrontendUrl.TrimEnd('/')}/admin";

        if (!string.IsNullOrWhiteSpace(configuredAdminUrl) &&
            !configuredAdminUrl.Contains("vercel.app", StringComparison.OrdinalIgnoreCase))
            return configuredAdminUrl.TrimEnd('/');

        return "https://casadifratelli.bg/admin";
    }

    [HttpPost("login")]
    public async Task<IActionResult> Login([FromBody] AdminLoginRequest request)
    {
        var ekipoOnly = _configuration.GetValue<bool>("EkipoOnly");
        using var attempt = ekipoOnly
            ? (_ekipoLogins ?? throw new InvalidOperationException("EKIPO login limiter required."))
                .Begin(_currentTenant, request.Email)
            : null;
        if (attempt is { RetryAfterSeconds: > 0 })
        {
            Response.Headers.RetryAfter = attempt.RetryAfterSeconds.ToString(System.Globalization.CultureInfo.InvariantCulture);
            return StatusCode(StatusCodes.Status429TooManyRequests, new { code = "RATE_LIMITED" });
        }
        // Dedicated EKIPO deployments reuse provisioned restaurant identities;
        // they must never bootstrap a fallback owner into the restaurant database.
        if (ekipoOnly && !await _db.AdminUsers.AnyAsync())
            return StatusCode(503, new { message = "Restaurant employee accounts are not provisioned." });
        var login = await _auth.LoginAsync(request.Email, request.Password, Request);
        if (login == null)
        {
            attempt?.InvalidCredentials();
            return Unauthorized(new { message = "Invalid admin credentials." });
        }

        if (!ekipoOnly && !await _tiers.IsProAsync() &&
            AdminRoleAccess.Normalize(login.User.Role) is AdminRoleAccess.Waiter or AdminRoleAccess.Kitchen or AdminRoleAccess.Bar)
        {
            return Forbid();
        }

        await _audit.RecordAsync(HttpContext, "login", "AdminUser", login.User.Id.ToString(), after: login.User);
        return Ok(login);
    }

    [HttpPost("device-login")]
    public async Task<IActionResult> DeviceLogin([FromBody] DeviceLoginRequest request)
    {
        var login = await _auth.LoginWithDeviceAsync(request.CredentialToken, Request);
        if (login == null)
        {
            return Unauthorized(new { message = "Device login is not enabled." });
        }

        if (!await _tiers.IsProAsync() &&
            AdminRoleAccess.Normalize(login.User.Role) is AdminRoleAccess.Waiter or AdminRoleAccess.Kitchen or AdminRoleAccess.Bar)
        {
            return Forbid();
        }

        await _audit.RecordAsync(HttpContext, "device-login", "AdminUser", login.User.Id.ToString(), after: login.User);
        return Ok(login);
    }

    [HttpPost("password-reset/request")]
    public async Task<IActionResult> RequestPasswordReset([FromBody] RequestPasswordResetRequest request)
    {
        await _auth.EnsureDefaultAdminAsync();

        if (!string.IsNullOrWhiteSpace(request.Email))
        {
            var normalizedEmail = AdminAuthService.NormalizeEmail(request.Email);
            var user = await _db.AdminUsers.FirstOrDefaultAsync(x => x.Email == normalizedEmail && x.IsActive);

            if (user != null)
            {
                var token = AdminAuthService.GenerateDeviceToken();
                user.PasswordResetTokenHash = AdminAuthService.HashToken(token);
                user.PasswordResetTokenExpiresAtUtc = DateTime.UtcNow.AddMinutes(30);
                await _db.SaveChangesAsync();

                var adminUrl = GetAdminUrl();
                var resetUrl = $"{adminUrl}?resetToken={Uri.EscapeDataString(token)}&email={Uri.EscapeDataString(user.Email)}";

                var branding = await _branding.GetAsync();
                await _emailService.SendAsync(
                    user.Email,
                    $"Възстановяване на админ парола · {branding.Name}",
                    $"""
                    <div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f2937">
                      <h2>Възстановяване на парола</h2>
                      <p>Получихме заявка за нова админ парола в <strong>{System.Net.WebUtility.HtmlEncode(branding.Name)}</strong>.</p>
                      <p>Линкът е валиден 30 минути.</p>
                      <p>
                        <a href="{resetUrl}" style="display:inline-block;background:#c9a56a;color:#111827;padding:12px 18px;border-radius:12px;text-decoration:none;font-weight:700">
                          Задай нова парола
                        </a>
                      </p>
                      <p style="color:#6b7280">Ако не сте поискали това, просто игнорирайте имейла.</p>
                    </div>
                    """);
            }
        }

        return Ok(new { message = "If this admin exists, a reset email has been sent." });
    }

    [HttpPost("password-reset/confirm")]
    public async Task<IActionResult> ResetPassword([FromBody] ResetPasswordRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.Email) ||
            string.IsNullOrWhiteSpace(request.Token) ||
            string.IsNullOrWhiteSpace(request.Password))
        {
            return BadRequest(new { message = "Email, token, and password are required." });
        }

        if (request.Password.Length < 8)
        {
            return BadRequest(new { message = "Password must be at least 8 characters." });
        }

        var normalizedEmail = AdminAuthService.NormalizeEmail(request.Email);
        var tokenHash = AdminAuthService.HashToken(request.Token);
        var user = await _db.AdminUsers.FirstOrDefaultAsync(x =>
            x.Email == normalizedEmail &&
            x.IsActive &&
            x.PasswordResetTokenHash == tokenHash &&
            x.PasswordResetTokenExpiresAtUtc > DateTime.UtcNow);

        if (user == null)
        {
            return BadRequest(new { message = "Reset link is invalid or expired." });
        }

        var (hash, salt) = AdminAuthService.HashPassword(request.Password);
        user.PasswordHash = hash;
        user.PasswordSalt = salt;
        user.PasswordResetTokenHash = null;
        user.PasswordResetTokenExpiresAtUtc = null;

        await _db.AdminSessions
            .Where(x => x.AdminUserId == user.Id && x.RevokedAtUtc == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.RevokedAtUtc, DateTime.UtcNow));
        await _db.SaveChangesAsync();

        await _audit.RecordAsync(HttpContext, "password-reset", "AdminUser", user.Id.ToString(), after: new { user.Id, user.Email });
        return Ok(new { message = "Password was reset." });
    }

    [HttpGet("me")]
    [AdminAuthorize]
    public IActionResult Me()
    {
        return Ok(AdminAuthService.Current(HttpContext));
    }

    [HttpPatch("me/password")]
    [AdminAuthorize]
    public async Task<IActionResult> ChangeOwnPassword([FromBody] ChangeOwnPasswordRequest request)
    {
        var current = AdminAuthService.Current(HttpContext);
        if (current == null)
            return Unauthorized();

        if (string.IsNullOrWhiteSpace(request.CurrentPassword) || string.IsNullOrWhiteSpace(request.NewPassword))
            return BadRequest(new { message = "Current password and new password are required." });

        if (request.NewPassword.Length < 8)
            return BadRequest(new { message = "Password must be at least 8 characters." });

        var user = await _db.AdminUsers.FirstOrDefaultAsync(x => x.Id == current.Id && x.IsActive);
        if (user == null)
            return NotFound();

        if (!AdminAuthService.VerifyPassword(request.CurrentPassword, user.PasswordHash, user.PasswordSalt))
            return BadRequest(new { message = "Current password is incorrect." });

        var (hash, salt) = AdminAuthService.HashPassword(request.NewPassword);
        user.PasswordHash = hash;
        user.PasswordSalt = salt;
        user.PasswordResetTokenHash = null;
        user.PasswordResetTokenExpiresAtUtc = null;

        await _db.SaveChangesAsync();
        await _audit.RecordAsync(HttpContext, "change-own-password", "AdminUser", user.Id.ToString(), after: new { user.Id, user.Email });

        return Ok(new { message = "Password was changed." });
    }

    [HttpGet("users")]
    [AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator)]
    public async Task<IActionResult> Users()
    {
        var users = await _db.AdminUsers
            .OrderBy(x => x.Name)
            .Select(x => new
            {
                x.Id,
                x.Name,
                x.Email,
                x.Role,
                x.IsActive,
                x.CreatedAtUtc,
                x.LastLoginAtUtc
            })
            .ToListAsync();

        return Ok(users);
    }

    [HttpPost("users")]
    [AdminAuthorize]
    public async Task<IActionResult> CreateUser([FromBody] CreateAdminRequest request)
    {
        var current = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanManageAdmins(current?.Role))
            return Forbid();

        await using var transaction = await RestaurantWriteTransaction.BeginAsync(_db);
        if (string.IsNullOrWhiteSpace(request.Email) || string.IsNullOrWhiteSpace(request.Password))
            return BadRequest(new { message = "Email and password are required." });

        var requestedRole = AdminRoleAccess.Normalize(request.Role);
        if (!await _tiers.IsProAsync() && requestedRole is AdminRoleAccess.Waiter or AdminRoleAccess.Kitchen or AdminRoleAccess.Bar)
            return BadRequest(new { message = "Waiter, kitchen, and bar roles are available only in Pro version." });

        var developerExists = await _db.AdminUsers.AnyAsync(x => x.Role == AdminRoleAccess.Developer);
        if (!AdminRoleAccess.CanCreateRole(current?.Role, requestedRole, developerExists))
            return Forbid();

        var normalizedEmail = AdminAuthService.NormalizeEmail(request.Email);
        if (await _db.AdminUsers.AnyAsync(x => x.Email == normalizedEmail))
            return Conflict(new { message = "Admin already exists." });

        var (hash, salt) = AdminAuthService.HashPassword(request.Password);
        var user = new AdminUser
        {
            Name = string.IsNullOrWhiteSpace(request.Name) ? normalizedEmail : request.Name.Trim(),
            Email = normalizedEmail,
            Role = requestedRole,
            PasswordHash = hash,
            PasswordSalt = salt,
            IsActive = true,
            CreatedAtUtc = DateTime.UtcNow
        };

        _db.AdminUsers.Add(user);
        await _db.SaveChangesAsync();
        await _audit.RecordAsync(HttpContext, "create", "AdminUser", user.Id.ToString(), after: new { user.Id, user.Name, user.Email, user.Role });
        await transaction.CommitAsync();

        return Ok(new { user.Id, user.Name, user.Email, user.Role, user.IsActive });
    }

    [HttpPut("users/{id:int}")]
    [AdminAuthorize]
    public async Task<IActionResult> UpdateUser(int id, [FromBody] UpdateAdminRequest request)
    {
        var current = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanManageAdmins(current?.Role))
            return Forbid();

        await using var transaction = await RestaurantWriteTransaction.BeginAsync(_db);
        var user = await _db.AdminUsers.FirstOrDefaultAsync(x => x.Id == id);
        if (user == null)
            return NotFound();

        if (!AdminRoleAccess.CanModifyRole(current?.Role, user.Role))
            return Forbid();

        var requestedRole = AdminRoleAccess.Normalize(request.Role);
        if (!await _tiers.IsProAsync() && requestedRole is AdminRoleAccess.Waiter or AdminRoleAccess.Kitchen or AdminRoleAccess.Bar)
            return BadRequest(new { message = "Waiter, kitchen, and bar roles are available only in Pro version." });

        var developerExists = await _db.AdminUsers.AnyAsync(x => x.Id != id && x.Role == AdminRoleAccess.Developer);
        if (!AdminRoleAccess.CanCreateRole(current?.Role, requestedRole, developerExists))
            return Forbid();

        if (string.IsNullOrWhiteSpace(request.Email))
            return BadRequest(new { message = "Email is required." });

        var normalizedEmail = AdminAuthService.NormalizeEmail(request.Email);
        if (await _db.AdminUsers.AnyAsync(x => x.Id != id && x.Email == normalizedEmail))
            return Conflict(new { message = "Admin already exists." });

        var before = new { user.Id, user.Name, user.Email, user.Role, user.IsActive };

        user.Name = string.IsNullOrWhiteSpace(request.Name) ? normalizedEmail : request.Name.Trim();
        user.Email = normalizedEmail;
        user.Role = requestedRole;
        user.IsActive = request.IsActive;

        if (!string.IsNullOrWhiteSpace(request.Password))
        {
            if (request.Password.Length < 8)
                return BadRequest(new { message = "Password must be at least 8 characters." });

            var (hash, salt) = AdminAuthService.HashPassword(request.Password);
            user.PasswordHash = hash;
            user.PasswordSalt = salt;
            user.PasswordResetTokenHash = null;
            user.PasswordResetTokenExpiresAtUtc = null;
        }

        if (!user.IsActive)
        {
            await _db.AdminSessions
                .Where(x => x.AdminUserId == user.Id && x.RevokedAtUtc == null)
                .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.RevokedAtUtc, DateTime.UtcNow));
        }

        await _db.SaveChangesAsync();
        await _audit.RecordAsync(HttpContext, "update", "AdminUser", user.Id.ToString(), before, new { user.Id, user.Name, user.Email, user.Role, user.IsActive });
        await transaction.CommitAsync();

        return Ok(new { user.Id, user.Name, user.Email, user.Role, user.IsActive });
    }

    [HttpDelete("users/{id:int}")]
    [AdminAuthorize]
    public async Task<IActionResult> DeleteUser(int id)
    {
        var current = AdminAuthService.Current(HttpContext);
        if (!AdminRoleAccess.CanManageAdmins(current?.Role))
            return Forbid();

        await using var transaction = await RestaurantWriteTransaction.BeginAsync(_db);
        var user = await _db.AdminUsers.FirstOrDefaultAsync(x => x.Id == id);
        if (user == null)
            return NotFound();

        if (!AdminRoleAccess.CanModifyRole(current?.Role, user.Role))
            return Forbid();

        var before = new { user.Id, user.Name, user.Email, user.Role, user.IsActive };

        await _db.AdminDeviceCredentials.Where(x => x.AdminUserId == user.Id).ExecuteDeleteAsync();
        await _db.AdminSessions.Where(x => x.AdminUserId == user.Id).ExecuteDeleteAsync();
        // Preserve employee identity across the independently stored EKIPO payroll history.
        user.IsActive = false;

        await _db.SaveChangesAsync();
        await _audit.RecordAsync(HttpContext, "deactivate", "AdminUser", id.ToString(), before: before);
        await transaction.CommitAsync();

        return Ok(new { id });
    }

    [HttpPost("devices")]
    [AdminAuthorize]
    public async Task<IActionResult> RegisterDevice([FromBody] DeviceRegisterRequest request)
    {
        var admin = AdminAuthService.Current(HttpContext);
        if (admin == null) return Unauthorized();

        var credential = await _auth.RegisterDeviceAsync(admin, request.Label, request.CredentialToken);
        await _audit.RecordAsync(HttpContext, "register-device", "AdminDeviceCredential", credential.Id.ToString(), after: new { credential.Id, credential.Label });

        return Ok(new { credential.Id, credential.Label });
    }

    [HttpGet("audit")]
    [AdminAuthorize(AdminRoleAccess.Owner, AdminRoleAccess.Developer, AdminRoleAccess.Administrator)]
    public async Task<IActionResult> Audit()
    {
        var canReadPayroll = AdminAuthService.Current(HttpContext)?.Role is AdminRoleAccess.Owner or AdminRoleAccess.Developer;
        // EKIPO time/rate audit evidence contains compensation data. Restaurant
        // administrators keep operational audit access, without salary disclosure.
        var logs = await _db.AuditLogs
            .Where(x => canReadPayroll || x.Entity != "Ekipo")
            .OrderByDescending(x => x.CreatedAtUtc)
            .Take(200)
            .ToListAsync();

        return Ok(logs);
    }
}
