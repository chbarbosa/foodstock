import { createHmac, timingSafeEqual } from 'node:crypto';
import { unauthenticated, unavailable } from './identity-errors';

export const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![\s\S])/;
const LIFETIME_SECONDS = 900;
const HEADER = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
const COMPACT_TOKEN = /^([\w-]+)\.([\w-]+)\.([\w-]{43})(?![\s\S])/;

function readJson(encoded: string): Record<string, unknown> {
  const bytes = Buffer.from(encoded, 'base64url');
  if (bytes.toString('base64url') !== encoded) throw unauthenticated();
  const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw unauthenticated();
  return value as Record<string, unknown>;
}

export function issueAccessToken(userId: string) {
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({ sub: userId, iat: now, exp: now + LIFETIME_SECONDS }))
    .toString('base64url');
  const input = `${HEADER}.${payload}`;
  const signature = sign(input).toString('base64url');
  return { accessToken: `${input}.${signature}`, tokenType: 'Bearer', expiresIn: LIFETIME_SECONDS };
}

export function verifyAccessToken(token: string): string {
  const match = COMPACT_TOKEN.exec(token);
  if (!match) throw unauthenticated();
  const [, encodedHeader, encodedPayload, encodedSignature] = match;
  const signature = Buffer.from(encodedSignature, 'base64url');
  if (signature.toString('base64url') !== encodedSignature ||
    !timingSafeEqual(signature, sign(`${encodedHeader}.${encodedPayload}`))) {
    throw unauthenticated();
  }

  try {
    const header = readJson(encodedHeader);
    const payload = readJson(encodedPayload);
    const now = Math.floor(Date.now() / 1000);
    if (header.alg !== 'HS256' || Object.hasOwn(header, 'crit') ||
      typeof payload.sub !== 'string' || !CANONICAL_UUID.test(payload.sub) ||
      typeof payload.exp !== 'number' || !Number.isSafeInteger(payload.exp) || payload.exp <= now ||
      (Object.hasOwn(payload, 'nbf') &&
        (typeof payload.nbf !== 'number' || !Number.isSafeInteger(payload.nbf) || payload.nbf > now))) {
      throw unauthenticated();
    }
    return payload.sub;
  } catch {
    throw unauthenticated();
  }
}

function sign(input: string): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw unavailable();
  return createHmac('sha256', secret).update(input).digest();
}
