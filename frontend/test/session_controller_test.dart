import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:foodstock/identity_api.dart';
import 'package:foodstock/main.dart';
import 'package:foodstock/session_controller.dart';
import 'package:material_ui/material_ui.dart';

const _unauthenticated = IdentityResponse(401, '{"code":"UNAUTHENTICATED"}');
const _unavailable = IdentityResponse(503, '{"code":"SERVICE_UNAVAILABLE"}');
const _expiry = 'Your session expired. Sign in again.';
const _discoveryError = 'Could not load your restaurants.';

IdentityResponse _memberships(String id) =>
    IdentityResponse(200, '[{"restaurantId":"$id","permissions":[]}]');

class _IdentityFixture {
  final tokens = <Completer<IdentityResponse>>[];
  final discoveries = <Completer<IdentityResponse>>[];
  final bearers = <String?>[];
  final credentials = <Object?>[];

  late final api = IdentityApi(Uri.parse('https://foodstock.example'), _send);

  Future<IdentityResponse> _send(
    Uri uri, {
    required String method,
    required Map<String, String> headers,
    String? body,
  }) {
    final result = Completer<IdentityResponse>();
    switch (uri.path) {
      case '/auth/token':
        credentials.add(jsonDecode(body!));
        tokens.add(result);
      case '/me/restaurant-memberships':
        bearers.add(headers['Authorization']);
        discoveries.add(result);
      default:
        throw StateError('Unexpected request path');
    }
    return result.future;
  }

  void issueToken(String bearer, {int seconds = 60}) {
    tokens.last.complete(
      IdentityResponse(
        200,
        jsonEncode({
          'accessToken': bearer,
          'tokenType': 'Bearer',
          'expiresIn': seconds,
        }),
      ),
    );
  }
}

void main() {
  final staleResults = {
    'success': _memberships('restaurant-a'),
    '401': _unauthenticated,
    '503': _unavailable,
  };

  group('SessionController', () {
    for (final end in ['sign-out', 'expiry']) {
      for (final phase in ['loading', 'loaded']) {
        for (final result in staleResults.entries) {
          final outcome = result.key;
          testWidgets('ignores A $outcome after $end with B $phase', (
            tester,
          ) async {
            final fixture = _IdentityFixture();
            final session = SessionController(fixture.api);
            var notifications = 0;
            session.addListener(() => notifications++);

            final a = session.signIn('a@example.test', 'synthetic');
            fixture.issueToken('token-a', seconds: 1);
            await tester.pump();
            await _endA(session, tester, end);
            expect(session.isSignedIn, isFalse);
            expect(session.message, end == 'expiry' ? _expiry : isNull);

            final b = session.signIn('b@example.test', 'synthetic');
            fixture.issueToken('token-b');
            await tester.pump();
            expect(fixture.bearers, ['Bearer token-a', 'Bearer token-b']);
            if (phase == 'loaded') {
              fixture.discoveries[1].complete(_memberships('restaurant-b'));
              await tester.pump();
            }
            final beforeStaleResult = notifications;
            fixture.discoveries[0].complete(result.value);
            await tester.pump();
            await a;
            expect(notifications, beforeStaleResult);
            expect(session.isSignedIn, isTrue);
            expect(session.isBusy, phase == 'loading');
            expect(session.message, isNull);
            expect(
              session.restaurants,
              phase == 'loaded' ? ['restaurant-b'] : isNull,
            );
            expect(fixture.discoveries, hasLength(2));
            expect(fixture.tokens, hasLength(2));

            if (phase == 'loading') {
              fixture.discoveries[1].complete(_memberships('restaurant-b'));
              await tester.pump();
            }
            await b;
            expect(session.restaurants, ['restaurant-b']);
            session.dispose();
          });
        }
      }
    }

    for (final result in staleResults.entries) {
      final outcome = result.key;
      testWidgets('ignores old $outcome even when the bearer repeats', (
        tester,
      ) async {
        final fixture = _IdentityFixture();
        final session = SessionController(fixture.api);
        final first = session.signIn('user@example.test', 'synthetic');
        fixture.issueToken('same-token');
        await tester.pump();
        session.signOut();

        final second = session.signIn('user@example.test', 'synthetic');
        fixture.issueToken('same-token');
        await tester.pump();
        fixture.discoveries[1].complete(_memberships('restaurant-b'));
        await tester.pump();
        await second;

        fixture.discoveries[0].complete(result.value);
        await tester.pump();
        await first;
        expect(fixture.bearers, ['Bearer same-token', 'Bearer same-token']);
        expect(session.isSignedIn, isTrue);
        expect(session.restaurants, ['restaurant-b']);
        expect(session.message, isNull);
        session.dispose();
      });
    }

    for (final result in [_unauthenticated, _unavailable]) {
      for (final end in ['sign-out', 'expiry']) {
        final status = result.status;
        testWidgets('ignores late $status before a new sign-in after $end', (
          tester,
        ) async {
          final fixture = _IdentityFixture();
          final session = SessionController(fixture.api);
          var notifications = 0;
          session.addListener(() => notifications++);
          final signIn = session.signIn('a@example.test', 'synthetic');
          fixture.issueToken('token-a', seconds: 1);
          await tester.pump();
          await _endA(session, tester, end);
          final afterInvalidation = notifications;
          fixture.discoveries.single.complete(result);
          await tester.pump();
          await signIn;
          expect(notifications, afterInvalidation);
          expect(session.isSignedIn, isFalse);
          expect(session.isBusy, isFalse);
          expect(session.restaurants, isNull);
          expect(session.message, end == 'expiry' ? _expiry : isNull);
          session.dispose();
        });
      }
    }

    for (final aEndsBy401 in [false, true]) {
      for (final bEndsBy401 in [false, true]) {
        testWidgets(
          'only B can expire B (A 401=$aEndsBy401, B 401=$bEndsBy401)',
          (tester) async {
            final fixture = _IdentityFixture();
            final session = SessionController(fixture.api);
            var notifications = 0;
            session.addListener(() => notifications++);
            final a = session.signIn('a@example.test', 'synthetic');
            fixture.issueToken('token-a', seconds: 2);
            await tester.pump();
            await tester.pump(const Duration(seconds: 1));
            fixture.discoveries[0].complete(
              aEndsBy401 ? _unauthenticated : _memberships('restaurant-a'),
            );
            await tester.pump();
            await a;
            if (!aEndsBy401) session.signOut();

            final b = session.signIn('b@example.test', 'synthetic');
            fixture.issueToken('token-b', seconds: 4);
            await tester.pump();
            if (!bEndsBy401) {
              fixture.discoveries[1].complete(_memberships('restaurant-b'));
              await tester.pump();
            }
            final beforeADeadline = notifications;
            await tester.pump(const Duration(seconds: 2));
            expect(notifications, beforeADeadline);
            expect(session.isSignedIn, isTrue);
            expect(session.message, isNull);
            if (bEndsBy401) {
              fixture.discoveries[1].complete(_unauthenticated);
              await tester.pump();
            }
            await tester.pump(const Duration(seconds: 2));
            await b;
            await session.retryDiscovery();
            expect(notifications, beforeADeadline + 1);
            expect(session.isSignedIn, isFalse);
            expect(session.isBusy, isFalse);
            expect(session.restaurants, isNull);
            expect(session.message, _expiry);
            expect(fixture.discoveries, hasLength(2));
            session.dispose();
          },
        );
      }
    }

    for (final timesOut in [false, true]) {
      testWidgets('current discovery can retry (timeout=$timesOut)', (
        tester,
      ) async {
        final fixture = _IdentityFixture();
        final session = SessionController(fixture.api);
        final signIn = session.signIn('a@example.test', 'synthetic');
        fixture.issueToken('token-a');
        await tester.pump();

        if (timesOut) {
          await tester.pump(const Duration(seconds: 15));
          fixture.discoveries[0].complete(_memberships('timed-out-result'));
        } else {
          fixture.discoveries[0].completeError(Exception('transport failed'));
        }
        await tester.pump();
        await signIn;
        expect(session.isSignedIn, isTrue);
        expect(session.isBusy, isFalse);
        expect(session.message, _discoveryError);

        final retry = session.retryDiscovery();
        expect(session.isBusy, isTrue);
        expect(session.message, isNull);
        fixture.discoveries[1].complete(_memberships('restaurant-a'));
        await tester.pump();
        await retry;
        expect(session.isBusy, isFalse);
        expect(session.message, isNull);
        expect(session.restaurants, ['restaurant-a']);
        expect(fixture.bearers, ['Bearer token-a', 'Bearer token-a']);
        session.dispose();
      });
    }
  });

  group('FoodStockApp session screens', () {
    for (final result in staleResults.entries) {
      final outcome = result.key;
      testWidgets('keeps B visible after stale A $outcome', (tester) async {
        await _checkSwitch(tester, result.value);
      });
    }

    testWidgets('keeps B visible when an old Retry completes', (tester) async {
      await _checkSwitch(tester, _memberships('restaurant-a'), fromRetry: true);
    });

    for (final phase in ['sign-in', 'discovery']) {
      for (final succeeds in [false, true]) {
        testWidgets('unmount during $phase (success=$succeeds)', (
          tester,
        ) async {
          final fixture = _IdentityFixture();
          await tester.pumpWidget(FoodStockApp(api: fixture.api));
          await _submit(tester, 'a@example.test');
          if (phase == 'discovery') {
            fixture.issueToken('token-a', seconds: 5);
            await tester.pump();
          }

          await tester.pumpWidget(const SizedBox.shrink());
          if (phase == 'discovery') {
            fixture.discoveries.single.complete(
              succeeds ? _memberships('restaurant-a') : _unauthenticated,
            );
          } else if (succeeds) {
            fixture.issueToken('token-a', seconds: 5);
          } else {
            fixture.tokens.single.complete(_unavailable);
          }
          await tester.pump();
          expect(fixture.discoveries, hasLength(phase == 'discovery' ? 1 : 0));
          await tester.pumpWidget(FoodStockApp(api: fixture.api));
          await tester.pump(const Duration(seconds: 6));
          expect(find.byType(TextField), findsNWidgets(2));
          expect(find.text(_expiry), findsNothing);
          expect(find.text('restaurant-a'), findsNothing);
          expect(tester.takeException(), isNull);
        });
      }
    }

    testWidgets('rebuilds without replacing the pending session', (
      tester,
    ) async {
      final fixture = _IdentityFixture();
      await tester.pumpWidget(FoodStockApp(api: fixture.api));
      await _submit(tester, 'a@example.test');
      fixture.issueToken('token-a');
      await tester.pump();

      await tester.pumpWidget(FoodStockApp(api: fixture.api));
      expect(find.bySemanticsLabel('Loading restaurants'), findsOneWidget);
      expect(fixture.tokens, hasLength(1));
      expect(fixture.discoveries, hasLength(1));
      fixture.discoveries.single.complete(_memberships('restaurant-a'));
      await tester.pumpAndSettle();
      expect(find.text('restaurant-a'), findsOneWidget);
    });

    testWidgets('preserves form validation and suppresses duplicate submit', (
      tester,
    ) async {
      final fixture = _IdentityFixture();
      await tester.pumpWidget(FoodStockApp(api: fixture.api));
      await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
      await tester.pump();
      expect(find.text('Enter your email and password.'), findsOneWidget);
      expect(fixture.tokens, isEmpty);

      await tester.enterText(find.byType(TextField).first, ' a@example.test ');
      final password = find.byType(TextField).last;
      await tester.enterText(password, ' synthetic ');
      final submitPassword = tester.widget<TextField>(password).onSubmitted!;
      await tester.testTextInput.receiveAction(TextInputAction.done);
      submitPassword(' synthetic ');
      await tester.pump();
      expect(fixture.credentials, [
        {'email': 'a@example.test', 'password': ' synthetic '},
      ]);
      expect(tester.widget<TextField>(password).controller!.text, isEmpty);
      expect(find.bySemanticsLabel('Signing in'), findsOneWidget);

      fixture.tokens.single.complete(
        const IdentityResponse(400, '{"code":"VALIDATION_ERROR"}'),
      );
      await tester.pumpAndSettle();
      expect(find.text('Check your email and password.'), findsOneWidget);

      await _submit(tester, 'a@example.test');
      fixture.tokens.last.complete(_unavailable);
      await tester.pumpAndSettle();
      expect(find.text('Could not sign in. Try again.'), findsOneWidget);
      expect(fixture.discoveries, isEmpty);
    });
  });
}

Future<void> _endA(
  SessionController session,
  WidgetTester tester,
  String end,
) async {
  if (end == 'expiry') {
    await tester.pump(const Duration(seconds: 1));
  } else {
    session.signOut();
  }
}

Future<void> _checkSwitch(
  WidgetTester tester,
  IdentityResponse stale, {
  bool fromRetry = false,
}) async {
  final fixture = _IdentityFixture();
  await tester.pumpWidget(FoodStockApp(api: fixture.api));
  await _submit(tester, 'a@example.test');
  fixture.issueToken('token-a');
  await tester.pump();

  if (fromRetry) {
    fixture.discoveries.single.complete(_unavailable);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Retry'));
    await tester.pump();
  }
  final oldDiscovery = fixture.discoveries.last;

  await tester.tap(find.text('Sign out'));
  await tester.pumpAndSettle();
  final email = tester.widget<TextField>(find.byType(TextField).first);
  expect(email.controller!.text, 'a@example.test');
  await _submit(tester, 'b@example.test');
  fixture.issueToken('token-b');
  await tester.pump();
  fixture.discoveries.last.complete(_memberships('restaurant-b'));
  await tester.pumpAndSettle();

  oldDiscovery.complete(stale);
  await tester.pumpAndSettle();
  expect(find.text('restaurant-b'), findsOneWidget);
  expect(find.text('restaurant-a'), findsNothing);
  expect(find.text(_expiry), findsNothing);
  expect(find.text(_discoveryError), findsNothing);
  expect(find.text('Retry'), findsNothing);
  expect(find.byType(TextField), findsNothing);
  expect(fixture.bearers, [
    'Bearer token-a',
    if (fromRetry) 'Bearer token-a',
    'Bearer token-b',
  ]);
}

Future<void> _submit(WidgetTester tester, String email) async {
  await tester.enterText(find.byType(TextField).first, email);
  await tester.enterText(find.byType(TextField).last, 'synthetic');
  await tester.tap(find.widgetWithText(FilledButton, 'Sign in'));
  await tester.pump();
}
