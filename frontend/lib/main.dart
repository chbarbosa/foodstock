import 'package:flutter/widgets.dart';

void main() => runApp(const FoodStockApp());

class FoodStockApp extends StatelessWidget {
  const FoodStockApp({super.key});

  @override
  Widget build(BuildContext context) {
    return WidgetsApp(
      title: 'FoodStock',
      color: Color(0xFFFFFFFF),
      builder: _buildHome,
    );
  }

  static Widget _buildHome(BuildContext context, Widget? child) {
    return const ColoredBox(
      color: Color(0xFFFFFFFF),
      child: Center(
        child: Text(
          'FoodStock',
          style: TextStyle(color: Color(0xFF17211B), fontSize: 28),
        ),
      ),
    );
  }
}
