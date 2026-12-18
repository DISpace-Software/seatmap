using System.Buffers.Binary;

namespace SeatMap.Api.Application.Pickup;

internal static class LunchPhoto
{
    private const string Prefix = "data:image/jpeg;base64,";
    private const int MaxBytes = 1024 * 1024;
    private const int MaxEncoded = (MaxBytes + 2) / 3 * 4;

    internal static bool IsValid(string? photo)
    {
        if (photo == null || !photo.StartsWith(Prefix, StringComparison.Ordinal)) return false;
        var encoded = photo.AsSpan(Prefix.Length);
        if (encoded.Length is 0 or > MaxEncoded || encoded.Length % 4 != 0 || encoded.ContainsAny(" \t\r\n"))
            return false;
        var bytes = new byte[encoded.Length / 4 * 3];
        return Convert.TryFromBase64Chars(encoded, bytes, out var length) && length <= MaxBytes &&
            HasJpegFrame(bytes.AsSpan(0, length));
    }

    // Check segment lengths and require a frame and a scan. A MIME label or SOI alone
    // isn't sufficient. No image decoder or remote resource is invoked by the server.
    private static bool HasJpegFrame(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < 4 || bytes[0] != 0xff || bytes[1] != 0xd8 ||
            bytes[^2] != 0xff || bytes[^1] != 0xd9) return false;

        var frame = false;
        var segments = bytes[2..^2];
        while (segments.Length >= 4 && segments[0] == 0xff)
        {
            if (segments[1] == 0xff) { segments = segments[1..]; continue; }
            var marker = segments[1];
            var size = BinaryPrimitives.ReadUInt16BigEndian(segments[2..]);
            if (size < 2 || size + 2 > segments.Length) return false;
            if (marker is 0xc0 or 0xc1 or 0xc2)
            {
                if (size < 11 || BinaryPrimitives.ReadUInt16BigEndian(segments[5..]) == 0 ||
                    BinaryPrimitives.ReadUInt16BigEndian(segments[7..]) == 0) return false;
                frame = true;
            }
            if (marker == 0xda) return frame && size >= 8 && size + 2 < segments.Length;
            segments = segments[(size + 2)..];
        }
        return false;
    }
}
