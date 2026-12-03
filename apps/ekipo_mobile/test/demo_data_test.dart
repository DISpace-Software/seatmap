import 'package:flutter_test/flutter_test.dart';
import 'package:ekipo_mobile/core/demo_data.dart';
import 'package:ekipo_mobile/core/ekipo_store.dart';

void main() {
  test(
    'Showcase loads every section without a server or persistent storage',
    () async {
      final repository = ShowcaseRepository();
      final store = EkipoStore(repository: repository);
      await store.load();
      expect(store.isRemote, isFalse);
      expect(store.tasks.length, 8);
      expect(store.tasks.map((t) => t.status).toSet(), taskStatuses.toSet());
      expect(store.messages.length, 6);
      expect(
        store.messages.where((m) => m.taskId != null).single.taskId,
        store.tasks.first.id,
      );
      expect(store.shifts, isNotEmpty);
      expect(demoPayroll().length, 5);
      await repository.write('temporary');
      expect(await repository.read(), 'temporary');
      expect(await ShowcaseRepository().read(), isNot('temporary'));
      store.dispose();
    },
  );
}
