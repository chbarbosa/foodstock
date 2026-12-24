import { isValidName } from '../../app/restaurantName';

export const readPermission = 'inventory:ingredients:read';
export const pageSize = 20;
export const defaults = { name: '', stock: '', direction: 'asc' };
export type Filters = typeof defaults;

type Ingredient = {
  restaurantId: string;
  ingredientId: string;
  name: string;
  unit: string;
  quantity: string;
  minimumStock: string;
};

export type IngredientPage = {
  content: Ingredient[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
};

// The session adapter owns bearer handling, HTTP 200 enforcement, timeout and expiry.
export type GetIngredients = (
  id: string, filters: Filters, page: number, signal: AbortSignal,
) => Promise<IngredientPage>;

export const identifier = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const decimal = /^(0|[1-9][0-9]{0,11})\.[0-9]{3}$/;
const units = new Set(['UNIT', 'KG', 'G', 'L', 'ML']);

export function listSuffix(filters: Filters, page: number) {
  const params = new URLSearchParams({
    page: String(page), size: String(pageSize), sort: 'name', direction: filters.direction,
  });
  if (filters.name) params.set('name', filters.name);
  if (filters.stock) params.set('lowStock', filters.stock);
  return '/ingredients?' + params;
}

export function isLow(row: Ingredient) {
  return BigInt(row.quantity.replace('.', '')) <= BigInt(row.minimumStock.replace('.', ''));
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validRow(row: unknown, id: string): row is Ingredient {
  return record(row) && Object.keys(row).length === 6 && row.restaurantId === id &&
    typeof row.ingredientId === 'string' && identifier.test(row.ingredientId) &&
    isValidName(row.name) && typeof row.unit === 'string' && units.has(row.unit) &&
    typeof row.quantity === 'string' && decimal.test(row.quantity) &&
    typeof row.minimumStock === 'string' && decimal.test(row.minimumStock);
}

export function pageGuard(id: string, page: number) {
  return (value: unknown): value is IngredientPage => {
    if (!record(value) || Object.keys(value).length !== 5 ||
        value.page !== page || value.size !== pageSize) return false;
    const { content, totalElements, totalPages } = value;
    if (typeof totalElements !== 'number' || !Number.isSafeInteger(totalElements) ||
        totalElements < 0 || totalPages !== Math.ceil(totalElements / pageSize)) return false;
    const expected = Math.max(0, Math.min(pageSize, totalElements - page * pageSize));
    return Array.isArray(content) && content.length === expected &&
      content.every((row: unknown) => validRow(row, id)) &&
      new Set(content.map(row => row.ingredientId)).size === expected;
  };
}
