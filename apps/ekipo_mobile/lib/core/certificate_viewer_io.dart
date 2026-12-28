import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';

import 'document.dart';

int _generation = 0;
Future<void>? _cleaning;
final _recording = RegExp(r'^ekipo-[0-9]{16}\.m4a$');

/// Called on launch and session end. Never export a file if its originating
/// session has ended while the OS was resolving the cache directory.
Future<void> clearPrivatePreviews() {
  _generation++;
  return _cleaning = _sweep();
}

Future<void> _sweep() async {
  try {
    final cache = await getTemporaryDirectory();
    await _remove(Directory('${cache.path}/ekipo-certificates'));
    // A force-quit during recording can leave a voice draft in the cache root.
    await for (final entity in cache.list(followLinks: false)) {
      if (entity is File && _recording.hasMatch(entity.uri.pathSegments.last)) {
        await _remove(entity);
      }
    }
  } catch (_) {
    // Cleanup is best effort. An inaccessible cache must never prevent logout.
  }
}

Future<void> _remove(FileSystemEntity entity) async {
  try {
    await entity.delete(recursive: entity is Directory);
  } on FileSystemException {
    // Already removed, or still in use by the platform viewer. Retry on launch.
  }
}

Future<void> openCertificate(Uint8List bytes, String mime) async {
  if (EkipoDocument.mime(bytes) != mime) throw StateError('file');
  final generation = ++_generation;
  await _cleaning;
  final cache = await getTemporaryDirectory();
  if (generation != _generation) return;
  final folder = Directory('${cache.path}/ekipo-certificates');
  if (await folder.exists()) await folder.delete(recursive: true);
  await folder.create();
  final extension = switch (mime) {
    'application/pdf' => 'pdf',
    'image/png' => 'png',
    _ => 'jpg',
  };
  final file = File(
    '${folder.path}/certificate-${DateTime.now().microsecondsSinceEpoch}.$extension',
  );
  try {
    if (generation != _generation) return;
    await file.writeAsBytes(bytes, flush: true);
    if (generation != _generation) return;
    final result = await OpenFilex.open(file.path, type: mime);
    if (result.type != ResultType.done) throw StateError('viewer');
    unawaited(
      Future<void>.delayed(const Duration(minutes: 5), () => _remove(file)),
    );
  } catch (_) {
    await _remove(file);
    rethrow;
  } finally {
    if (generation != _generation) await _remove(file);
  }
}
