using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services.Tenancy;

namespace SeatMap.Api.Services.Ekipo.Calendar;

public sealed class GoogleCalendarLink
{
    public string? RefreshToken { get; set; }
    public string? CalendarId { get; set; }
    public Dictionary<string, string> Events { get; set; } = [];
    public DateTime? LastSyncedAt { get; set; }
    public string Status { get; set; } = "disconnected";
    public string? PendingHash { get; set; }
    public string? Verifier { get; set; }
    public string? CookieHash { get; set; }
    public DateTime? ExpiresAt { get; set; }
}

public sealed class GoogleCalendarSync(EkipoDbContext db, AppDbContext identities, ICurrentTenant tenant,
    IConfiguration config, IHttpClientFactory clients)
{
    public const string Scope = "https://www.googleapis.com/auth/calendar.app.created";
    public bool Configured => !string.IsNullOrWhiteSpace(config["GoogleCalendar:ClientId"]) &&
        !string.IsNullOrWhiteSpace(config["GoogleCalendar:ClientSecret"]) &&
        Uri.TryCreate(config["GoogleCalendar:PublicApiUrl"], UriKind.Absolute, out var u) && u.Scheme == "https" &&
        ValidKey(config["GoogleCalendar:EncryptionKey"]);
    private static bool ValidKey(string? value) { try { return Convert.FromBase64String(value ?? "").Length == 32; } catch { return false; } }
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private string Key(int id) => $"google.calendar.{id}";
    public string Callback => config["GoogleCalendar:PublicApiUrl"]!.TrimEnd('/') + "/api/ekipo/google/callback/" + Uri.EscapeDataString(tenant.TenantId);
    public string AuthorizeUrl(string ticket) => config["GoogleCalendar:PublicApiUrl"]!.TrimEnd('/') + "/api/ekipo/google/authorize/" + Uri.EscapeDataString(tenant.TenantId) + "?ticket=" + Uri.EscapeDataString(ticket);
    public static string RandomToken() => Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
    public static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    public static bool Matches(string? expected, string value) => expected != null && CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(expected), Encoding.UTF8.GetBytes(Hash(value)));
    public static int TicketUser(string ticket) => int.TryParse(ticket.Split('.')[0], out var id) && id > 0 ? id : 0;
    public async Task<GoogleCalendarLink> Read(int id) => JsonSerializer.Deserialize<GoogleCalendarLink>(await db.Documents.Where(x => x.Key == Key(id)).Select(x => x.Value).FirstOrDefaultAsync() ?? "{}", Json)!;
    public async Task Save(int id, GoogleCalendarLink link)
    {
        var row = await db.Documents.SingleOrDefaultAsync(x => x.Key == Key(id));
        if (row == null) { row = new AppSetting { Key = Key(id) }; db.Documents.Add(row); }
        row.Value = JsonSerializer.Serialize(link, Json); await db.SaveChangesAsync();
    }
    public async Task<Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction> Lock()
    {
        var tx = await db.Database.BeginTransactionAsync();
        if (db.Database.IsNpgsql()) await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(7346281903)");
        return tx;
    }
    private string Seal(int user, string value)
    {
        var nonce = RandomNumberGenerator.GetBytes(12); var plain = Encoding.UTF8.GetBytes(value); var cipher = new byte[plain.Length]; var tag = new byte[16];
        using var aes = new AesGcm(Convert.FromBase64String(config["GoogleCalendar:EncryptionKey"]!), 16);
        aes.Encrypt(nonce, plain, cipher, tag, Encoding.UTF8.GetBytes(tenant.TenantId + ":" + user));
        return Convert.ToBase64String(nonce.Concat(tag).Concat(cipher).ToArray());
    }
    private string Open(int user, string value)
    {
        var bytes = Convert.FromBase64String(value); var plain = new byte[bytes.Length - 28];
        using var aes = new AesGcm(Convert.FromBase64String(config["GoogleCalendar:EncryptionKey"]!), 16);
        aes.Decrypt(bytes.AsSpan(0,12), bytes.AsSpan(28), bytes.AsSpan(12,16), plain, Encoding.UTF8.GetBytes(tenant.TenantId + ":" + user));
        return Encoding.UTF8.GetString(plain);
    }
    public async Task<string> Start(int user)
    {
        await using var tx = await Lock(); var link = await Read(user);
        var ticket = user + "." + RandomToken(); link.PendingHash = Hash(ticket); link.ExpiresAt = DateTime.UtcNow.AddMinutes(10);
        link.Verifier = Seal(user, RandomToken()); link.CookieHash = null;
        await Save(user, link); await tx.CommitAsync(); return AuthorizeUrl(ticket);
    }
    public async Task<(string Url, string Cookie)?> Authorize(string ticket)
    {
        var user = TicketUser(ticket); if (user == 0) return null;
        await using var tx = await Lock(); var link = await Read(user);
        if (link.ExpiresAt < DateTime.UtcNow || link.ExpiresAt == null || !Matches(link.PendingHash, ticket) || link.CookieHash != null) return null;
        var cookie = RandomToken(); link.CookieHash = Hash(cookie);
        var challenge = Convert.ToBase64String(SHA256.HashData(Encoding.UTF8.GetBytes(Open(user, link.Verifier!)))).TrimEnd('=').Replace('+','-').Replace('/','_');
        var parameters = new Dictionary<string,string> { ["client_id"] = config["GoogleCalendar:ClientId"]!, ["redirect_uri"] = Callback,
            ["response_type"] = "code", ["scope"] = Scope, ["access_type"] = "offline", ["prompt"] = "consent", ["state"] = ticket,
            ["code_challenge"] = challenge, ["code_challenge_method"] = "S256" };
        await Save(user, link); await tx.CommitAsync();
        return ("https://accounts.google.com/o/oauth2/v2/auth?" + string.Join("&", parameters.Select(p => Uri.EscapeDataString(p.Key) + "=" + Uri.EscapeDataString(p.Value))), cookie);
    }
    private async Task<JsonElement> Token(Dictionary<string,string> fields)
    {
        fields["client_id"] = config["GoogleCalendar:ClientId"]!; fields["client_secret"] = config["GoogleCalendar:ClientSecret"]!;
        using var response = await clients.CreateClient("GoogleCalendar").PostAsync("https://oauth2.googleapis.com/token", new FormUrlEncodedContent(fields));
        if (!response.IsSuccessStatusCode) throw new GoogleCalendarException(response.StatusCode == HttpStatusCode.BadRequest ? "reconnect" : "retry");
        return JsonSerializer.Deserialize<JsonElement>(await response.Content.ReadAsStringAsync());
    }
    public async Task<bool> Complete(string state, string cookie, string? code)
    {
        var user = TicketUser(state); if (user == 0) return false;
        await using var tx = await Lock(); var link = await Read(user);
        if (link.ExpiresAt == null || link.ExpiresAt < DateTime.UtcNow || !Matches(link.PendingHash, state) || !Matches(link.CookieHash, cookie)) return false;
        var verifier = Open(user, link.Verifier!); link.PendingHash = link.CookieHash = link.Verifier = null; link.ExpiresAt = null;
        await Save(user, link); // Keep the lock through exchange: disconnect cannot be overwritten by a late callback.
        if (string.IsNullOrWhiteSpace(code) || !await identities.AdminUsers.AnyAsync(x => x.Id == user && x.IsActive)) { await tx.CommitAsync(); return false; }
        JsonElement token;
        try { token = await Token(new() { ["code"] = code, ["code_verifier"] = verifier, ["redirect_uri"] = Callback, ["grant_type"] = "authorization_code" }); }
        catch (Exception e) when (e is GoogleCalendarException or HttpRequestException or TaskCanceledException or JsonException) { await tx.CommitAsync(); return false; }
        if (token.ValueKind != JsonValueKind.Object || !token.TryGetProperty("refresh_token", out var refresh) ||
            refresh.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(refresh.GetString()) ||
            !token.TryGetProperty("scope", out var granted) || granted.ValueKind != JsonValueKind.String ||
            !granted.GetString()!.Split(' ').Contains(Scope)) { await tx.CommitAsync(); return false; }

        link.RefreshToken = Seal(user, refresh.GetString()!); link.CalendarId = null; link.Events.Clear(); link.LastSyncedAt = null; link.Status = "connected";
        await Save(user, link); await tx.CommitAsync(); return true;
    }
    private async Task<HttpResponseMessage> Google(string token, HttpMethod method, string path, object? body = null)
    {
        using var request = new HttpRequestMessage(method, "https://www.googleapis.com/calendar/v3/" + path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (body != null) request.Content = JsonContent.Create(body);
        var result = await clients.CreateClient("GoogleCalendar").SendAsync(request);
        return result;
    }
    private static string RequiredString(JsonElement body, string field)
    {
        if (body.ValueKind != JsonValueKind.Object || !body.TryGetProperty(field, out var value) ||
            value.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(value.GetString()))
            throw new GoogleCalendarException("retry");
        return value.GetString()!;
    }

    public async Task Sync(int user)
    {
        await using var tx = await Lock(); var link = await Read(user);
        if (link.RefreshToken == null && link.PendingHash == null) return;
        // A revoked grant may still have a stored credential or a pending browser
        // handoff. Clear both when this employee is no longer active.
        if (!await identities.AdminUsers.AnyAsync(x => x.Id == user && x.IsActive)) {
            await Save(user, new GoogleCalendarLink());
            await tx.CommitAsync();
            return;
        }
        if (link.RefreshToken == null || link.Status == "reconnect") return;
        try {
            var token = await Token(new() { ["refresh_token"] = Open(user, link.RefreshToken), ["grant_type"] = "refresh_token" });
            var access = RequiredString(token, "access_token");
            if (link.CalendarId == null) {
                using var created = await Google(access, HttpMethod.Post, "calendars", new { summary = "EKIPO · " + tenant.TenantName, timeZone = "Europe/Sofia" });
                if (!created.IsSuccessStatusCode) throw new GoogleCalendarException("retry");
                link.CalendarId = RequiredString(await created.Content.ReadFromJsonAsync<JsonElement>(), "id");
                await Save(user, link); // Preserve calendar ID before event writes.
            }
            var workspace = JsonSerializer.Deserialize<EkipoWorkspace>(await db.Documents.Where(x=>x.Key == "ekipo.workspace.v1").Select(x=>x.Value).FirstOrDefaultAsync() ?? "{}", Json)!;
            var desired = CalendarProjection.Build(workspace, user, tenant.TenantName);
            var prefix = "calendars/" + Uri.EscapeDataString(link.CalendarId!) + "/events";
            foreach (var e in desired) {
                var hash = Hash(JsonSerializer.Serialize(e.Body, Json));
                if (link.Events.GetValueOrDefault(e.Id) == hash) continue;
                using var put = await Google(access, HttpMethod.Put, prefix + "/" + e.Id, e.Body);
                if (put.StatusCode == HttpStatusCode.NotFound) {
                    var data = JsonSerializer.Deserialize<Dictionary<string,JsonElement>>(JsonSerializer.Serialize(e.Body,Json))!;
                    data["id"] = JsonSerializer.SerializeToElement(e.Id);
                    using var insert = await Google(access,HttpMethod.Post,prefix,data);
                    if (insert.StatusCode == HttpStatusCode.Conflict) {
                        using var retry = await Google(access,HttpMethod.Put,prefix+"/"+e.Id,e.Body);
                        if (!retry.IsSuccessStatusCode) throw new GoogleCalendarException("retry");
                    } else if (!insert.IsSuccessStatusCode) throw new GoogleCalendarException("retry");
                } else if (!put.IsSuccessStatusCode) throw new GoogleCalendarException(put.StatusCode == HttpStatusCode.Unauthorized ? "reconnect" : "retry");
                link.Events[e.Id] = hash;
            }
            var keep = desired.Select(x=>x.Id).ToHashSet();
            foreach (var id in link.Events.Keys.Where(x=>!keep.Contains(x)).ToArray()) {
                using var deleted = await Google(access,HttpMethod.Delete,prefix+"/"+id);
                if (!deleted.IsSuccessStatusCode && deleted.StatusCode is not HttpStatusCode.NotFound and not HttpStatusCode.Gone) throw new GoogleCalendarException("retry");
                link.Events.Remove(id);
            }
            link.Status = "connected"; link.LastSyncedAt = DateTime.UtcNow;
        } catch (GoogleCalendarException e) { link.Status = e.Code; }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or CryptographicException or JsonException) { link.Status = "retry"; }
        await Save(user, link); await tx.CommitAsync();
    }
    public async Task Disconnect(int user)
    {
        await using var tx = await Lock(); var link = await Read(user);
        // Stop locally first; existing personal calendar remains in Google, as stated in UI.
        var token = link.RefreshToken; link.RefreshToken = null; link.PendingHash = link.CookieHash = link.Verifier = null; link.Status = "disconnected";
        await Save(user, link); await tx.CommitAsync();
        if (token != null) { try { using var result = await clients.CreateClient("GoogleCalendar").PostAsync("https://oauth2.googleapis.com/revoke", new FormUrlEncodedContent(new Dictionary<string,string>{{"token",Open(user,token)}})); } catch (Exception e) when (e is HttpRequestException or TaskCanceledException or CryptographicException) { } }
    }
    public async Task<int[]> LinkedUsers() => (await db.Documents.Where(x=>x.Key.StartsWith("google.calendar.")).Select(x=>x.Key).ToListAsync()).Select(x=>int.Parse(x.Split('.').Last())).ToArray();
}
public sealed class GoogleCalendarException(string code) : Exception("Google Calendar request failed") { public string Code { get; } = code; }
