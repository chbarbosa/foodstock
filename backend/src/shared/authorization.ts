import type { Prisma } from '../generated/prisma/client';

export const PERMISSIONS = [
  'restaurant:read',
  'restaurant:update',
  'inventory:ingredients:read',
  'inventory:ingredients:create',
  'inventory:ingredients:update',
  'inventory:movements:create',
  'inventory:movements:read',
  'inventory:thresholds:update',
  'notifications:read',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const RESTAURANT_AUTHORIZATION = Symbol('RESTAURANT_AUTHORIZATION');

export interface RestaurantAuthorization {
  /**
   * Checks current grants for the verified JWT subject before running the operation.
   * Identity sets transaction-local user context before the grant check and restaurant
   * context only after it succeeds. Use the supplied client only within the callback.
   * Resolves after commit. Authorization failures skip the callback, and a rejected
   * operation rolls back. Both context settings expire at transaction end.
   * See docs/api/authorization-contract.md for failure mappings.
   */
  executeAuthorized<T>(
    userId: string,
    restaurantId: string,
    permission: Permission,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T>;
}
