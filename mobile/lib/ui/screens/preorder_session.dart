import '../../data/preorder_cart_key.dart';
import '../../state/app_controller.dart';

PreorderStorage preorderSession(AppController controller) {
  final revision = controller.sessionRevision;
  return PreorderStorage(
    isCurrent: () => revision == controller.sessionRevision,
    ready: controller.sessionReady,
  );
}
