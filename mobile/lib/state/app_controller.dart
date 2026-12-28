import 'dart:convert';
import 'dart:ui' show Locale, PlatformDispatcher;

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../data/booking_access_store.dart';
import '../data/booking_response_mapper.dart';
import '../data/guest_account_repository.dart';
import '../data/preorder_cart_key.dart';
import '../data/seatmap_repository.dart';
import '../data/restaurant_directory.dart';
import '../data/waitlist_inbox_snapshot.dart';
import '../domain/models.dart';
import '../l10n/language.dart';

typedef _LocalHistory = ({List<Booking> bookings, Set<String> favorites});

class AppController extends ChangeNotifier {
  int preorderRevision = 0;
  void preordersChanged() {
    preorderRevision++;
    notifyListeners();
  }

  AppController({
    SeatMapRepository? repository,
    GuestAccountRepository? accounts,
    BookingAccessStore? bookingAccess,
    String? initialLanguage,
  }) : repository = repository ?? SeatMapRepository(),
       _accountsOverride = accounts,
       _bookingAccessOverride = bookingAccess,
       _initialLanguage = initialLanguage {
    _languageCode =
        initialLanguage ??
        resolveAppLanguage(deviceLocales: PlatformDispatcher.instance.locales);
    AppLanguage.code = _languageCode;
    this.repository.languageCode = _languageCode;
  }
  final String? _initialLanguage;
  late String _languageCode;
  String? _savedLanguage, _country;
  String get appLanguageCode => _languageCode;
  String? get languageOverride => _savedLanguage;
  Locale get locale => Locale(_languageCode);
  String get selectedCityLabel => cityLabel(selectedCity);
  String cityLabel(String id) => switch (canonicalCity(id)) {
    'sofia' => appStrings.msgSofia,
    'plovdiv' => appStrings.msgPlovdiv,
    'varna' => appStrings.msgVarna,
    'burgas' => appStrings.msgBurgas,
    '' => appStrings.cityUnspecified,
    _ => id,
  };
  Future<void> setAppLanguage(String? value) async {
    _savedLanguage = value;
    if (value == null) {
      await _preferences?.remove('seatmap.appLanguage');
    } else {
      await _preferences?.setString('seatmap.appLanguage', value);
    }
    _applyLanguage();
    notifyListeners();
    await refreshRestaurants();
  }

  void _applyLanguage() {
    _languageCode = resolveAppLanguage(
      saved: _savedLanguage ?? _initialLanguage,
      countryCode: _country,
      deviceLocales: PlatformDispatcher.instance.locales,
    );
    AppLanguage.code = _languageCode;
    repository.languageCode = _languageCode;
  }

  final GuestAccountRepository? _accountsOverride;
  final BookingAccessStore? _bookingAccessOverride;
  late final BookingAccessStore bookingAccess =
      _bookingAccessOverride ?? SecureBookingAccessStore(repository.baseUrl);
  bool refreshingBookings = false;
  String? bookingsError;
  int _bookingRevision = 0;
  late final GuestAccountRepository accounts =
      (_accountsOverride ?? GuestAccountRepository(baseUrl: repository.baseUrl))
        ..onSessionExpired = (clearing) =>
            _endSession('expired', clearing: clearing);
  final SeatMapRepository repository;
  SharedPreferences? _preferences;
  List<Restaurant> restaurants = [];
  List<Booking> bookings = [];
  Set<String> favorites = {};
  GuestProfile profile = GuestProfile();
  String? accountError;
  bool isLoggedIn = false;
  bool demoNotifications = false;
  bool loading = true;
  String? error;
  bool get demoMode => repository.demoMode;
  String? _city;
  String get selectedCity => _city ?? (demoMode ? 'sofia' : '');
  List<String> get cityIds => restaurants
      .map((restaurant) => canonicalCity(restaurant.city))
      .toSet()
      .toList();
  List<Restaurant> get visibleRestaurants => restaurants
      .where((restaurant) => canonicalCity(restaurant.city) == selectedCity)
      .toList();
  DateTime selectedDate = _initialDate();
  static DateTime _initialDate() {
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    return now.hour * 60 + now.minute >= 19 * 60 + 30
        ? DateTime(now.year, now.month, now.day + 1)
        : today;
  }

  String get availabilityHeading {
    if (!demoMode) return appStrings.directoryHeading;
    final now = DateTime.now();
    final days = DateTime(
      selectedDate.year,
      selectedDate.month,
      selectedDate.day,
    ).difference(DateTime(now.year, now.month, now.day)).inDays;
    return days == 0
        ? appStrings.msgAvailableToday
        : days == 1
        ? appStrings.msgAvailableTomorrow
        : appStrings.msgAvailableTables;
  }

  String selectedTime = '19:30';
  int guestCount = 2;
  bool _initialized = false;

  // Session changes synchronously invalidate every route, in-flight booking,
  // cart and account request. Native storage work is serialized separately.
  int _revision = 0;
  int get sessionRevision => _revision;
  String sessionEndReason = '';
  bool get sessionExpired => sessionEndReason == 'expired';
  bool sessionCleanupWarning = false;
  bool legacyBookingsHidden = false;
  String? _pendingVerification;
  String? takePendingVerification() {
    final email = _pendingVerification;
    _pendingVerification = null;
    return email;
  }

  int _authAttempt = 0;
  bool _disposed = false;
  String? _owner;
  bool _archiveReadable = true;
  late final _history = GuestHistoryStore(repository.baseUrl);
  static const _scope = 'seatmap.sessionScope.v1';
  String get _publicScope =>
      demoMode ? 'demo' : 'anonymous:${repository.baseUrl}';
  String _privateScope(String owner) =>
      'account:${jsonEncode([repository.baseUrl, owner])}';
  Future<void> _tail = Future<void>.value();
  Future<void> get sessionReady => _tail;

  Future<void> _serialize(Future<void> Function() work) {
    final result = _tail.then((_) => work());
    _tail = result.catchError((Object _) {});
    return result;
  }

  bool _current(int revision) => !_disposed && revision == _revision;
  bool _currentAttempt(int attempt) => !_disposed && attempt == _authAttempt;

  @override
  void dispose() {
    _disposed = true;
    accounts.onSessionExpired = null;
    super.dispose();
  }

  Future<void> _setScope(String value) async {
    if (await _preferences?.setString(_scope, value) == false) {
      throw StateError('Unable to persist session state');
    }
  }

  Future<void> _removeLocal({
    bool carts = true,
    List<String> tokenIds = const [],
  }) async {
    final prefs = _preferences;
    if (prefs == null) return;
    Future<void> remove(String key) async {
      if (prefs.containsKey(key) && !await prefs.remove(key)) {
        throw StateError('Unable to remove private data');
      }
    }

    final access = bookingAccess;
    await Future.wait([
      for (final key in [
        'seatmap.bookings',
        'seatmap.favorites',
        'seatmap.profile',
        'seatmap.demoLogin',
        'seatmap.demoNotifications',
      ])
        remove(key),
      if (carts) clearPreorderCarts(prefs),
      if (access is SecureBookingAccessStore)
        for (final id in tokenIds) access.remove(id),
    ]);
  }

  void _detach(String reason, {String? email}) {
    _revision++;
    _authAttempt++;
    sessionEndReason = reason;
    _pendingVerification = email;
    sessionCleanupWarning = false;
    legacyBookingsHidden = false;
    _owner = null;
    _archiveReadable = true;
    isLoggedIn = false;
    accountError = null;
    profile = const GuestProfile();
    bookings = [];
    favorites = {};
    demoNotifications = false;
    _bookingRevision++;
    preorderRevision++;
    refreshingBookings = false;
    bookingsError = null;
    waitlistEntries = [];
    waitlistError = null;
    refreshingWaitlist = false;
    waitlistClockOffset = Duration.zero;
    _city = cityIds.where((id) => id.isNotEmpty).firstOrNull;
    selectedDate = _initialDate();
    selectedTime = '19:30';
    guestCount = 2;
  }

  /// Keep an on-disk sign-out marker until all device cleanup succeeds.
  /// If the keychain is unavailable, the next cold start cannot auto-login.
  Future<void> _endSession(
    String reason, {
    String? email,
    Future<void>? clearing,
    bool keepAnonymous = false,
  }) {
    final anonymousBookings = bookings;
    final anonymousFavorites = favorites;
    final owner = _owner;
    final tokenIds = owner == null
        ? bookings.where((b) => !b.demo).map((b) => b.id).toList()
        : const <String>[];
    _detach(reason, email: email);
    if (keepAnonymous) {
      bookings = anonymousBookings;
      favorites = anonymousFavorites;
    }
    final revision = _revision;
    final forget =
        clearing ??
        (demoMode
            ? Future<void>.value()
            : reason == 'logout'
            ? accounts.logout()
            : accounts.forgetSession());
    final work = _serialize(() async {
      var failed = false;
      Future<void> attempt(Future<void> Function() action) async {
        try {
          await action();
        } catch (_) {
          failed = true;
        }
      }

      await attempt(
        () => _setScope(keepAnonymous ? 'clearingGuest' : 'clearing'),
      );
      await attempt(() => forget);
      if (!demoMode && accounts.storageClearFailed) failed = true;
      if (reason == 'deleted' && owner != null) {
        await attempt(() => _history.delete(owner));
      }
      if (!keepAnonymous) {
        await attempt(() => _removeLocal(tokenIds: tokenIds));
      } else if (_preferences case final prefs?) {
        await attempt(() => clearPreorderCarts(prefs));
      }
      if (!failed) await attempt(() => _setScope(_publicScope));
      if (_current(revision) && failed) {
        sessionCleanupWarning = true;
        notifyListeners();
      }
    });
    if (!_disposed) notifyListeners();
    return work;
  }

  GuestProfile _demoProfile() => GuestProfile(
    name: appStrings.msgAlexander,
    firstName: appStrings.msgAlexander,
    lastName: appStrings.msgIvanov,
    email: 'demo@seatmap.app',
    phone: '+359888123456',
  );

  Future<_LocalHistory> _localHistory({bool migrate = false}) async {
    final prefs = _preferences!;
    final raw = prefs.getString('seatmap.bookings');
    final items = raw == null
        ? <Booking>[]
        : (jsonDecode(raw) as List)
              .map((v) => Booking.fromJson(Map<String, dynamic>.from(v as Map)))
              .where((b) => b.demo == demoMode)
              .toList();
    for (var i = 0; i < items.length; i++) {
      if (items[i].demo) continue;
      try {
        final token = await bookingAccess.read(items[i].id);
        if (token != null) items[i] = items[i].copyWith(managementToken: token);
      } catch (_) {
        // Never retire the previous copy unless we can read its keys.
        if (migrate) rethrow;
        // Preserve the contact-only row if keychain access is unavailable.
      }
    }
    return (
      bookings: items,
      favorites: (prefs.getStringList('seatmap.favorites') ?? []).toSet(),
    );
  }

  /// Older releases stored anonymous and signed-in rows under one key,
  /// including after logout. Back them up before /me can return a 401.
  /// Even a valid /me cannot prove who made an old reservation on a shared
  /// device. Never merge unscoped rows into any profile automatically.
  Future<void> _migrateLegacy(int attempt) async {
    final local = await _localHistory(migrate: true);
    final hasHistory = local.bookings.isNotEmpty || local.favorites.isNotEmpty;
    if (hasHistory) {
      await _history.quarantine(local.bookings, local.favorites);
    }
    await _removeLocal(tokenIds: local.bookings.map((b) => b.id).toList());
    await _setScope(_publicScope);
    if (_currentAttempt(attempt)) {
      legacyBookingsHidden = local.bookings.isNotEmpty;
    }
  }

  Future<void> _readLocal(int attempt) async {
    final prefs = _preferences!;
    final local = await _localHistory();
    if (!_currentAttempt(attempt)) return;
    bookings = local.bookings;
    favorites = local.favorites;
    if (demoMode) {
      isLoggedIn = prefs.getBool('seatmap.demoLogin') ?? false;
      demoNotifications = prefs.getBool('seatmap.demoNotifications') ?? false;
      if (isLoggedIn) {
        final stored = prefs.getString('seatmap.profile');
        profile = stored == null
            ? _demoProfile()
            : GuestProfile.fromJson(jsonDecode(stored) as Map<String, dynamic>);
      }
    }
  }

  /// Open only the server-confirmed owner's archive. Existing bookings made
  /// anonymously on this phone follow the first login. No profile or token
  /// from an earlier account can be adopted by a subsequent guest.
  Future<void> _open(GuestProfile next, int attempt) async {
    if (!_currentAttempt(attempt)) return;
    final owner = next.id;
    if (owner == null || owner.trim().isEmpty) {
      throw GuestAccountException(
        appStrings.msgTheServerReturnedIncompleteAccountDetails,
      );
    }
    final switching = isLoggedIn && _owner != owner;
    if (switching) {
      _detach('switched');
      attempt = _authAttempt;
    }
    final work = _serialize(() async {
      if (!_currentAttempt(attempt)) return;
      final local = bookings;
      final localFavorites = favorites;
      var combined = local;
      var combinedFavorites = localFavorites;
      var readable = true;
      var failed = false;
      try {
        if (switching) await _removeLocal();
        await _setScope(_privateScope(owner));
        final saved = await _history.load(owner);
        if (!_currentAttempt(attempt)) return;
        final ids = local.map((b) => b.id).toSet();
        combined = [
          ...local,
          ...saved.bookings.where((b) => !ids.contains(b.id)),
        ];
        combinedFavorites = {...localFavorites, ...saved.favorites};
        if (local.isNotEmpty || localFavorites.isNotEmpty) {
          await _history.save(owner, combined, combinedFavorites);
        }
        await _removeLocal(
          carts: false,
          tokenIds: local.map((b) => b.id).toList(),
        );
      } catch (_) {
        // Do not replace an unreadable encrypted archive with an empty list.
        readable = false;
        failed = true;
      }
      if (!_currentAttempt(attempt)) return;
      _archiveReadable = readable;
      _owner = owner;
      profile = next;
      bookings = combined;
      favorites = combinedFavorites;
      _bookingRevision++;
      accountError = null;
      isLoggedIn = true;
      _pendingVerification = null;
      if (!switching) sessionEndReason = '';
      sessionCleanupWarning = failed;
      notifyListeners();
    });
    if (switching) notifyListeners();
    await work;
  }

  Future<void> initialize() async {
    if (_initialized) return;
    _initialized = true;
    final attempt = _authAttempt;
    try {
      _preferences = await SharedPreferences.getInstance();
      _savedLanguage = _preferences!.getString('seatmap.appLanguage');
      _applyLanguage();
      if (!_currentAttempt(attempt)) return;
      final scope = _preferences!.getString(_scope);
      if (scope == 'clearing' || scope == 'clearingGuest') {
        final keepAnonymous = !demoMode && scope == 'clearingGuest';
        if (keepAnonymous) await _readLocal(attempt);
        if (!_currentAttempt(attempt)) return;
        await _endSession('logout', keepAnonymous: keepAnonymous);
        return;
      }
      if (demoMode) {
        if (scope == null || scope == _publicScope) {
          await _readLocal(attempt);
        } else {
          await _removeLocal();
        }
        await _setScope(_publicScope);
      } else {
        if (scope == null) {
          await _serialize(() => _migrateLegacy(attempt));
          if (!_currentAttempt(attempt)) return;
        }
        _country = await repository.detectCountry();
        if (!_currentAttempt(attempt)) return;
        _applyLanguage();
        GuestProfile? restored;
        try {
          restored = await accounts.restore();
        } catch (exception) {
          if (!_currentAttempt(attempt)) return;
          accountError = _message(exception);
          // A transient network error is not proof of identity. Do not expose
          // cached account data or delete the only saved booking capability.
          if (scope != _publicScope) {
            await _removeLocal();
            await _setScope(_publicScope);
            return;
          }
        }
        if (!_currentAttempt(attempt)) return;
        if (scope == _publicScope) {
          await _readLocal(attempt);
        } else if (scope != null &&
            (restored?.id == null || scope != _privateScope(restored!.id!))) {
          await _removeLocal();
        }
        if (!_currentAttempt(attempt)) return;
        if (restored != null && restored.id?.trim().isNotEmpty == true) {
          await _open(restored, attempt);
        } else {
          await _setScope(_publicScope);
        }
      }
    } catch (_) {
      if (_currentAttempt(attempt)) {
        error = appStrings.msgCouldNotRestoreSavedDataYouCanContinue;
      }
    } finally {
      if (!_disposed) {
        await refreshRestaurants();
        if (!_disposed) await refreshBookings();
      }
    }
  }

  int _directoryRevision = 0;
  DateTime? cachedDirectoryAt;
  void _showDirectory(List<Restaurant> cards) {
    restaurants = cards;
    // Keep an explicit selection on refresh, including the empty city bucket.
    _city ??= cityIds.where((id) => id.isNotEmpty).firstOrNull;
  }

  Future<void> refreshRestaurants() async {
    final revision = ++_directoryRevision;
    final language = appLanguageCode;
    final cacheKey = 'seatmap.directory.v1.${repository.baseUrl}.$language';
    loading = true;
    notifyListeners();
    try {
      final result = await repository.getRestaurants();
      if (revision != _directoryRevision) return;
      _showDirectory(result);
      error = null;
      cachedDirectoryAt = null;
      if (!demoMode) {
        try {
          await _preferences?.setString(
            cacheKey,
            RestaurantDirectory.encode(result, DateTime.now(), language),
          );
        } catch (_) {
          // A storage error must not discard a successful network response.
        }
      }
    } catch (exception) {
      if (revision != _directoryRevision) return;
      error = _message(exception);
      cachedDirectoryAt = null;
      if (!demoMode) {
        try {
          final saved = _preferences?.getString(cacheKey);
          final snapshot = saved == null
              ? null
              : RestaurantDirectory.restore(saved, DateTime.now(), language);
          if (snapshot != null) {
            _showDirectory(snapshot.restaurants);
            cachedDirectoryAt = snapshot.savedAt;
          }
        } catch (_) {
          // Keep the original error if cache storage is unavailable.
        }
      }
    } finally {
      if (!_disposed && revision == _directoryRevision) {
        loading = false;
        notifyListeners();
      }
    }
  }

  Future<bool> login(String email, String password) async {
    final attempt = ++_authAttempt;
    await sessionReady;
    if (!_currentAttempt(attempt)) return false;
    if (!demoMode) {
      final next = await accounts.login(email, password);
      await _open(next, attempt);
      return isLoggedIn && _owner == next.id;
    }
    await Future<void>.delayed(Duration(milliseconds: 450));
    if (email.trim().toLowerCase() != 'demo@seatmap.app' ||
        password != 'SeatMap2026!') {
      return false;
    }
    if (!_currentAttempt(attempt)) return false;
    isLoggedIn = true;
    profile = _demoProfile();
    sessionEndReason = '';
    await _serialize(() async {
      await _preferences?.setBool('seatmap.demoLogin', true);
    });
    if (!_currentAttempt(attempt)) return false;
    notifyListeners();
    return true;
  }

  Future<Map<String, dynamic>> register(
    GuestProfile value,
    String password,
    String confirmation, {
    required bool privacyConsent,
  }) async {
    if (demoMode) {
      throw GuestAccountException(
        appStrings.msgRegistrationIsAvailableInLiveMode,
      );
    }
    return accounts.register(
      value,
      password,
      confirmation,
      privacyConsent: privacyConsent,
    );
  }

  Future<void> verifyEmail(String challengeId, String code) async {
    final attempt = ++_authAttempt;
    await sessionReady;
    if (!_currentAttempt(attempt)) return;
    await _open(await accounts.verifyEmail(challengeId, code), attempt);
  }

  Future<void> resetPassword(
    String challengeId,
    String code,
    String password,
    String confirmation,
  ) async {
    final revision = _revision;
    await accounts.resetPassword(challengeId, code, password, confirmation);
    if (_current(revision) && isLoggedIn) await _endSession('passwordReset');
  }

  Future<void> logout() => _endSession(
    'logout',
    keepAnonymous: !demoMode && !isLoggedIn && accountError != null,
  );

  Future<T> _authenticated<T>(Future<T> Function() action) async {
    final revision = _revision;
    try {
      final result = await action();
      if (!_current(revision)) {
        throw GuestAccountException(
          appStrings.msgPleaseSignIn,
          code: 'SESSION_CHANGED',
        );
      }
      return result;
    } on GuestAccountException catch (exception) {
      if (exception.status == 401 && _current(revision)) {
        await _endSession('expired');
      }
      rethrow;
    }
  }

  Future<void> changePassword(
    String current,
    String password,
    String confirmation,
  ) async {
    await _authenticated(
      () => accounts.changePassword(current, password, confirmation),
    );
    await _endSession('passwordChanged');
  }

  Future<void> deleteAccount(String password) async {
    await _authenticated(() => accounts.deleteAccount(password));
    await _endSession('deleted');
  }

  Future<void> toggleFavorite(String restaurantId) async {
    if (!favorites.remove(restaurantId)) favorites.add(restaurantId);
    final snapshot = favorites.toList();
    final pending = _owner != null
        ? _saveBookings()
        : _serialize(() async {
            await _preferences?.setStringList('seatmap.favorites', snapshot);
          });
    notifyListeners();
    await pending;
  }

  Future<void> updateProfile(
    GuestProfile value, {
    String? currentPassword,
  }) async {
    if (demoMode) {
      final revision = _revision;
      profile = value;
      await _serialize(() async {
        await _preferences?.setString(
          'seatmap.profile',
          jsonEncode(value.toJson()),
        );
      });
      if (!_current(revision)) return;
    } else {
      final emailChanged =
          value.email.trim().toLowerCase() !=
          profile.email.trim().toLowerCase();
      final updated = await _authenticated(
        () => accounts.update(value, currentPassword: currentPassword),
      );
      if (_owner != null && updated.id != _owner) {
        await _endSession('expired');
        return;
      }
      if (emailChanged) {
        await _endSession('verification', email: updated.email);
        return;
      }
      profile = updated;
    }
    notifyListeners();
  }

  void setSearch({String? city, DateTime? date, String? time, int? guests}) {
    if (city != null) _city = canonicalCity(city);
    if (date != null) selectedDate = date;
    if (time != null) selectedTime = time;
    if (guests != null) guestCount = guests.clamp(1, 20);
    notifyListeners();
  }

  Future<Restaurant> loadRestaurantDetail(Restaurant restaurant) =>
      repository.loadRestaurantDetail(restaurant);
  Future<FloorPlan> loadAvailability(Restaurant restaurant) async {
    final plan = await repository.loadAvailability(
      restaurant,
      date: selectedDate,
      time: selectedTime,
      guests: guestCount,
    );
    if (!demoMode) return plan;
    return plan.copyWith(
      tables: plan.tables.map((table) {
        final locallyBooked = bookings.any(
          (booking) =>
              booking.demo &&
              booking.status != 'cancelled' &&
              booking.restaurantId == restaurant.id &&
              dateOnly(booking.date) == dateOnly(selectedDate) &&
              booking.tableIds.contains(table.id) &&
              SeatMapRepository.blockedAt(booking.time, selectedTime),
        );
        return table.copyWith(occupied: table.occupied || locallyBooked);
      }).toList(),
    );
  }

  Future<Booking> submitBooking({
    required Restaurant restaurant,
    required List<String> tableIds,
    required String guestName,
    required String phone,
    String? email,
    String? notes,
  }) async {
    if (tableIds.isEmpty) throw Exception(appStrings.msgChooseATable275);
    final revision = _revision;
    final currentPlan = await loadAvailability(restaurant);
    if (!_current(revision)) {
      throw GuestAccountException(appStrings.msgPleaseSignIn);
    }
    final booking = await repository.createBooking(
      restaurant: restaurant.copyWith(floorPlan: currentPlan),
      tableIds: tableIds,
      date: selectedDate,
      time: selectedTime,
      guests: guestCount,
      guestName: guestName,
      phone: phone,
      email: email,
      notes: notes,
    );
    if (!_current(revision)) {
      throw GuestAccountException(appStrings.msgPleaseSignIn);
    }
    if (_owner == null && booking.managementToken.isNotEmpty) {
      try {
        await _serialize(
          () => bookingAccess.write(booking.id, booking.managementToken),
        );
      } catch (_) {
        if (_current(revision)) {
          bookingsError = appStrings.bookingAccessSaveFailed;
        }
      }
    }
    if (!_current(revision)) {
      throw GuestAccountException(appStrings.msgPleaseSignIn);
    }
    bookings.insert(0, booking);
    _bookingRevision++;
    await _saveBookings();
    if (!_current(revision)) {
      throw GuestAccountException(appStrings.msgPleaseSignIn);
    }
    notifyListeners();
    return booking;
  }

  List<Map<String, dynamic>> waitlistEntries = [];
  String? waitlistError;
  bool refreshingWaitlist = false;
  Duration waitlistClockOffset = Duration.zero;
  Future<void> refreshWaitlist() async {
    if (refreshingWaitlist) return;
    if (!isLoggedIn || demoMode) {
      if (waitlistEntries.isNotEmpty) {
        waitlistEntries = [];
        notifyListeners();
      }
      return;
    }
    refreshingWaitlist = true;
    final revision = _revision;
    final owner = profile.id;
    final updated = <Map<String, dynamic>>[];
    String? failure;
    try {
      final data = await _authenticated(() => accounts.waitlistInbox());
      if (!_current(revision) || owner != profile.id) return;
      final snapshot = WaitlistInboxSnapshot.fromJson(data);
      final serverTime = snapshot.serverTimeUtc;
      if (serverTime != null) {
        waitlistClockOffset = serverTime.difference(DateTime.now().toUtc());
      }
      updated.addAll(snapshot.mergeWith(waitlistEntries));
      if (snapshot.isPartial) failure = appStrings.waitlistLoadFailed;
    } catch (_) {
      failure = appStrings.waitlistLoadFailed;
      updated.addAll(waitlistEntries);
    }
    if (!_current(revision)) return;
    if (isLoggedIn && owner == profile.id) {
      waitlistEntries = updated;
      waitlistError = failure;
    }
    refreshingWaitlist = false;
    notifyListeners();
  }

  Future<void> confirmWaitlist(
    Restaurant restaurant,
    String entryId,
    String offerId,
  ) async {
    final owner = profile.id;
    final revision = _revision;
    final ownerPhone = profile.phone;
    final response = await _authenticated(
      () => accounts.waitlist(
        restaurant.id,
        path: '/$entryId/confirm',
        method: 'POST',
        body: {'offerId': offerId},
      ),
    );
    if (!_current(revision) || !isLoggedIn || profile.id != owner) return;
    final booking = BookingResponseMapper.fromWaitlistConfirmation(
      restaurant: restaurant,
      response: response,
      phone: ownerPhone,
    );
    // Confirmation has already committed on the server. A Keychain failure must
    // not hide the reservation or make the guest retry an accepted offer.
    try {
      if (_owner == null) {
        await _serialize(
          () => bookingAccess.write(booking.id, booking.managementToken),
        );
      }
    } catch (_) {
      if (_current(revision)) {
        bookingsError = appStrings.bookingAccessSaveFailed;
      }
    }
    if (!_current(revision) || !isLoggedIn || profile.id != owner) return;
    bookings.removeWhere((b) => b.id == booking.id);
    bookings.insert(0, booking);
    _bookingRevision++;
    await _saveBookings();
    if (!_current(revision)) return;
    await refreshWaitlist();
    if (_current(revision)) notifyListeners();
  }

  String restaurantPhoneFor(Booking booking) => restaurants
      .where((restaurant) => restaurant.id == booking.restaurantId)
      .map((restaurant) => restaurant.phone)
      .firstWhere(
        (phone) => phone.isNotEmpty,
        orElse: () => booking.restaurantPhone,
      );

  Future<void> refreshBookings() async {
    if (refreshingBookings || bookings.isEmpty) return;
    refreshingBookings = true;
    bookingsError = null;
    final revision = _bookingRevision;
    final session = _revision;
    notifyListeners();
    try {
      final updates = await Future.wait(
        bookings.map((booking) async {
          try {
            return await repository.refreshBooking(booking);
          } catch (error) {
            if (_current(session) && revision == _bookingRevision) {
              bookingsError = _message(error);
            }
            return booking;
          }
        }),
      );
      if (_current(session) && revision == _bookingRevision) {
        bookings = updates;
        await _saveBookings();
      }
    } catch (error) {
      if (_current(session)) bookingsError = _message(error);
    } finally {
      if (_current(session)) {
        refreshingBookings = false;
        notifyListeners();
      }
    }
  }

  Future<void> cancelBooking(String bookingId) async {
    final index = bookings.indexWhere((booking) => booking.id == bookingId);
    if (index < 0) return;
    final original = bookings[index];
    final session = _revision;
    _bookingRevision++;

    // New bookings can be inserted while the request is in flight. Resolve by
    // stable ID on completion; an index captured before await may now be another
    // guest reservation. Do not resurrect a record removed in the meantime.
    void apply(Booking updated) {
      final current = bookings.indexWhere((booking) => booking.id == bookingId);
      if (current >= 0) bookings[current] = updated;
    }

    try {
      final updated = await repository.cancelBooking(original);
      if (!_current(session)) return;
      apply(updated);
      await _saveBookings();
    } catch (error) {
      try {
        if (!_current(session)) return;
        final refreshed = await repository.refreshBooking(original);
        if (!_current(session)) return;
        apply(refreshed);
        if (refreshed.status == 'cancelled') {
          await _saveBookings();
          return;
        }
      } catch (_) {
        // Keep the last known status if the restaurant is unreachable.
      }
      if (!_current(session)) return;
      if (error is SeatMapException && error.code == 'RESERVATION_NOT_FOUND') {
        final current = bookings.indexWhere(
          (booking) => booking.id == bookingId,
        );
        if (current >= 0) {
          bookings[current] = bookings[current].copyWith(
            serverCanCancel: false,
          );
        }
      }
      rethrow;
    } finally {
      if (_current(session)) {
        _bookingRevision++;
        notifyListeners();
      }
    }
  }

  Future<void> _saveBookings() {
    final revision = _revision;
    final owner = _owner;
    final archiveReadable = _archiveReadable;
    final items = List<Booking>.of(bookings);
    final savedFavorites = Set<String>.of(favorites);
    return _serialize(() async {
      // A completed server operation remains successful if device storage fails.
      // Keep its result in memory and surface the persistence warning separately.
      try {
        if (owner != null) {
          if (!archiveReadable) throw StateError('History unavailable');
          await _history.save(owner, items, savedFavorites);
        } else {
          final saved = await _preferences?.setString(
            'seatmap.bookings',
            jsonEncode(items.map((booking) => booking.toJson()).toList()),
          );
          if (saved == false) throw StateError('Storage unavailable');
        }
      } catch (_) {
        if (_current(revision)) {
          bookingsError = appStrings.bookingHistorySaveFailed;
        }
      }
    });
  }

  Future<void> setDemoNotifications(bool value) async {
    demoNotifications = value;
    final pending = _serialize(() async {
      await _preferences?.setBool('seatmap.demoNotifications', value);
    });
    notifyListeners();
    await pending;
  }

  static String _message(Object exception) => exception.toString().replaceFirst(
    RegExp(r'^(Exception|StateError):\s*'),
    '',
  );
}
