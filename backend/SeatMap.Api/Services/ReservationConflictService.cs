using SeatMap.Api.Data;
using SeatMap.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace SeatMap.Api.Services;

public sealed record TableConflict(int Id, string ReservedTime, List<string> TableIds)
{
    internal int[]? SameTimeIds { get; init; }
    internal bool Occupied { get; init; }
}

public class ReservationConflictService
{
    private const int TableBufferMinutes = 180;
    private readonly AppDbContext _db;

    public ReservationConflictService(AppDbContext db)
    {
        _db = db;
    }

    public static List<string> NormalizeTableIds(IEnumerable<string>? tableIds)
    {
        return (tableIds ?? Enumerable.Empty<string>())
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Select(id => id.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public static List<string> NormalizeTimes(IEnumerable<string>? times)
    {
        return (times ?? Enumerable.Empty<string>())
            .Where(time => !string.IsNullOrWhiteSpace(time))
            .Select(time => time.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public static object ToConflictResponse(TableConflict conflict)
    {
        if (conflict.Occupied)
            return new { code = "TABLE_OCCUPIED", message = "One or more selected tables are currently occupied.", conflict.TableIds };
        if (conflict.SameTimeIds is { } ids)
            return new
            {
                code = "SAME_TABLE_TIME", message = "Another reservation starts at this table at the same time.",
                conflict.ReservedTime, conflict.TableIds, conflictingReservationIds = ids
            };
        return new
        {
            message = "One or more selected tables are reserved less than three hours from this time.",
            conflict.ReservedTime,
            conflict.TableIds
        };
    }

    public static bool IsWithinHallBlock(string range, TimeOnly time)
    {
        foreach (var part in range.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var bounds = part.Split(" - ", StringSplitOptions.TrimEntries);
            if (!TimeOnly.TryParse(bounds[0], out var start)) continue;
            if (bounds.Length == 1) { if (time == start) return true; continue; }
            if (!TimeOnly.TryParse(bounds[1], out var end)) continue;
            if (start <= end ? time >= start && time <= end : time >= start || time <= end) return true;
        }
        return false;
    }

    private static List<TimeOnly> ExpandReservationTimes(string reservedTime)
    {
        var values = new List<TimeOnly>();

        foreach (var part in reservedTime.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            if (part.Contains(" - ", StringComparison.Ordinal))
            {
                var range = part.Split(" - ", StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                if (range.Length == 2 &&
                    TimeOnly.TryParse(range[0], out var start) &&
                    TimeOnly.TryParse(range[1], out var end))
                {
                    var startMinutes = start.Hour * 60 + start.Minute;
                    var endMinutes = end.Hour * 60 + end.Minute;
                    if (endMinutes < startMinutes)
                        endMinutes += 24 * 60;

                    for (var minute = startMinutes; minute <= endMinutes; minute += 60)
                    {
                        values.Add(TimeOnly.FromTimeSpan(TimeSpan.FromMinutes(minute % (24 * 60))));
                    }
                }

                continue;
            }

            if (TimeOnly.TryParse(part, out var time))
                values.Add(time);
        }

        return values;
    }

    public async Task<TableConflict?> FindWaitlistConflictAsync(DateOnly reservedDate, string reservedTime, List<string> tableIds, Guid? excludeWaitlistId = null)
    {
        var now = DateTime.UtcNow;
        var offers = await _db.WaitlistEntries.AsNoTracking().Where(x => x.Status == "offered" && x.Date == reservedDate && x.ExpiresAtUtc > now && x.Id != excludeWaitlistId).ToListAsync();
        foreach (var offer in offers)
        {
            var ids = System.Text.Json.JsonSerializer.Deserialize<List<string>>(offer.TableIdsJson) ?? [];
            if (ids.Any(id => tableIds.Contains(id, StringComparer.OrdinalIgnoreCase)) &&
                ExpandReservationTimes(reservedTime).Any(a => ExpandReservationTimes(offer.OfferTime ?? "").Any(b => Math.Min(Math.Abs((a-b).TotalMinutes), 1440-Math.Abs((a-b).TotalMinutes)) < TableBufferMinutes)))
                return new TableConflict(0, offer.OfferTime!, ids);
        }
        return null;
    }

    private async Task<List<Reservation>> CandidatesAsync(DateOnly reservedDate, List<string> tableIds,
        int? excludeReservationId, bool includeHallBlocks)
    {
        // Keep the exact configured ID as well as its case-folded form. Some
        // database collations do not uppercase Cyrillic suffixes such as 29а.
        var canonicalIds = tableIds.Concat(tableIds.Select(id => id.ToUpperInvariant())).Distinct(StringComparer.Ordinal).ToList();
        return await _db.Reservations
            .Include(x => x.Tables)
            .Where(x =>
                x.Status == "Approved" &&
                (includeHallBlocks || !(x.CreatedByAdmin && x.Phone == "admin" && x.GuestName == "Admin block")) &&
                x.ReservedDate == reservedDate &&
                (!excludeReservationId.HasValue || x.Id != excludeReservationId.Value) &&
                x.Tables.Any(t => canonicalIds.Contains(t.TableCode.ToUpper())))
            .ToListAsync();
    }

    // Only the authenticated staff write paths call this inside RestaurantWriteTransaction.
    // A public caller cannot opt out of the three-hour buffer by including confirmation IDs.
    internal async Task<TableConflict?> FindStaffConflictAsync(
        string tenantId, AdminPrincipal? actor, DateOnly date, string time, List<string> tableIds,
        int? excludeId = null, List<int>? confirmedReservationIds = null,
        bool keepExistingSlot = false, bool seating = false)
    {
        if (!tenantId.Equals("casa-di-fratelli", StringComparison.OrdinalIgnoreCase))
            return await FindTableConflictAsync(date, time, tableIds, excludeId, includeHallBlocks: false);

        var held = await FindWaitlistConflictAsync(date, time, tableIds);
        if (held != null) return held;

        var candidates = await CandidatesAsync(date, tableIds, excludeId, includeHallBlocks: false);
        List<string> SharedTables(IEnumerable<Reservation> bookings) => bookings
            .SelectMany(x => x.Tables).Select(t => t.TableCode)
            .Intersect(tableIds, StringComparer.OrdinalIgnoreCase).ToList();

        // A later booking is fine while a party is dining. Actually seating a second
        // party (including a move of an arrived party) still requires a free table.
        if (seating && candidates.FirstOrDefault(x => x.IsArrived && !x.IsNoShow) is { } occupied)
            return new TableConflict(occupied.Id, occupied.ReservedTime, SharedTables([occupied])) { Occupied = true };

        if (!AdminRoleAccess.TryNormalize(actor?.Role, out var role) ||
            role is not (AdminRoleAccess.Administrator or AdminRoleAccess.Owner or AdminRoleAccess.Developer))
            return FindBufferedConflict(candidates, time);

        if (keepExistingSlot) return null;
        var target = ExpandReservationTimes(time);
        var same = candidates.Where(x => ExpandReservationTimes(x.ReservedTime)
            .Any(start => target.Any(selected => selected.Hour == start.Hour && selected.Minute == start.Minute)))
            .OrderBy(x => x.Id).ToList();
        if (same.Count == 0) return null;
        var ids = same.Select(x => x.Id).ToArray();
        // Re-read and compare the entire set on retry. Another booking added while
        // the dialog was open must be shown to the operator too.
        if (confirmedReservationIds != null && ids.SequenceEqual(confirmedReservationIds.Order())) return null;
        return new TableConflict(ids[0], time, SharedTables(same)) { SameTimeIds = ids };
    }

    public async Task<TableConflict?> FindTableConflictAsync(
        DateOnly reservedDate,
        string reservedTime,
        List<string> tableIds,
        int? excludeReservationId = null,
        bool includeHallBlocks = true, Guid? excludeWaitlistId = null)
    {
        var candidates = await CandidatesAsync(reservedDate, tableIds, excludeReservationId, includeHallBlocks);
        var held = await FindWaitlistConflictAsync(reservedDate, reservedTime, tableIds, excludeWaitlistId);
        if (held != null) return held;
        return FindBufferedConflict(candidates, reservedTime);
    }

    private static TableConflict? FindBufferedConflict(List<Reservation> candidates, string reservedTime)
    {
        var targetTimes = ExpandReservationTimes(reservedTime);

        if (targetTimes.Count == 0)
        {
            var sameTimeConflict = candidates.FirstOrDefault(x => x.ReservedTime == reservedTime);
            return sameTimeConflict == null
                ? null
                : new TableConflict(
                    sameTimeConflict.Id,
                    sameTimeConflict.ReservedTime,
                    sameTimeConflict.Tables.Select(t => t.TableCode).ToList());
        }

        foreach (var candidate in candidates)
        {
            if (candidate.CreatedByAdmin && candidate.Phone == "admin" && candidate.GuestName == "Admin block")
            {
                if (targetTimes.Any(time => IsWithinHallBlock(candidate.ReservedTime, time)))
                    return new TableConflict(candidate.Id, candidate.ReservedTime, candidate.Tables.Select(t => t.TableCode).ToList());
                continue;
            }

            var candidateTimes = ExpandReservationTimes(candidate.ReservedTime);
            if (candidateTimes.Count == 0)
                continue;

            foreach (var candidateTime in candidateTimes)
            {
                foreach (var targetTime in targetTimes)
                {
                    var distance = Math.Abs((candidateTime - targetTime).TotalMinutes);
                    var minutes = Math.Min(distance, 24 * 60 - distance);
                    if (minutes < TableBufferMinutes)
                    {
                        return new TableConflict(
                            candidate.Id,
                            candidate.ReservedTime,
                            candidate.Tables.Select(t => t.TableCode).ToList());
                    }
                }
            }
        }

        return null;
    }
}
