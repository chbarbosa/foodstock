import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'identity_api.dart';
import 'identity_transport_stub.dart'
    if (dart.library.js_interop) 'identity_transport_web.dart';

void main() =>
    runApp(FoodStockApp(api: IdentityApi(Uri.base, sendIdentityRequest)));

class FoodStockApp extends StatelessWidget {
  const FoodStockApp({super.key, required this.api});

  final IdentityApi api;

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'FoodStock',
    theme: ThemeData(colorSchemeSeed: const Color(0xFF23654D)),
    home: _SignInPage(api: api),
  );
}

class _SignInPage extends StatefulWidget {
  const _SignInPage({required this.api});

  final IdentityApi api;

  @override
  State<_SignInPage> createState() => _SignInPageState();
}

class _SignInPageState extends State<_SignInPage> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  AccessSession? _session;
  Timer? _expiryTimer;
  List<String>? _restaurants;
  bool _busy = false;
  String? _message;

  @override
  void dispose() {
    _expiryTimer?.cancel();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _signIn() async {
    if (_busy) return;
    final email = _email.text.trim();
    final password = _password.text;
    if (email.isEmpty || password.isEmpty) {
      setState(() => _message = 'Enter your email and password.');
      return;
    }

    FocusScope.of(context).unfocus();
    _password.clear();
    setState(() {
      _busy = true;
      _message = null;
    });

    final AccessSession session;
    try {
      session = await widget.api.signIn(email, password);
    } on IdentityFailure catch (failure) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _message = switch (failure) {
          IdentityFailure.invalidCredentials =>
            'Email or password is incorrect.',
          IdentityFailure.invalidInput => 'Check your email and password.',
          _ => 'Could not sign in. Try again.',
        };
      });
      return;
    }

    if (!mounted) return;
    _session = session;
    _expiryTimer = Timer(session.expiresIn, _expireSession);
    await _loadRestaurants(session);
  }

  Future<void> _loadRestaurants(AccessSession session) async {
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      final restaurants = await widget.api.restaurantIds(session);
      if (!mounted || _session != session) return;
      setState(() {
        _busy = false;
        _restaurants = restaurants;
      });
    } on IdentityFailure catch (failure) {
      if (!mounted || _session != session) return;
      if (failure == IdentityFailure.expiredSession) {
        _expireSession();
        return;
      }
      setState(() {
        _busy = false;
        _message = 'Could not load your restaurants.';
      });
    }
  }

  void _expireSession() => _endSession('Your session expired. Sign in again.');

  void _endSession([String? message]) {
    _expiryTimer?.cancel();
    _expiryTimer = null;
    setState(() {
      _session = null;
      _restaurants = null;
      _busy = false;
      _message = message;
    });
  }

  @override
  Widget build(BuildContext context) {
    final session = _session;
    final restaurants = _restaurants;
    return Scaffold(
      appBar: AppBar(title: const Text('FoodStock')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: ListView(
              padding: const EdgeInsets.all(24),
              children: [
                Text(
                  session == null ? 'Sign in' : 'Your restaurants',
                  style: Theme.of(context).textTheme.headlineMedium,
                ),
                const SizedBox(height: 20),
                if (session == null) ...[
                  TextField(
                    controller: _email,
                    enabled: !_busy,
                    decoration: const InputDecoration(labelText: 'Email'),
                    keyboardType: TextInputType.emailAddress,
                    textInputAction: TextInputAction.next,
                    autocorrect: false,
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _password,
                    enabled: !_busy,
                    decoration: const InputDecoration(labelText: 'Password'),
                    obscureText: true,
                    enableSuggestions: false,
                    autocorrect: false,
                    enableIMEPersonalizedLearning: false,
                    onSubmitted: (_) => _signIn(),
                  ),
                  const SizedBox(height: 20),
                  FilledButton(
                    onPressed: _busy ? null : _signIn,
                    child: const Text('Sign in'),
                  ),
                ] else ...[
                  if (restaurants != null && restaurants.isEmpty)
                    const Text('You have no accessible restaurants.'),
                  if (restaurants != null)
                    for (final id in restaurants) ListTile(title: Text(id)),
                  if (!_busy && restaurants == null)
                    FilledButton(
                      onPressed: () {
                        if (!_busy) unawaited(_loadRestaurants(session));
                      },
                      child: const Text('Retry'),
                    ),
                  OutlinedButton(
                    onPressed: () => _endSession(),
                    child: const Text('Sign out'),
                  ),
                ],
                if (_busy)
                  LinearProgressIndicator(
                    semanticsLabel: session == null
                        ? 'Signing in'
                        : 'Loading restaurants',
                  ),
                if (_message case final String message)
                  Semantics(liveRegion: true, child: Text(message)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
