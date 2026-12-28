import 'dart:typed_data';

/// Same size and format checks before upload and native document handoff.
/// Treat metadata from the file picker or workspace as a hint only.
abstract final class EkipoDocument {
  static const certificateLimit = 5 * 1024 * 1024;
  static const attachmentLimit = 2 * 1024 * 1024;
  static const _signatures = {
    'application/pdf': [37, 80, 68, 70, 45],
    'image/png': [137, 80, 78, 71, 13, 10, 26, 10],
    'image/jpeg': [255, 216, 255],
  };

  static String mime(Uint8List bytes) {
    if (bytes.length > certificateLimit || bytes.length < 5) {
      throw StateError('file');
    }
    for (final entry in _signatures.entries) {
      final signature = entry.value;
      if (bytes.length >= signature.length &&
          signature.asMap().entries.every((e) => bytes[e.key] == e.value)) {
        return entry.key;
      }
    }
    throw StateError('file');
  }
}
