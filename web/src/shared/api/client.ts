const errorCodes = [
  'VALIDATION_ERROR', 'INVALID_CREDENTIALS', 'UNAUTHENTICATED',
  'RESOURCE_NOT_FOUND', 'INSUFFICIENT_STOCK', 'IDEMPOTENCY_KEY_CONFLICT',
  'IDEMPOTENCY_WAIT_TIMEOUT', 'INTERNAL_ERROR', 'SERVICE_UNAVAILABLE',
] as const;

type ErrorCode = (typeof errorCodes)[number];
type FailureKind = 'path' | 'http' | 'network' | 'protocol' | 'cancelled';
type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export class ApiError extends Error {
  constructor(
    readonly kind: FailureKind,
    readonly status?: number,
    readonly code?: ErrorCode,
  ) {
    super('FoodStock API request failed.');
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: JsonValue;
  token?: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
  expectedStatus?: number;
}

function validatePath(path: string): void {
  const pathname = path.split('?', 1)[0];

  // Contract segments are literals or UUIDs. Reject encoded or ambiguous
  // paths before the browser or a proxy can normalize them.
  if (
    !/^\/(?:auth\/token|me\/restaurant-memberships|restaurants(?:\/[A-Za-z0-9_-]+)*|health)$/.test(pathname) ||
    path.includes('#') ||
    Array.from(path).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)
  ) {
    throw new ApiError('path');
  }

  const parsed = new URL(path, 'https://foodstock.invalid');
  if (parsed.origin !== 'https://foodstock.invalid' || parsed.pathname !== pathname) {
    throw new ApiError('path');
  }
}

function safeErrorCode(value: unknown): ErrorCode | undefined {
  if (typeof value !== 'object' || value === null || !('code' in value)) return undefined;
  return errorCodes.find((code) => code === value.code);
}

function isCancelled(error: unknown, signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted ||
    (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'));
}

export async function requestJson<T>(
  path: string,
  options: RequestOptions,
  isResult: (value: unknown) => value is T,
): Promise<T> {
  validatePath(path);
  const headers = new Headers({ Accept: 'application/json' });
  let body: string | undefined;
  try {
    if (options.body !== undefined) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(options.body);
    }
    if (options.token !== undefined) headers.set('Authorization', `Bearer ${options.token}`);
    if (options.idempotencyKey !== undefined) headers.set('Idempotency-Key', options.idempotencyKey);
  } catch {
    throw new ApiError('protocol');
  }

  let response: Response;
  try {
    response = await fetch(new URL(path, window.location.origin).href, {
      method: options.method ?? 'GET',
      body,
      headers,
      signal: options.signal,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
    });
  } catch (error) {
    throw new ApiError(isCancelled(error, options.signal) ? 'cancelled' : 'network');
  }

  let value: unknown;
  try {
    value = await response.json();
  } catch (error) {
    if (isCancelled(error, options.signal)) throw new ApiError('cancelled');
    throw new ApiError(response.ok ? 'protocol' : 'http', response.status);
  }

  if (!response.ok) throw new ApiError('http', response.status, safeErrorCode(value));
  if (options.expectedStatus !== undefined && response.status !== options.expectedStatus) throw new ApiError('protocol', response.status);
  if (!isResult(value)) throw new ApiError('protocol', response.status);
  return value;
}
