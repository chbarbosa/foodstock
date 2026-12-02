import { scrypt, timingSafeEqual } from 'node:crypto';

const HASH_FORMAT = /^scrypt\$([\w-]{22})\$([\w-]{86})(?![\s\S])/;
const DUMMY_SALT = Buffer.alloc(16);
const DUMMY_HASH = Buffer.alloc(64);

export async function verifyPassword(password: string, storedHash?: string): Promise<boolean> {
  const match = HASH_FORMAT.exec(storedHash ?? '');
  const salt = match ? Buffer.from(match[1], 'base64url') : DUMMY_SALT;
  const expected = match ? Buffer.from(match[2], 'base64url') : DUMMY_HASH;
  const actual = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, expected.length, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
  return timingSafeEqual(actual, expected) && match !== null;
}
