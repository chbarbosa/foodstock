import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:foodstock/identity_api.dart';

void main() {
  late HttpServer server;
  late HttpClient client;
  late IdentityApi api;
  late List<
    ({
      String method,
      String path,
      String? authorization,
      String? contentType,
      String body,
    })
  >
  requests;
  late List<IdentityResponse> responses;

  setUp(() async {
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    client = HttpClient();
    requests = [];
    responses = [];
    server.listen((request) async {
      requests.add((
        method: request.method,
        path: request.uri.toString(),
        authorization: request.headers.value(HttpHeaders.authorizationHeader),
        contentType: request.headers.value(HttpHeaders.contentTypeHeader),
        body: await utf8.decoder.bind(request).join(),
      ));
      final response = responses.removeAt(0);
      request.response
        ..statusCode = response.status
        ..headers.contentType = ContentType.json
        ..write(response.body);
      await request.response.close();
    });

    api = IdentityApi(
      Uri(scheme: 'http', host: server.address.address, port: server.port),
      (uri, {required method, required headers, body}) async {
        final request = await client.openUrl(method, uri);
        headers.forEach(request.headers.set);
        if (body != null) request.write(body);
        final response = await request.close();
        return IdentityResponse(
          response.statusCode,
          await utf8.decoder.bind(response).join(),
        );
      },
    );
  });

  tearDown(() async {
    client.close(force: true);
    await server.close(force: true);
  });

  const token = IdentityResponse(
    200,
    '{"accessToken":"fixture-token","tokenType":"Bearer","expiresIn":60}',
  );

  test(
    'posts JSON credentials and discovers memberships with the issued bearer',
    () async {
      responses.addAll([
        token,
        const IdentityResponse(
          200,
          '[{"restaurantId":"restaurant-a","permissions":["restaurant:read"]}]',
        ),
      ]);
      final session = await api.signIn(
        'user@example.test',
        ' input with spaces ',
      );
      expect(session.expiresIn, const Duration(minutes: 1));
      expect(await api.restaurantIds(session), ['restaurant-a']);
      expect(requests, hasLength(2));
      expect(requests[0].method, 'POST');
      expect(requests[0].path, '/auth/token');
      expect(requests[0].contentType, 'application/json');
      expect(requests[0].authorization, isNull);
      expect(jsonDecode(requests[0].body), {
        'email': 'user@example.test',
        'password': ' input with spaces ',
      });
      expect(requests[1].method, 'GET');
      expect(requests[1].path, '/me/restaurant-memberships');
      expect(requests[1].authorization, 'Bearer fixture-token');
      expect(requests[1].body, isEmpty);
    },
  );

  test('distinguishes both token 400 responses by code', () async {
    responses.addAll([
      const IdentityResponse(400, '{"code":"INVALID_CREDENTIALS"}'),
      const IdentityResponse(400, '{"code":"VALIDATION_ERROR"}'),
    ]);
    await expectLater(
      api.signIn('user@example.test', 'invalid input'),
      throwsA(IdentityFailure.invalidCredentials),
    );
    await expectLater(
      api.signIn('invalid', 'input'),
      throwsA(IdentityFailure.invalidInput),
    );
  });

  test('treats a protected 401 as expiry and a 503 as unavailable', () async {
    responses.addAll([
      token,
      const IdentityResponse(401, '{"code":"UNAUTHENTICATED"}'),
      const IdentityResponse(503, '{"code":"SERVICE_UNAVAILABLE"}'),
    ]);
    final session = await api.signIn('user@example.test', 'synthetic input');
    await expectLater(
      api.restaurantIds(session),
      throwsA(IdentityFailure.expiredSession),
    );
    await expectLater(
      api.restaurantIds(session),
      throwsA(IdentityFailure.unavailable),
    );
  });
}
