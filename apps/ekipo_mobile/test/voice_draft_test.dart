import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:ekipo_mobile/core/voice_draft.dart';

void main() {
  test('voice upload limits accept boundaries and reject oversized drafts', () {
    expect(
      () => VoiceDraft.validate(
        Uint8List(VoiceDraft.maxBytes),
        VoiceDraft.maxDuration,
      ),
      returnsNormally,
    );
    expect(
      () => VoiceDraft.validate(
        Uint8List(VoiceDraft.maxBytes + 1),
        const Duration(seconds: 1),
      ),
      throwsArgumentError,
    );
    expect(
      () => VoiceDraft.validate(Uint8List(0), const Duration(seconds: 1)),
      throwsArgumentError,
    );
    expect(
      () => VoiceDraft.validate(Uint8List(1), Duration.zero),
      throwsArgumentError,
    );
    expect(
      () => VoiceDraft.validate(
        Uint8List(1),
        const Duration(milliseconds: 60001),
      ),
      throwsArgumentError,
    );
  });
}
