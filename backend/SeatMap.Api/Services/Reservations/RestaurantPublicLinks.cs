using SeatMap.Api.Services.Tenancy;

namespace SeatMap.Api.Services.Reservations;

public static class RestaurantPublicLinks
{
    public static string GetAdminUrl(ICurrentTenant tenant, IConfiguration configuration)
    {
        if (!tenant.IsResolved) throw new InvalidOperationException("Restaurant context required.");
        var shared = configuration["Administration:PublicUrl"];
        if (string.IsNullOrWhiteSpace(shared)) return $"{GetFrontendUrl(tenant, configuration)}/admin";
        return $"{shared.TrimEnd('/')}/r/{Uri.EscapeDataString(tenant.TenantId)}/admin";
    }

    public static string GetFrontendUrl(ICurrentTenant tenant, IConfiguration configuration)
    {
        if (!string.IsNullOrWhiteSpace(tenant.FrontendUrl)) return tenant.FrontendUrl.TrimEnd('/');
        var configured = configuration["FRONTEND_URL"];
        return string.IsNullOrWhiteSpace(configured) ? "https://casadifratelli.bg" : configured.TrimEnd('/');
    }
}
