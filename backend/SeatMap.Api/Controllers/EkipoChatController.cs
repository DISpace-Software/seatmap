using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Ekipo;
using System.Text.Json;

namespace SeatMap.Api.Controllers;
public sealed partial class EkipoController
{
    private TeamRoom? Visible(EkipoWorkspace s, string id) =>
        s.Rooms.FirstOrDefault(r => r.Id == id && r.Includes(Actor.Id, Actor.Role));
    private bool Mod(TeamRoom r) => r.Moderates(Actor.Id, Actor.Role);
    private bool Writable(TeamRoom r) => !r.Archived && (!r.Restricted || Mod(r));
    private bool CanPost(EkipoWorkspace s, string id) => Visible(s, id) is { } r && Writable(r)
        && (!r.Direct || db.AdminUsers.Count(u => u.IsActive && r.Members.Contains(u.Id)) == 2);
    private static bool ValidReply(EkipoWorkspace s, string id, string? reply) =>
        reply == null || s.Messages.Any(m => m.Room == id && m.Id == reply);
    private async Task<object> TeamSnapshot(EkipoWorkspace s)
    {
        var people = await db.AdminUsers.Where(u => u.IsActive).Select(u => new { u.Id, u.Name, u.Role }).ToArrayAsync();
        var byRoom = s.Messages.ToLookup(m => m.Room);
        var rooms = s.Rooms.Where(r => r.Includes(Actor.Id, Actor.Role)).Select(r =>
        {
            var users = people.Where(u => r.Includes(u.Id, u.Role)).Select(u => u.Id).ToArray();
            var history = byRoom[r.Id];
            var seen = r.Seen.GetValueOrDefault(Actor.Id);
            var recent = history.TakeLast(r.Id == "general" ? 500 : 100).ToArray();
            var refs = recent.Select(m => m.Reply).Append(r.Pin).OfType<string>().ToHashSet();
            return new
            {
                r.Id,
                r.Name,
                r.Icon,
                r.Photo,
                r.Revision,
                r.Direct,
                r.Everyone,
                r.Restricted,
                r.Archived,
                r.Pin,
                users,
                r.Members,
                r.Admins,
                r.Roles,
                mod = Mod(r),
                write = Writable(r) && (!r.Direct || users.Length == 2),
                muted = r.Muted.Contains(Actor.Id),
                unread = history.Count(m => m.AuthorId != Actor.Id && m.CreatedAt > seen),
                mentioned = history.Any(m => m.CreatedAt > seen && m.Mentions?.Contains(Actor.Id) == true),
                messages = r.Id == "general" ? Array.Empty<EkipoMessage>() : recent,
                references = history.Where(m => refs.Contains(m.Id) && !recent.Contains(m)).ToArray()
            };
        }).ToArray();
        return new { people, rooms, owner = Owner, roles = AdminRoleAccess.AllRoles };
    }

    public sealed record RoomInput(string Name, string Icon, int[] Members, string[] Roles, int[] Admins,
        bool Everyone, bool Restricted, string? Id = null, int Revision = 0, string? Photo = null);
    [HttpPost("chat/save"), RequestSizeLimit(400000)]
    public Task<IActionResult> SaveRoom(RoomInput input) => ChangeAsync(async s =>
    {
        if (!Owner) return StatusCode(403);
        var r = input.Id == null ? new TeamRoom() : Visible(s, input.Id);
        if (r == null || r.Direct) return NotFound();
        if (input.Id != null && r.Revision != input.Revision) return Conflict();
        if (string.IsNullOrWhiteSpace(input.Name) || input.Name.Length > 64 || string.IsNullOrWhiteSpace(input.Icon) || input.Icon.Length > 16 ||
            input.Roles.Any(x => !AdminRoleAccess.AllRoles.Contains(x)) || (r.Id is "general" or "news" && !input.Everyone)) return BadRequest();
        if (input.Photo != null && Decode(input.Photo, 196608) is not { MimeType: "image/png" or "image/jpeg" }) return BadRequest();
        var people = await db.AdminUsers.Where(u => u.IsActive).Select(u => new { u.Id, u.Role }).ToArrayAsync();
        if (input.Members.Except(people.Select(u => u.Id)).Any() ||
            input.Admins.Except(people.Where(u => input.Everyone || input.Roles.Contains(u.Role) || input.Members.Contains(u.Id)).Select(u => u.Id)).Any()) return BadRequest();
        r.Name = input.Name.Trim(); r.Icon = input.Icon; r.Photo = input.Photo; r.Everyone = input.Everyone;
        r.Restricted = input.Restricted; r.Members = input.Members.Distinct().ToArray();
        r.Roles = input.Roles.Distinct().ToArray(); r.Admins = input.Admins.Distinct().ToArray();
        if (input.Id == null) s.Rooms.Add(r); else r.Revision++;
        return null;
    });

    public sealed record ChatAction(string? Room = null, int? Peer = null, string? Message = null, bool Value = false, string? Emoji = null);
    [HttpPost("chat/action/{operation}")]
    public Task<IActionResult> ChatCommand(string operation, ChatAction input) => ChangeAsync(async s =>
    {
        if (operation == "direct")
        {
            if (input.Peer is not int peer || peer == Actor.Id || !await db.AdminUsers.AnyAsync(u => u.Id == peer && u.IsActive)) return BadRequest();
            if (!s.Rooms.Any(r => r.Direct && r.Members.Contains(peer) && r.Members.Contains(Actor.Id)))
                s.Rooms.Add(new() { Direct = true, Members = [Actor.Id, peer], Icon = "👤" });
            return null;
        }
        var r = Visible(s, input.Room ?? "");
        if (r == null) return NotFound();
        var m = s.Messages.FirstOrDefault(m => m.Room == r.Id && m.Id == input.Message);
        switch (operation)
        {
            case "mute":
                if (input.Value) r.Muted.Add(Actor.Id); else r.Muted.Remove(Actor.Id);
                break;
            case "read":
                if (m == null) return NotFound();
                if (m.CreatedAt > r.Seen.GetValueOrDefault(Actor.Id)) r.Seen[Actor.Id] = m.CreatedAt;
                break;
            case "react":
                if (m == null || r.Archived || input.Emoji is not ("" or "👍" or "❤️" or "😂" or "✅" or "👏" or "🔥")) return BadRequest();
                var reactions = m.Reactions ?? [];
                if (input.Emoji == "") reactions.Remove(Actor.Id); else reactions[Actor.Id] = input.Emoji;
                s.Messages[s.Messages.IndexOf(m)] = m with { Reactions = reactions };
                break;
            case "pin" when Mod(r) && !r.Archived:
                if (input.Message != null && m == null) return BadRequest();
                r.Pin = input.Message; break;
            case "archive" when Mod(r) && r.Id is not ("general" or "news"):
                r.Archived = input.Value; r.Revision++; break;
            case "restrict" when Mod(r):
                r.Restricted = input.Value; r.Revision++; break;
            case "delete" when Owner && !r.Direct && r.Id is not ("general" or "news"):
                foreach (var message in s.Messages.Where(m => m.Room == r.Id)) RemoveMedia(message);
                s.Messages.RemoveAll(m => m.Room == r.Id); s.Rooms.Remove(r); break;
            default: return StatusCode(403);
        }
        return null;
    });

    private void RemoveMedia(EkipoMessage m)
    {
        if (!m.Voice && m.Attachment == null) return;
        var key = (m.Voice ? "ekipo.voice." : "ekipo.chatfile.") + m.Id;
        var media = store.Documents.SingleOrDefault(x => x.Key == key);
        if (media != null) store.Documents.Remove(media);
    }
    private static VoiceData? Decode(string? data, int limit)
    {
        if (string.IsNullOrEmpty(data) || data.Length > limit * 2) return null;
        byte[] bytes;
        try { bytes = Convert.FromBase64String(data); } catch (FormatException) { return null; }
        if (bytes.Length > limit || bytes.Length < 5) return null;
        var mime = bytes.AsSpan().StartsWith("%PDF-"u8) ? "application/pdf" :
            bytes.AsSpan().StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) ? "image/png" :
            bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255 ? "image/jpeg" : null;
        return mime == null ? null : new(mime, data);
    }

    [HttpPost("messages"), RequestSizeLimit(3100000)]
    public Task<IActionResult> Message(MessageInput input) => ChangeAsync(async s =>
    {
        var room = input.Room ?? "general";
        if (!CanPost(s, room)) return NotFound();
        if ((string.IsNullOrWhiteSpace(input.Text) && input.TaskId == null && input.File == null) || (input.Text?.Length ?? 0) > 4000 ||
            !ValidReply(s, room, input.Reply) || input.TaskId != null && !s.Tasks.Any(t => t.Id == input.TaskId)) return BadRequest(new { message = "Invalid message or reference." });
        if (input.Mentions is { Length: > 0 } mentions)
        {
            var r = Visible(s, room)!;
            var users = await db.AdminUsers.Where(u => u.IsActive).Select(u => new { u.Id, u.Role, u.Name }).ToArrayAsync();
            if (mentions.Except(users.Where(u => r.Includes(u.Id, u.Role) && (input.Text ?? "").Contains("@" + u.Name)).Select(u => u.Id)).Any()) return BadRequest();
        }
        var id = Guid.NewGuid().ToString();
        EkipoTaskFile? attachment = null;
        if (input.File is { } f)
        {
            var file = Decode(f.Base64, 2097152);
            if (file == null || string.IsNullOrWhiteSpace(f.Name) || f.Name.Length > 180 || f.Name.Any(char.IsControl)) return BadRequest();
            if (s.Messages.Count(m => m.Attachment != null) >= 300) return Conflict();
            var stem = Path.GetFileNameWithoutExtension(f.Name.Replace('\\', '/'));
            var ext = file.MimeType switch { "application/pdf" => ".pdf", "image/png" => ".png", _ => ".jpg" };
            attachment = new(id, stem + ext, file.MimeType, Convert.FromBase64String(file.Base64).Length);
            store.Documents.Add(new AppSetting { Key = "ekipo.chatfile." + id, Value = JsonSerializer.Serialize(file, Json), UpdatedAtUtc = DateTime.UtcNow });
        }
        s.Messages.Add(new(id, (input.Text ?? "").Trim(), Actor.Name, Actor.Id, DateTime.UtcNow, input.TaskId,
            Room: room, Reply: input.Reply, Mentions: input.Mentions?.Distinct().ToArray(), Attachment: attachment));
        return null;
    });
    [HttpGet("chat/files/{id}")]
    public async Task<IActionResult> ChatFile(string id)
    {
        if (!ValidIdentity) return Unauthorized();
        var s = await Read();
        var m = s.Messages.FirstOrDefault(x => x.Id == id && Visible(s, x.Room) != null);
        if (m?.Attachment == null) return NotFound();
        var raw = await store.Documents.Where(x => x.Key == "ekipo.chatfile." + id).Select(x => x.Value).FirstOrDefaultAsync();
        if (raw == null) return NotFound();
        var file = JsonSerializer.Deserialize<VoiceData>(raw, Json)!;
        Response.Headers.CacheControl = "private, no-store";
        Response.Headers["X-Content-Type-Options"] = "nosniff";
        return File(Convert.FromBase64String(file.Base64), file.MimeType, m.Attachment.Name);
    }
}
