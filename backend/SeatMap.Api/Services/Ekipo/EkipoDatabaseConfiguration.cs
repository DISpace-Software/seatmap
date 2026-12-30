using Microsoft.Extensions.Options;
using Npgsql;
using SeatMap.Api.Services.Tenancy;

namespace SeatMap.Api.Services.Ekipo;

public sealed class EkipoDatabaseConfiguration(IConfiguration configuration, ICurrentTenant current, IOptions<TenantResolutionOptions> options, TenantDatabaseConnectionResolver restaurants)
{
    public static string EnvironmentKey(string tenantId) => "EKIPO_DATABASE_" + string.Concat(tenantId.ToUpperInvariant().Select(c => char.IsAsciiLetterOrDigit(c) ? c : '_'));
    public string? Find(TenantDefinition tenant)
    {
        var raw = string.IsNullOrWhiteSpace(tenant.EkipoConnectionStringKey) ? null : configuration.GetConnectionString(tenant.EkipoConnectionStringKey);
        raw ??= configuration[EnvironmentKey(tenant.Id)];
        return string.IsNullOrWhiteSpace(raw) ? null : TenantDatabaseConnectionResolver.ConvertPostgresUrl(raw);
    }
    public string Resolve()
    {
        if (!current.IsResolved) throw new InvalidOperationException("Resolve tenant before EKIPO database access.");
        var tenant = options.Value.Tenants.Single(x => x.IsActive && x.Id == current.TenantId);
        return Find(tenant) ?? throw new InvalidOperationException($"EKIPO is not enabled for this restaurant. Configure {EnvironmentKey(tenant.Id)}.");
    }
    public bool IsConfigured => current.IsResolved && options.Value.Tenants.Any(x => x.Id == current.TenantId && x.IsActive && Find(x) != null);
    public void ValidateIsolation()
    {
        static IEnumerable<string> Targets(string raw) {
            var c = new NpgsqlConnectionStringBuilder(raw);
            var database = string.IsNullOrEmpty(c.Database) ? c.Username : c.Database;
            // A failover connection can select any one of its listed hosts.
            foreach (var host in (c.Host ?? "").Split(',').Select(x => x.Trim().TrimEnd('.').ToLowerInvariant()).Distinct()) {
                if (string.IsNullOrWhiteSpace(host) || string.IsNullOrWhiteSpace(database)) throw new InvalidOperationException("EKIPO requires an explicit database host and name.");
                yield return System.Text.Json.JsonSerializer.Serialize(new { host, c.Port, database });
            }
        }
        var used = options.Value.Tenants.Where(x => x.IsActive).SelectMany(x => Targets(restaurants.ResolveFor(x))).ToHashSet(StringComparer.Ordinal);
        if (configuration.GetValue<bool>("Platform:Enabled"))
            used.UnionWith(Targets(SeatMap.Api.Platform.Data.PlatformDatabaseConfiguration.Resolve(configuration)));
        foreach (var tenant in options.Value.Tenants.Where(x => x.IsActive)) {
            var connection = Find(tenant);
            if (connection != null && Targets(connection).Any(target => !used.Add(target)))
                throw new InvalidOperationException($"EKIPO database for '{tenant.Id}' must be separate from every restaurant and EKIPO database.");
        }
    }
}
