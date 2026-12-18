import { BadRequestException } from '@nestjs/common';

export function validateDisplayName(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !/\S/u.test(value) ||
    value.includes('\0') ||
    /[\uD800-\uDFFF]/u.test(value) ||
    [...value].length > 120
  ) {
    throw new BadRequestException();
  }
  return value;
}
