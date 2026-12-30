using System.Security.Cryptography;
using System.Text;
using SeatMap.Api.Services.Tenancy;

namespace SeatMap.Api.Services.Ekipo;

/// Each configured restaurant gets an independent, bounded failure budget.
/// A proxy, shared Wi-Fi or changing client IP never changes the account key.
/// Counters are local to this process and are intentionally not persisted.
public sealed class EkipoLoginLimiter(TimeProvider clock)
{
    public const int Limit = 8;
    public const int CapacityPerTenant = 1024;
    private static readonly TimeSpan Window = TimeSpan.FromMinutes(5);
    private readonly byte[] _secret = RandomNumberGenerator.GetBytes(32);
    private readonly Dictionary<string, Budget> _tenants = new(StringComparer.OrdinalIgnoreCase);

    private sealed class Budget
    {
        public readonly Dictionary<Guid, LinkedListNode<Counter>> Accounts = new();
        public readonly LinkedList<Counter> ByStart = new();

        public void Remove(LinkedListNode<Counter> entry)
        {
            Accounts.Remove(entry.Value.Key);
            ByStart.Remove(entry);
        }
    }

    private sealed class Counter(Guid key, long started)
    {
        public readonly Guid Key = key;
        public readonly long Started = started;
        public int Used;
    }

    public sealed class Attempt : IDisposable
    {
        private Action? _release;
        public int RetryAfterSeconds { get; }
        internal Attempt(int retryAfterSeconds, Action? release = null)
        {
            RetryAfterSeconds = retryAfterSeconds;
            _release = release;
        }

        // Reserve before database work. Only a definitive invalid login spends
        // the permit. Success, cancellation and infrastructure errors refund it.
        public void InvalidCredentials() => _release = null;
        public void Dispose() => Interlocked.Exchange(ref _release, null)?.Invoke();
    }

    public Attempt Begin(ICurrentTenant tenant, string email)
    {
        if (!tenant.IsResolved) throw new InvalidOperationException("Resolved restaurant required.");
        var digest = HMACSHA256.HashData(_secret, Encoding.UTF8.GetBytes(AdminAuthService.NormalizeEmail(email)));
        var key = new Guid(digest.AsSpan(0, 16));

        // The outer key comes only from the finite, resolved restaurant
        // configuration. Neither request headers nor addresses become keys.
        lock (_tenants)
        {
            if (!_tenants.TryGetValue(tenant.TenantId, out var budget))
                _tenants.Add(tenant.TenantId, budget = new Budget());
            var now = clock.GetTimestamp();
            TimeSpan Remaining(LinkedListNode<Counter> item) =>
                Window - clock.GetElapsedTime(item.Value.Started, now);
            Attempt Denied(LinkedListNode<Counter> item) =>
                new(Math.Max(1, (int)Math.Ceiling(Remaining(item).TotalSeconds)));

            while (budget.ByStart.First is { } oldest && Remaining(oldest) <= TimeSpan.Zero)
                budget.Remove(oldest);

            if (!budget.Accounts.TryGetValue(key, out var entry))
            {
                if (budget.Accounts.Count >= CapacityPerTenant) return Denied(budget.ByStart.First!);
                entry = budget.ByStart.AddLast(new Counter(key, now));
                budget.Accounts.Add(key, entry);
            }
            if (entry.Value.Used >= Limit) return Denied(entry);
            entry.Value.Used++;
            return new Attempt(0, () => Release(budget, entry));
        }
    }

    private void Release(Budget budget, LinkedListNode<Counter> entry)
    {
        lock (_tenants)
        {
            // An older request may finish after the window rolled over.
            if (entry.List != null && --entry.Value.Used == 0) budget.Remove(entry);
        }
    }
}
