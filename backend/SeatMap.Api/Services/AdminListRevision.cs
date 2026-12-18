using System.Data.Common;
using System.Security.Cryptography;
using System.Text;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;

namespace SeatMap.Api.Services;

// The lists are shared by live screens and all-time reports. Skip a read only
// when the client explicitly opts in; old clients still receive a bare array.
internal sealed record AdminListRevision(string Role, string? Revision, bool Unchanged)
{
    internal const string Header = "X-SeatMap-Live-Revision";

    // Read before the list, so a concurrent commit cannot silently advance
    // the marker past the snapshot. Stats may lag or reset; clients re-read
    // unconditionally on manual refresh, resume and at least every 30 seconds.
    public static async Task<AdminListRevision?> ReadAsync(
        AppDbContext db, HttpContext context, AdminPrincipal? admin, bool orders)
    {
        context.Response.Headers.CacheControl = "private, no-store";
        if (!context.Request.Headers.TryGetValue(Header, out var previous) || admin is null)
            return null;

        var role = AdminRoleAccess.Normalize(admin.Role);
        var revision = db.Database.IsNpgsql()
            ? await ReadPostgresAsync(db, context, admin.Id, role, orders)
            : null;
        return new(role, revision, revision != null && previous.ToString() == revision);
    }

    private static async Task<string?> ReadPostgresAsync(
        AppDbContext db, HttpContext context, int userId, string role, bool orders)
    {
        // Orders embed reservation data. Waiters lose visibility of a
        // reservation when another waiter claims an order for that table.
        var includeOrders = orders || role == AdminRoleAccess.Waiter;
        var includeProfiles = !orders && AdminRoleAccess.CanManageAdmins(role);
        try
        {
            var rows = await db.Database.SqlQuery<string>($"""
                SELECT concat_ws(':', current_database(), relid, n_tup_ins, n_tup_upd, n_tup_del) AS "Value"
                FROM pg_catalog.pg_stat_all_tables
                WHERE current_setting('track_counts') = 'on' AND NOT pg_is_in_recovery()
                  AND (relid IN (to_regclass('"Reservations"'), to_regclass('"ReservationTables"'))
                    OR ({includeOrders} AND relid = to_regclass('"DiningOrders"'))
                    OR ({includeProfiles} AND relid = to_regclass('"CustomerProfiles"'))
                    OR ({orders} AND relid = to_regclass('"DiningOrderItems"')))
                ORDER BY relid
                """).ToListAsync(context.RequestAborted);
            var expected = 2 + (includeOrders ? 1 : 0) + (orders ? 1 : 0) + (includeProfiles ? 1 : 0);
            if (rows.Count != expected) return null;

            // Do not transmit activity counters. A new role, user or dataset
            // must always get an authoritative snapshot.
            var value = $"{userId}:{role}:{orders}:{string.Join('|', rows)}";
            return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
        }
        catch (DbException) when (!context.RequestAborted.IsCancellationRequested)
        {
            // A restricted database role may lack permission for the view.
            // EF logs the failed command. The existing list read still runs.
            return null;
        }
    }

    public object Snapshot(object items) => new { Role, Revision, items };
}
