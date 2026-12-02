import {
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Ingredient, Prisma } from '../generated/prisma/client';
import { RESTAURANT_AUTHORIZATION } from '../shared/authorization';
import type { Permission, RestaurantAuthorization } from '../shared/authorization';
import {
  createIngredientInput,
  ingredientListInput,
  renameIngredientInput,
  validateIdentifier,
} from './ingredient-input';

function ingredientResponse(row: Ingredient) {
  return {
    ingredientId: row.id,
    restaurantId: row.restaurantId,
    name: row.name,
    unit: row.unit,
    quantity: row.quantity.toFixed(3),
    minimumStock: row.minimumStock.toFixed(3),
  };
}

type IngredientResponse = ReturnType<typeof ingredientResponse>;
type ListInput = ReturnType<typeof ingredientListInput>;

async function listPage(tx: Prisma.TransactionClient, restaurantId: string, input: ListInput) {
  const { name, lowStock, direction, page, size } = input;
  const descending = direction === 'desc';
  const offset = BigInt(page) * BigInt(size);

  // Count and page share a statement snapshot, including when the page is empty.
  const [result] = await tx.$queryRaw<{ total: bigint; content: IngredientResponse[] }[]>`
    WITH filters AS (
      SELECT ${name ?? null}::text AS fragment, ${lowStock ?? null}::boolean AS low_stock
    ), matching AS NOT MATERIALIZED (
      SELECT id, restaurant_id, name, unit, quantity, minimum_stock
      FROM public.ingredients CROSS JOIN filters
      WHERE restaurant_id = ${restaurantId}::uuid
        AND (fragment IS NULL OR strpos(lower(name), lower(fragment)) > 0)
        AND (low_stock IS NULL OR (quantity <= minimum_stock) = low_stock)
    ), paged AS (
      SELECT *, CASE WHEN ${descending} THEN name END AS descending_name,
        CASE WHEN ${descending} THEN id END AS descending_id
      FROM matching
      ORDER BY descending_name DESC, descending_id DESC, name ASC, id ASC
      LIMIT ${size} OFFSET ${offset}
    )
    SELECT (SELECT count(*) FROM matching) AS total,
      COALESCE(jsonb_agg(jsonb_build_object(
        'ingredientId', id, 'restaurantId', restaurant_id, 'name', name, 'unit', unit,
        'quantity', quantity::text, 'minimumStock', minimum_stock::text
      ) ORDER BY descending_name DESC, descending_id DESC, name ASC, id ASC), '[]'::jsonb) AS content
    FROM paged
  `;
  const totalElements = Number(result.total);
  return { content: result.content, page, size, totalElements, totalPages: Math.ceil(totalElements / size) };
}

@Injectable()
export class IngredientsService {
  constructor(
    // Until Identity exports the provider, keep application startup available and fail closed.
    @Optional() @Inject(RESTAURANT_AUTHORIZATION)
    private readonly authorization?: RestaurantAuthorization,
  ) {}

  list(userId: string, restaurantId: string, query: Record<string, unknown>) {
    return this.authorize(userId, restaurantId, 'inventory:ingredients:read', (tx) =>
      listPage(tx, restaurantId, ingredientListInput(query)),
    );
  }

  create(userId: string, restaurantId: string, body: unknown) {
    return this.authorize(userId, restaurantId, 'inventory:ingredients:create', async (tx) => {
      const { name, unit, minimumStock } = createIngredientInput(body);
      // PostgreSQL initializes quantity to zero without requiring INSERT access to that column.
      const [row] = await tx.$queryRaw<Ingredient[]>`
        INSERT INTO public.ingredients (restaurant_id, name, unit, minimum_stock)
        VALUES (${restaurantId}::uuid, ${name}, ${unit}::public.inventory_unit, ${minimumStock}::numeric)
        RETURNING id, restaurant_id AS "restaurantId", name, unit::text AS unit,
          quantity, minimum_stock AS "minimumStock"
      `;
      return ingredientResponse(row);
    });
  }

  get(userId: string, restaurantId: string, ingredientId: string) {
    return this.authorize(userId, restaurantId, 'inventory:ingredients:read', async (tx) => {
      validateIdentifier(ingredientId);
      const row = await tx.ingredient.findUnique({
        where: { restaurantId_id: { restaurantId, id: ingredientId } },
      });
      if (!row) throw new NotFoundException();
      return ingredientResponse(row);
    });
  }

  rename(userId: string, restaurantId: string, ingredientId: string, body: unknown) {
    return this.authorize(userId, restaurantId, 'inventory:ingredients:update', async (tx) => {
      validateIdentifier(ingredientId);
      const data = renameIngredientInput(body);
      const [row] = await tx.ingredient.updateManyAndReturn({
        where: { restaurantId, id: ingredientId },
        data,
      });
      if (!row) throw new NotFoundException();
      return ingredientResponse(row);
    });
  }

  private async authorize<T>(
    userId: string,
    restaurantId: string,
    permission: Permission,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    validateIdentifier(restaurantId);
    if (!this.authorization) throw new ServiceUnavailableException();
    return this.authorization.executeAuthorized(userId, restaurantId, permission, operation);
  }
}
