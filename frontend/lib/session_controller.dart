import 'dart:async';

import 'package:flutter/foundation.dart';

import 'identity_api.dart';

class SessionController extends ChangeNotifier {
  SessionController(this._api);

  final IdentityApi _api;
  AccessSession? _session;
  Object? _sessionIdentity;
  Timer? _expiryTimer;
  List<String>? _restaurants;
  bool _busy = false;
  bool _disposed = false;
  String? _message;

  bool get isSignedIn => _session != null;
  bool get isBusy => _busy;
  List<String>? get restaurants => _restaurants;
  String? get message => _message;

  Future<void> signIn(String email, String password) async {
    if (_disposed || _busy || isSignedIn) return;

    // This identity covers the sign-in attempt and the session it may create.
    final identity = _sessionIdentity = Object();
    _startLoading();

    final AccessSession session;
    try {
      session = await _api.signIn(email, password);
    } on IdentityFailure catch (failure) {
      if (!_isCurrent(identity)) return;
      _busy = false;
      _message = switch (failure) {
        IdentityFailure.invalidCredentials => 'Email or password is incorrect.',
        IdentityFailure.invalidInput => 'Check your email and password.',
        _ => 'Could not sign in. Try again.',
      };
      _sessionIdentity = null;
      notifyListeners();
      return;
    }

    if (!_isCurrent(identity)) return;
    _session = session;
    _expiryTimer = Timer(session.expiresIn, () => _expireSession(identity));
    await _loadRestaurants(session, identity);
  }

  Future<void> retryDiscovery() async {
    final session = _session;
    final identity = _sessionIdentity;
    if (_disposed ||
        _busy ||
        _restaurants != null ||
        session == null ||
        identity == null) {
      return;
    }
    await _loadRestaurants(session, identity);
  }

  void signOut() {
    if (!_disposed && isSignedIn) _endSession();
  }

  Future<void> _loadRestaurants(AccessSession session, Object identity) async {
    _startLoading();
    try {
      final restaurants = await _api.restaurantIds(session);
      if (!_isCurrent(identity)) return;
      _restaurants = List.unmodifiable(restaurants);
    } on IdentityFailure catch (failure) {
      if (!_isCurrent(identity)) return;
      if (failure == IdentityFailure.expiredSession) {
        _expireSession(identity);
        return;
      }
      _message = 'Could not load your restaurants.';
    }
    _busy = false;
    notifyListeners();
  }

  bool _isCurrent(Object identity) => identical(_sessionIdentity, identity);

  void _startLoading() {
    _busy = true;
    _message = null;
    notifyListeners();
  }

  void _expireSession(Object identity) {
    if (_isCurrent(identity)) {
      _endSession('Your session expired. Sign in again.');
    }
  }

  void _endSession([String? message]) {
    _clearSession();
    _message = message;
    notifyListeners();
  }

  void _clearSession() {
    _sessionIdentity = null;
    _expiryTimer?.cancel();
    _expiryTimer = null;
    _session = null;
    _restaurants = null;
    _busy = false;
  }

  @override
  void dispose() {
    _disposed = true;
    _clearSession();
    _message = null;
    super.dispose();
  }
}
