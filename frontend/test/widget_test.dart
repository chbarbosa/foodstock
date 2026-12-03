import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:foodstock/identity_api.dart';
import 'package:foodstock/main.dart';
import 'package:material_ui/material_ui.dart';

const _token = IdentityResponse(
  200,
  '{"accessToken":"fixture-token","tokenType":"Bearer","expiresIn":60}',
);

void main() {
  testWidgets(
    'shows both loading states, discovers a restaurant and signs out',
    (tester) async {
      final token = Completer<IdentityResponse>();
      final discovery = Completer<IdentityResponse>();
      await _launch(tester, (uri, {required method, required headers, body}) {
        return uri.path == '/auth/token' ? token.future : discovery.future;
      });
      await _submit(tester);
      expect(find.bySemanticsLabel('Signing in'), findsOneWidget);
      expect(
        tester.widget<FilledButton>(find.byType(FilledButton)).onPressed,
        isNull,
      );

      token.complete(_token);
      await tester.pump();
      expect(find.bySemanticsLabel('Loading restaurants'), findsOneWidget);
      discovery.complete(
        const IdentityResponse(
          200,
          '[{"restaurantId":"restaurant-a","permissions":["restaurant:read"]}]',
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('restaurant-a'), findsOneWidget);
      expect(find.byType(TextField), findsNothing);

      await tester.tap(find.text('Sign out'));
      await tester.pumpAndSettle();
      expect(find.text('restaurant-a'), findsNothing);
      expect(_passwordField(tester).controller!.text, isEmpty);
    },
  );

  testWidgets('invalid credentials keep the user on the cleared form', (
    tester,
  ) async {
    await _launch(tester, (
      uri, {
      required method,
      required headers,
      body,
    }) async {
      expect(uri.path, '/auth/token');
      return const IdentityResponse(400, '{"code":"INVALID_CREDENTIALS"}');
    });
    await _submit(tester);
    await tester.pumpAndSettle();
    expect(find.text('Email or password is incorrect.'), findsOneWidget);
    expect(_passwordField(tester).obscureText, isTrue);
    expect(_passwordField(tester).controller!.text, isEmpty);
  });

  testWidgets('membership 401 returns to sign in', (tester) async {
    await _launch(tester, (
      uri, {
      required method,
      required headers,
      body,
    }) async {
      return uri.path == '/auth/token'
          ? _token
          : const IdentityResponse(401, '{"code":"UNAUTHENTICATED"}');
    });
    await _submit(tester);
    await tester.pumpAndSettle();
    expect(find.text('Your session expired. Sign in again.'), findsOneWidget);
    expect(find.byType(TextField), findsNWidgets(2));
  });

  testWidgets('expiry discards a pending discovery result', (tester) async {
    final discovery = Completer<IdentityResponse>();
    await _launch(tester, (
      uri, {
      required method,
      required headers,
      body,
    }) async {
      return uri.path == '/auth/token'
          ? const IdentityResponse(
              200,
              '{"accessToken":"fixture-token","tokenType":"Bearer","expiresIn":1}',
            )
          : discovery.future;
    });
    await _submit(tester);
    await tester.pump(const Duration(seconds: 1));
    discovery.complete(
      const IdentityResponse(
        200,
        '[{"restaurantId":"stale-restaurant","permissions":[]}]',
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Your session expired. Sign in again.'), findsOneWidget);
    expect(find.text('stale-restaurant'), findsNothing);
  });

  testWidgets('retry reloads memberships and handles an empty result', (
    tester,
  ) async {
    var discoveryCalls = 0;
    await _launch(tester, (
      uri, {
      required method,
      required headers,
      body,
    }) async {
      if (uri.path == '/auth/token') return _token;
      return discoveryCalls++ == 0
          ? const IdentityResponse(503, '{"code":"SERVICE_UNAVAILABLE"}')
          : const IdentityResponse(200, '[]');
    });
    await _submit(tester);
    await tester.pumpAndSettle();
    expect(find.text('Could not load your restaurants.'), findsOneWidget);
    await tester.tap(find.text('Retry'));
    await tester.pumpAndSettle();
    expect(find.text('You have no accessible restaurants.'), findsOneWidget);
    expect(discoveryCalls, 2);
    await tester.tap(find.text('Sign out'));
    await tester.pumpAndSettle();
  });
}

Future<void> _launch(WidgetTester tester, IdentityTransport transport) async {
  await tester.pumpWidget(
    FoodStockApp(
      api: IdentityApi(Uri.parse('https://foodstock.example'), transport),
    ),
  );
}

Future<void> _submit(WidgetTester tester) async {
  await tester.enterText(find.byType(TextField).first, 'user@example.test');
  await tester.enterText(find.byType(TextField).last, 'synthetic input');
  await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
  await tester.pump();
}

TextField _passwordField(WidgetTester tester) =>
    tester.widget<TextField>(find.byType(TextField).last);
