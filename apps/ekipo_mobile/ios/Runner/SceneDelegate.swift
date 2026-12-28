import Flutter
import UIKit

class SceneDelegate: FlutterSceneDelegate {
  private var privacyCover: UIView?

  override init() {
    super.init()
    let center = NotificationCenter.default
    for name in [UIScene.willDeactivateNotification, UIScene.didEnterBackgroundNotification] {
      center.addObserver(self, selector: #selector(coverWhenInactive(_:)), name: name, object: nil)
    }
    center.addObserver(self, selector: #selector(revealWhenActive(_:)),
                       name: UIScene.didActivateNotification, object: nil)
  }

  // Cover UIKit's snapshot synchronously even if Dart is suspended or displaying
  // a modal. Observing the scene keeps Flutter's own lifecycle callbacks intact.
  @objc private func coverWhenInactive(_ note: Notification) {
    guard let scene = note.object as? UIWindowScene, let window,
          window.windowScene === scene, privacyCover == nil else { return }
    let cover = UIView(frame: window.bounds)
    cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    cover.backgroundColor = UIColor(red: 33/255, green: 27/255, blue: 54/255, alpha: 1)
    let mark = UIImageView(image: UIImage(named: "LaunchImage"))
    mark.contentMode = .center
    mark.frame = cover.bounds
    mark.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    cover.addSubview(mark)
    cover.accessibilityViewIsModal = true
    window.addSubview(cover)
    privacyCover = cover
  }

  @objc private func revealWhenActive(_ note: Notification) {
    guard let scene = note.object as? UIWindowScene, window?.windowScene === scene else { return }
    privacyCover?.removeFromSuperview()
    privacyCover = nil
  }
}
