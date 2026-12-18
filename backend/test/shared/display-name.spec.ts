import { BadRequestException } from '@nestjs/common';
import { validateDisplayName } from '../../src/shared/display-name';

describe('F06 shared display name', () => {
  it.each([
    '\uD800', '\uDBFF', '\uDC00', '\uDFFF', '\uD800\uDBFF', '\uDC00\uDFFF',
    '\uDC00\uD800', '\uD800x\uDC00', '\uD800\uDC00\uD800', '\uDC00\uD800\uDC00',
    'x\uD800y', 'x\uDC00',
  ])('U01 rejects malformed UTF-16 %j', (name) => {
    expect(() => validateDisplayName(name)).toThrow(BadRequestException);
  });

  it.each([
    'x', '\u00e9', 'e\u0301', '\uD800\uDC00', '\uDBFF\uDFFF', '\uD83C\uDF4B',
    ' x\uD83C\uDF4B  ', '\uD83C\uDF4B'.repeat(120), 'x'.repeat(119) + '\uD800\uDC00', '\uFFFD',
  ])('U02 preserves valid name %j', (name) => {
    expect(validateDisplayName(name)).toBe(name);
  });

  it.each(['x'.repeat(121), '\uD800\uDC00'.repeat(121)])('U02 rejects 121 code points', (name) => {
    expect(() => validateDisplayName(name)).toThrow(BadRequestException);
  });

  it.each(['', ' \t\u00a0', null, undefined, 1, false, [], {}, 'x\0y'])(
    'U03 rejects invalid value %p', (name) => {
      expect(() => validateDisplayName(name)).toThrow(BadRequestException);
    },
  );
});
