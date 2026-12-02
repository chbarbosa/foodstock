import { BadRequestException } from '@nestjs/common';
import { InventoryUnit } from '../generated/prisma/enums';

const identifier = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![\s\S])/;
const decimal = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,3})?(?![\s\S])/;
const integer = /^[0-9]+(?![\s\S])/;
const units = new Set<string>(Object.values(InventoryUnit));

export function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && identifier.test(value);
}

export function validateIdentifier(value: string): void {
  if (!isIdentifier(value)) throw new BadRequestException();
}

function displayName(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !/\S/u.test(value) ||
    value.includes('\0') ||
    [...value].length > 120
  ) {
    throw new BadRequestException();
  }
  return value;
}

function fields(value: unknown, expected: readonly string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new BadRequestException();
  }
  if (Object.keys(value).length !== expected.length || !expected.every((key) => Object.hasOwn(value, key))) {
    throw new BadRequestException();
  }
  return value as Record<string, unknown>;
}

export function createIngredientInput(body: unknown) {
  const { name, unit, minimumStock } = fields(body, ['name', 'unit', 'minimumStock']);
  if (typeof unit !== 'string' || !units.has(unit)) throw new BadRequestException();
  if (typeof minimumStock !== 'string' || !decimal.test(minimumStock)) {
    throw new BadRequestException();
  }
  return { name: displayName(name), unit: unit as InventoryUnit, minimumStock };
}

export function renameIngredientInput(body: unknown) {
  return { name: displayName(fields(body, ['name']).name) };
}

function pageInteger(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !integer.test(value)) throw new BadRequestException();
  const parsed = Number(value);
  if (parsed < min || parsed > max) throw new BadRequestException();
  return parsed;
}

export function ingredientListInput(query: Record<string, unknown>) {
  const { page, size, name, lowStock, sort, direction } = query;
  if (sort !== undefined && sort !== 'name') throw new BadRequestException();
  if (direction !== undefined && direction !== 'asc' && direction !== 'desc') {
    throw new BadRequestException();
  }
  if (lowStock !== undefined && lowStock !== 'true' && lowStock !== 'false') {
    throw new BadRequestException();
  }
  return {
    page: pageInteger(page, 0, 0, Number.MAX_SAFE_INTEGER),
    size: pageInteger(size, 20, 1, 50),
    name: name === undefined ? undefined : displayName(name),
    lowStock: lowStock === undefined ? undefined : lowStock === 'true',
    direction: direction ?? 'asc',
  };
}
