namespace SeatMap.Api.Services.Tenancy;

public sealed class TenantResolutionOptions
{
    public bool RequireKnownTenant { get; set; }

    public bool MigrateOnStartup { get; set; }

    // Public discovery data only. This never registers, activates or publishes a tenant.
    public Dictionary<string, DirectoryCard> Directory { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    public TenantDefinition DefaultTenant { get; set; } = new();

    public List<TenantDefinition> Tenants { get; set; } = new();
}

public sealed class DirectoryCard
{
    public string? CityId { get; set; }
    public string? Phone { get; set; }
    public string? AddressBg { get; set; }
    public string? AddressEn { get; set; }
    public string? AddressRu { get; set; }
    public string? TimeZoneId { get; set; }
}
