import 'identity_api.dart';

Future<IdentityResponse> sendIdentityRequest(
  Uri uri, {
  required String method,
  required Map<String, String> headers,
  String? body,
}) async => throw IdentityFailure.unavailable;
