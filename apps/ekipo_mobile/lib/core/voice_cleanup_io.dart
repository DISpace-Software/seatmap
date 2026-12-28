import 'dart:io';

Future<void> deleteVoiceTemporaryFile(String path) async {
  try {
    final file = File(path);
    if (await file.exists()) await file.delete();
  } on FileSystemException {
    // Best-effort cleanup: the OS also reclaims temporary cache files.
  }
}
