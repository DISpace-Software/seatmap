@TestOn('vm')
library;

import 'dart:io';

import 'package:ekipo_mobile/core/certificate_viewer.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final messenger =
      TestWidgetsFlutterBinding.ensureInitialized().defaultBinaryMessenger;
  const provider = MethodChannel('plugins.flutter.io/path_provider');

  test(
    'logout removes only EKIPO private previews and orphaned voice recordings',
    () async {
      final cache = await Directory.systemTemp.createTemp('ekipo-preview-test');
      messenger.setMockMethodCallHandler(provider, (_) async => cache.path);
      addTearDown(() async {
        messenger.setMockMethodCallHandler(provider, null);
        await cache.delete(recursive: true);
      });
      final docs = await Directory('${cache.path}/ekipo-certificates').create();
      await File('${docs.path}/certificate-1.pdf').writeAsString('private');
      final voice = await File('${cache.path}/ekipo-1797612113880123.m4a')
          .writeAsString('draft');
      final other = await File('${cache.path}/ekipo-other.m4a')
          .writeAsString('keep');
      await clearPrivatePreviews();
      expect(await docs.exists(), isFalse);
      expect(await voice.exists(), isFalse);
      expect(await other.exists(), isTrue);
      await clearPrivatePreviews();
      expect(await other.exists(), isTrue);
    },
  );

  test('the native viewer never handles a file with mismatched type', () async {
    final bytes = Uint8List.fromList('%PDF-test'.codeUnits);
    await expectLater(openCertificate(bytes, 'image/jpeg'), throwsStateError);
  });
}
