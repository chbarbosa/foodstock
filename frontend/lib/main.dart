import 'package:material_ui/material_ui.dart';

import 'identity_api.dart';
import 'identity_transport_stub.dart'
    if (dart.library.js_interop) 'identity_transport_web.dart';
import 'restaurant_list_page.dart';
import 'session_controller.dart';
import 'sign_in_page.dart';

void main() =>
    runApp(FoodStockApp(api: IdentityApi(Uri.base, sendIdentityRequest)));

class FoodStockApp extends StatefulWidget {
  const FoodStockApp({super.key, required this.api});

  final IdentityApi api;

  @override
  State<FoodStockApp> createState() => _FoodStockAppState();
}

class _FoodStockAppState extends State<FoodStockApp> {
  final _email = TextEditingController();
  late final _session = SessionController(widget.api);

  @override
  void dispose() {
    _session.dispose();
    _email.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'FoodStock',
    theme: ThemeData(colorSchemeSeed: const Color(0xFF23654D)),
    home: Scaffold(
      appBar: AppBar(title: const Text('FoodStock')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: ListenableBuilder(
              listenable: _session,
              builder: (context, _) => _session.isSignedIn
                  ? RestaurantListPage(session: _session)
                  : SignInPage(email: _email, session: _session),
            ),
          ),
        ),
      ),
    ),
  );
}
