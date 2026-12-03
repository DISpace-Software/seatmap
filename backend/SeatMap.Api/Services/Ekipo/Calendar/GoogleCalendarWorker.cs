using Microsoft.Extensions.Options;
using SeatMap.Api.Services.Tenancy;
namespace SeatMap.Api.Services.Ekipo.Calendar;

// Durable source is the current workspace, not a transient notification. Failed
// event writes are reconciled on the next pass, even across a process restart.
public sealed class GoogleCalendarWorker(IServiceScopeFactory scopes, IOptions<TenantResolutionOptions> options,
    ILogger<GoogleCalendarWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested) {
            foreach (var tenant in options.Value.Tenants.Where(x=>x.IsActive)) {
                try {
                    using var scope = scopes.CreateScope();
                    scope.ServiceProvider.GetRequiredService<CurrentTenant>().Resolve(tenant);
                    if (!scope.ServiceProvider.GetRequiredService<EkipoDatabaseConfiguration>().IsConfigured) continue;
                    var sync = scope.ServiceProvider.GetRequiredService<GoogleCalendarSync>();
                    if (!sync.Configured) continue;
                    foreach (var user in await sync.LinkedUsers()) { stoppingToken.ThrowIfCancellationRequested(); await sync.Sync(user); }
                } catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
                catch { logger.LogWarning("Google Calendar reconciliation deferred for tenant {TenantId}", tenant.Id); }
            }
            try { await Task.Delay(TimeSpan.FromMinutes(5), stoppingToken); } catch (OperationCanceledException) { return; }
        }
    }
}
