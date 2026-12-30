using System.Security.Cryptography;
using System.Text;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Services.Tenancy;
using Microsoft.Extensions.Options;

namespace SeatMap.Api.Services;

public sealed record AdminPrincipal(int Id, string Name, string Email, string Role);
public sealed record AdminLoginResult(string Token, AdminPrincipal User);

public class AdminAuthService
{
    private const string FallbackPassword = "CasaFratelli2026!";
    private readonly AppDbContext _db;
    private readonly IConfiguration _configuration;
    private readonly ICurrentTenant _currentTenant;
    private readonly TenantResolutionOptions _tenancy;
    private readonly bool _ekipoOnly;

    public AdminAuthService(
        AppDbContext db,
        IConfiguration configuration,
        ICurrentTenant currentTenant,
        IOptions<TenantResolutionOptions> tenancy)
    {
        _db = db;
        _configuration = configuration;
        _currentTenant = currentTenant;
        _tenancy = tenancy.Value;
        _ekipoOnly = configuration.GetValue<bool>("EkipoOnly");
    }

    public async Task EnsureDefaultAdminAsync()
    {
        // The dedicated workforce service consumes provisioned identities only.
        // Never run restaurant DDL or create default credentials on its behalf.
        if (_ekipoOnly) return;
        if (_db.Database.IsNpgsql()) await AdminSchemaBootstrapper.EnsureAsync(_db);
        if (await _db.AdminUsers.AnyAsync()) return;

        var tenant = _tenancy.Tenants.FirstOrDefault(item =>
            item.Id.Equals(_currentTenant.TenantId, StringComparison.OrdinalIgnoreCase))
            ?? _tenancy.DefaultTenant;
        var configuredPassword = _configuration[tenant.AdminPasswordConfigurationKey];
        var configuredEmail = _configuration[tenant.AdminEmailConfigurationKey];
        var isDefaultTenant = tenant.Id.Equals(_tenancy.DefaultTenant.Id, StringComparison.OrdinalIgnoreCase);
        var password = configuredPassword ??
            (isDefaultTenant ? _configuration["AdminPassword"] ?? FallbackPassword : null);

        if (string.IsNullOrWhiteSpace(password) ||
            (string.IsNullOrWhiteSpace(configuredEmail) && !isDefaultTenant))
        {
            throw new InvalidOperationException(
                $"Initial admin credentials are not configured for tenant '{tenant.Id}'. " +
                $"Set {tenant.AdminEmailConfigurationKey} and {tenant.AdminPasswordConfigurationKey}.");
        }

        var (hash, salt) = HashPassword(password);

        _db.AdminUsers.Add(new AdminUser
        {
            Name = "Owner",
            Email = configuredEmail ?? "admin@casadifratelli.local",
            Role = AdminRoleAccess.Owner,
            PasswordHash = hash,
            PasswordSalt = salt,
            IsActive = true,
            CreatedAtUtc = DateTime.UtcNow
        });

        await _db.SaveChangesAsync();
    }

    public async Task<AdminLoginResult?> LoginAsync(
        string email,
        string password,
        HttpRequest request)
    {
        await EnsureDefaultAdminAsync();

        var normalizedEmail = NormalizeEmail(email);
        var user = await _db.AdminUsers.FirstOrDefaultAsync(x => x.Email == normalizedEmail && x.IsActive);
        if (user == null || !VerifyPassword(password, user.PasswordHash, user.PasswordSalt))
            return null;

        return await CreateSessionAsync(user, request);
    }

    public async Task<AdminLoginResult?> LoginWithDeviceAsync(string credentialToken, HttpRequest request)
    {
        await EnsureDefaultAdminAsync();
        var hash = HashToken(credentialToken);
        var credential = await _db.AdminDeviceCredentials
            .Include(x => x.AdminUser)
            .FirstOrDefaultAsync(x => x.CredentialHash == hash && x.IsActive && x.AdminUser != null && x.AdminUser.IsActive);

        if (credential?.AdminUser == null) return null;

        credential.LastUsedAtUtc = DateTime.UtcNow;
        return await CreateSessionAsync(credential.AdminUser, request);
    }

    public async Task<AdminDeviceCredential> RegisterDeviceAsync(AdminPrincipal admin, string label, string credentialToken)
    {
        var hash = HashToken(credentialToken);
        var existing = await _db.AdminDeviceCredentials.FirstOrDefaultAsync(x => x.CredentialHash == hash);
        if (existing != null)
        {
            existing.Label = string.IsNullOrWhiteSpace(label) ? existing.Label : label.Trim();
            existing.IsActive = true;
            await _db.SaveChangesAsync();
            return existing;
        }

        var credential = new AdminDeviceCredential
        {
            AdminUserId = admin.Id,
            Label = string.IsNullOrWhiteSpace(label) ? "Trusted device" : label.Trim(),
            CredentialHash = hash,
            CreatedAtUtc = DateTime.UtcNow,
            IsActive = true
        };

        _db.AdminDeviceCredentials.Add(credential);
        await _db.SaveChangesAsync();
        return credential;
    }

    public async Task<AdminPrincipal?> GetPrincipalAsync(HttpRequest request)
    {
        var token = ReadToken(request);
        if (string.IsNullOrWhiteSpace(token)) return null;

        var hash = SessionHash(token);
        var session = await _db.AdminSessions
            .AsNoTracking()
            .Include(x => x.AdminUser)
            .FirstOrDefaultAsync(x =>
                x.TokenHash == hash &&
                x.RevokedAtUtc == null &&
                x.ExpiresAtUtc > DateTime.UtcNow &&
                x.AdminUser != null &&
                x.AdminUser.IsActive);

        return session?.AdminUser == null || !AdminRoleAccess.TryNormalize(session.AdminUser.Role, out var role)
            ? null
            : new AdminPrincipal(
                session.AdminUser.Id,
                session.AdminUser.Name,
                session.AdminUser.Email,
                role);
    }

    public async Task<bool> IsAuthorizedAsync(HttpRequest request)
    {
        var principal = await GetPrincipalAsync(request);
        if (principal == null) return false;

        request.HttpContext.Items["AdminUser"] = principal;
        return true;
    }

    public static AdminPrincipal? Current(HttpContext context)
    {
        return context.Items["AdminUser"] as AdminPrincipal;
    }

    public static string GenerateDeviceToken()
    {
        return Convert.ToBase64String(RandomNumberGenerator.GetBytes(48));
    }

    public static (string Hash, string Salt) HashPassword(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(
            Encoding.UTF8.GetBytes(password),
            salt,
            120_000,
            HashAlgorithmName.SHA256,
            32);

        return (Convert.ToBase64String(hash), Convert.ToBase64String(salt));
    }

    public static bool VerifyPassword(string password, string hash, string salt)
    {
        var saltBytes = Convert.FromBase64String(salt);
        var expected = Convert.FromBase64String(hash);
        var actual = Rfc2898DeriveBytes.Pbkdf2(
            Encoding.UTF8.GetBytes(password),
            saltBytes,
            120_000,
            HashAlgorithmName.SHA256,
            32);

        return CryptographicOperations.FixedTimeEquals(expected, actual);
    }

    public static string HashToken(string token)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(token));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }

    // Namespace the stored digest, not the bearer string. An ordinary restaurant
    // lookup produces only hex and can never match a dedicated EKIPO session.
    private string SessionHash(string token) => _ekipoOnly ? "ekipo:" + HashToken(token) : HashToken(token);

    internal async Task RevokeCurrentSessionAsync(HttpRequest request, int userId)
    {
        var token = ReadToken(request);
        if (string.IsNullOrWhiteSpace(token)) return;
        var hash = SessionHash(token);
        await _db.AdminSessions.Where(x => x.AdminUserId == userId && x.TokenHash == hash && x.RevokedAtUtc == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.RevokedAtUtc, DateTime.UtcNow));
    }

    public static string NormalizeEmail(string email)
    {
        return email.Trim().ToLowerInvariant();
    }

    private async Task<AdminLoginResult?> CreateSessionAsync(AdminUser user, HttpRequest request)
    {
        if (!AdminRoleAccess.TryNormalize(user.Role, out var role)) return null;
        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(48));
        var session = new AdminSession
        {
            AdminUserId = user.Id,
            TokenHash = SessionHash(token),
            CreatedAtUtc = DateTime.UtcNow,
            ExpiresAtUtc = DateTime.UtcNow.AddDays(7),
            UserAgent = request.Headers.UserAgent.ToString(),
            IpAddress = request.HttpContext.Connection.RemoteIpAddress?.ToString()
        };

        user.LastLoginAtUtc = DateTime.UtcNow;
        _db.AdminSessions.Add(session);
        await _db.SaveChangesAsync();

        return new AdminLoginResult(token, new AdminPrincipal(user.Id, user.Name, user.Email, role));
    }

    private static string? ReadToken(HttpRequest request)
    {
        var headerToken = request.Headers["X-Admin-Token"].FirstOrDefault();
        if (!string.IsNullOrWhiteSpace(headerToken)) return headerToken.Trim();

        return request.Headers.Authorization
            .FirstOrDefault()?
            .Replace("Bearer ", string.Empty, StringComparison.OrdinalIgnoreCase)
            .Trim();
    }
}
