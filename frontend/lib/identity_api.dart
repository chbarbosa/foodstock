import 'dart:convert';

typedef IdentityTransport = Future<IdentityResponse> Function(
  Uri uri, {
  required String method,
  required Map<String, String> headers,
  String? body,
});

class IdentityResponse {
  const IdentityResponse(this.status, this.body);

  final int status;
  final String body;
}

class AccessSession {
  const AccessSession._(this._token, this.expiresIn);

  final String _token;
  final Duration expiresIn;
}

enum IdentityFailure implements Exception {
  invalidCredentials,
  invalidInput,
  expiredSession,
  unavailable,
}

class IdentityApi {
  const IdentityApi(this.origin, this.transport);

  final Uri origin;
  final IdentityTransport transport;

  Future<AccessSession> signIn(String email, String password) async {
    final response = await _request(
      '/auth/token',
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'email': email, 'password': password}),
    );

    if (response.status == 400) {
      throw switch (_decode(response.body)) {
        {'code': 'INVALID_CREDENTIALS'} => IdentityFailure.invalidCredentials,
        {'code': 'VALIDATION_ERROR'} => IdentityFailure.invalidInput,
        _ => IdentityFailure.unavailable,
      };
    }
    if (response.status != 200) throw IdentityFailure.unavailable;
    if (_decode(response.body)
        case {
          'accessToken': final String token,
          'tokenType': 'Bearer',
          'expiresIn': final int seconds,
        }
        when token.isNotEmpty && seconds > 0) {
      return AccessSession._(token, Duration(seconds: seconds));
    }
    throw IdentityFailure.unavailable;
  }

  Future<List<String>> restaurantIds(AccessSession session) async {
    final response = await _request(
      '/me/restaurant-memberships',
      method: 'GET',
      headers: {'Authorization': 'Bearer ${session._token}'},
    );

    if (response.status == 401) throw IdentityFailure.expiredSession;
    if (response.status != 200) throw IdentityFailure.unavailable;
    final decoded = _decode(response.body);
    if (decoded is! List<Object?>) throw IdentityFailure.unavailable;

    return [
      for (final membership in decoded)
        if (membership case {'restaurantId': final String id}
            when id.isNotEmpty)
          id
        else
          throw IdentityFailure.unavailable,
    ];
  }

  Future<IdentityResponse> _request(
    String path, {
    required String method,
    required Map<String, String> headers,
    String? body,
  }) async {
    try {
      return await transport(
        origin.resolve(path),
        method: method,
        headers: headers,
        body: body,
      ).timeout(const Duration(seconds: 15));
    } on Exception {
      throw IdentityFailure.unavailable;
    }
  }

  Object? _decode(String body) {
    try {
      return jsonDecode(body);
    } on FormatException {
      throw IdentityFailure.unavailable;
    }
  }
}
