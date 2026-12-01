import { NotFoundException } from '@nestjs/common';
import type { ValueProvider } from '@nestjs/common';
import type { Prisma } from '../../src/generated/prisma/client';
import { RESTAURANT_AUTHORIZATION } from '../../src/shared/authorization';
import type { Permission, RestaurantAuthorization } from '../../src/shared/authorization';

/** Supplies a single synthetic grant to a Nest testing module. Use a fixture client. */
export function mockRestaurantAuthorization(
  grant: { userId: string; restaurantId: string; permission: Permission },
  tx: Prisma.TransactionClient,
): ValueProvider<RestaurantAuthorization> {
  return {
    provide: RESTAURANT_AUTHORIZATION,
    useValue: {
      async executeAuthorized(userId, restaurantId, permission, operation) {
        if (
          userId !== grant.userId ||
          restaurantId !== grant.restaurantId ||
          permission !== grant.permission
        ) {
          throw new NotFoundException({
            code: 'RESOURCE_NOT_FOUND',
            message: 'Resource not found.',
          });
        }

        return operation(tx);
      },
    },
  };
}
