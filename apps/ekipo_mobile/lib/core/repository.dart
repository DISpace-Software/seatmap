import 'package:shared_preferences/shared_preferences.dart';

/// Snapshot port for this single-device preview. A network implementation must
/// provide authenticated tenant scoping and server-side conflict handling.
abstract interface class EkipoRepository {
  Future<String?> read();
  Future<void> write(String value);
}

class LocalEkipoRepository implements EkipoRepository {
  static const key = 'ekipo.mobile.preview.v1';
  @override
  Future<String?> read() async =>
      (await SharedPreferences.getInstance()).getString(key);
  @override
  Future<void> write(String value) async {
    if (!await (await SharedPreferences.getInstance()).setString(key, value)) {
      throw StateError('Unable to save local data');
    }
  }
}
