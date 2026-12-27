using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;
using SeatMap.Api.Models;

namespace SeatMap.Api.Services.Customers;

/// <summary>A per-restaurant index. Conflicting or shared contact details never pick an arbitrary profile.</summary>
public sealed class CustomerIdentity
{
    private readonly HashSet<int> _ids = [];
    // A null value means the key is shared, as distinct from a missing key.
    private readonly Dictionary<string, int?> _phones = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int?> _emails = new(StringComparer.Ordinal);

    public CustomerIdentity(IEnumerable<CustomerProfile> profiles)
    {
        foreach (var profile in profiles)
        {
            _ids.Add(profile.Id);
            Add(_phones, NormalizePhone(profile.Phone), profile.Id);
            Add(_emails, NormalizeEmail(profile.Email), profile.Id);
        }
    }

    public static async Task<CustomerIdentity> LoadAsync(AppDbContext db, CancellationToken ct = default) =>
        new(await db.CustomerProfiles.AsNoTracking().Select(x => new CustomerProfile
        {
            Id = x.Id, Phone = x.Phone, Email = x.Email
        }).ToListAsync(ct));

    public static string NormalizeEmail(string? email)
    {
        var key = email?.Trim().ToLowerInvariant() ?? "";
        var at = key.IndexOf('@');
        return at > 0 && at < key.Length - 1 && key.LastIndexOf('@') == at && !key.Any(char.IsWhiteSpace)
            ? key : "";
    }

    public static string NormalizePhone(string? phone)
    {
        if (string.IsNullOrWhiteSpace(phone) || phone.Any(char.IsLetter)) return "";
        var digits = new string(phone.Where(char.IsAsciiDigit).ToArray());
        if (digits.StartsWith("00", StringComparison.Ordinal)) digits = digits[2..];
        if (digits.Length is < 6 or > 15 || digits.All(c => c == '0')) return "";
        // Match Bulgarian local and international spelling without matching
        // arbitrary foreign numbers by their last few digits.
        if (digits.StartsWith("3590", StringComparison.Ordinal) && digits.Length is 12 or 13)
            return digits[3..];
        if (digits.StartsWith("359", StringComparison.Ordinal) && digits.Length is 11 or 12)
            return "0" + digits[3..];
        return digits;
    }

    public static bool IsGuestChange(Reservation row, string name, string? phone, string? email)
    {
        if (string.Equals(row.GuestName.Trim(), name.Trim(), StringComparison.OrdinalIgnoreCase)) return false;
        var currentPhone = NormalizePhone(row.Phone);
        var currentEmail = NormalizeEmail(row.Email);
        var samePhone = currentPhone == NormalizePhone(phone);
        var sameEmail = currentEmail == NormalizeEmail(email);
        // A spelling correction, or retaining a reliable contact, keeps the
        // existing booking identity. Empty placeholders are not shared contacts.
        return !(samePhone && sameEmail || samePhone && currentPhone.Length > 0 ||
            sameEmail && currentEmail.Length > 0);
    }

    private static void Add(Dictionary<string, int?> index, string key, int id)
    {
        if (key.Length == 0) return;
        if (!index.TryAdd(key, id) && index[key] != id) index[key] = null;
    }

    private (int? Id, bool Ambiguous) Match(string? phone, string? email)
    {
        var byPhone = _phones.TryGetValue(NormalizePhone(phone), out var phoneId);
        var byEmail = _emails.TryGetValue(NormalizeEmail(email), out var emailId);
        if ((byPhone && !phoneId.HasValue) || (byEmail && !emailId.HasValue) ||
            (byPhone && byEmail && phoneId != emailId))
            return (null, true);
        return (phoneId ?? emailId, false);
    }

    public bool IsAmbiguous(string? phone, string? email) => Match(phone, email).Ambiguous;

    public int? Resolve(string? phone, string? email, int? customerProfileId = null)
    {
        // The absence of an explicitly linked profile means it was deleted.
        // Never let a newly added profile inherit its history by contact.
        if (customerProfileId is int id) return _ids.Contains(id) ? id : null;
        return Match(phone, email).Id;
    }
}
