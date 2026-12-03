import 'dart:js_interop';

import 'identity_api.dart';

@JS('fetch')
external JSPromise<_FetchResponse> _fetch(JSString url, JSObject options);

extension type _FetchResponse(JSObject _) implements JSObject {
  external int get status;
  external JSPromise<JSString> text();
}

Future<IdentityResponse> sendIdentityRequest(
  Uri uri, {
  required String method,
  required Map<String, String> headers,
  String? body,
}) async {
  try {
    final response = await _fetch(
      uri.toString().toJS,
      {
            'method': method,
            'headers': headers,
            'credentials': 'omit',
            'cache': 'no-store',
            'redirect': 'error',
            'body': ?body,
          }.jsify()
          as JSObject,
    ).toDart;
    return IdentityResponse(
      response.status,
      (await response.text().toDart).toDart,
    );
  } catch (_) {
    // Browser fetch failures can be JS objects containing request details.
    throw IdentityFailure.unavailable;
  }
}
