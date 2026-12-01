import 'package:flutter_test/flutter_test.dart';
import 'package:foodstock/main.dart' as app;
import 'package:integration_test/integration_test.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('launches the FoodStock application', (tester) async {
    app.main();
    await tester.pumpAndSettle();

    expect(find.text('FoodStock'), findsOneWidget);
  });
}
