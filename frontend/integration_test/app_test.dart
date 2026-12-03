import 'package:flutter_test/flutter_test.dart';
import 'package:foodstock/main.dart' as app;
import 'package:integration_test/integration_test.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('launches FoodStock at the sign-in form', (tester) async {
    app.main();
    await tester.pumpAndSettle();

    expect(find.text('FoodStock'), findsOneWidget);
    expect(find.widgetWithText(FilledButton, 'Sign in'), findsOneWidget);
    expect(find.byType(TextField), findsNWidgets(2));
  });
}
