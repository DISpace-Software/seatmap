import 'dart:io';
import 'dart:typed_data';

import 'package:path_provider/path_provider.dart';
import 'package:open_filex/open_filex.dart';

/// Private temporary export, never a public download. Previous exports are
/// removed before opening another certificate and the current file expires.
Future<void> openCertificate(Uint8List bytes, String mime) async {
  final folder = Directory(
    '${(await getTemporaryDirectory()).path}/ekipo-certificates',
  );
  if (await folder.exists()) await folder.delete(recursive: true);
  await folder.create();
  final file = File(
    '${folder.path}/certificate-${DateTime.now().microsecondsSinceEpoch}.${mime == 'application/pdf'
        ? 'pdf'
        : mime == 'image/png'
        ? 'png'
        : 'jpg'}',
  );
  await file.writeAsBytes(bytes, flush: true);
  final result = await OpenFilex.open(file.path, type: mime);
  if (result.type != ResultType.done) {
    await folder.delete(recursive: true);
    throw StateError('viewer');
  }
  Future<void>.delayed(const Duration(minutes: 5), () async {
    if (await file.exists()) await file.delete();
  });
}
