import 'dart:typed_data';

/// A local, unsent recording. It is not a delivered message until upload succeeds.
class VoiceDraft {
  const VoiceDraft({
    required this.bytes,
    required this.mimeType,
    required this.duration,
    required this.filename,
  });
  static const maxBytes = 2 * 1024 * 1024;
  static const maxDuration = Duration(seconds: 60);

  /// Mirrors the API cap before upload; the server remains authoritative.
  static void validate(Uint8List bytes, Duration duration) {
    if (bytes.isEmpty || bytes.length > maxBytes) {
      throw ArgumentError('Voice recording must contain 1–2097152 bytes');
    }
    if (duration <= Duration.zero || duration > maxDuration) {
      throw ArgumentError('Voice recording must be between 0 and 60 seconds');
    }
  }

  final Uint8List bytes;
  final String mimeType;
  final Duration duration;
  final String filename;
}
