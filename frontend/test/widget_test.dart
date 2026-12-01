import 'package:flutter_test/flutter_test.dart';
import 'package:foodstock/main.dart';

void main() {
  testWidgets('shows the FoodStock home screen', (tester) async {
    await tester.pumpWidget(const FoodStockApp());

    expect(find.text('FoodStock'), findsOneWidget);
  });
}
