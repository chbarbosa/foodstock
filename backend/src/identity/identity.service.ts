import { Injectable } from '@nestjs/common';
import type { MembershipRole, Prisma } from '../generated/prisma/client';
import { PERMISSIONS } from '../shared/authorization';
import type { Permission, RestaurantAuthorization } from '../shared/authorization';
import { IdentityDatabase } from './identity-database';
import { databaseError, IdentityError, resourceNotFound, unauthenticated } from './identity-errors';
import { verifyPassword } from './identity-passwords';
import { CANONICAL_UUID, issueAccessToken } from './identity-tokens';

const ROLE_PERMISSIONS: Record<MembershipRole, readonly Permission[]> = {
  MANAGER: [...PERMISSIONS],
  EMPLOYEE: [
    'restaurant:read',
    'inventory:ingredients:read',
    'inventory:movements:create',
    'inventory:movements:read',
    'notifications:read',
  ],
};

type Credential = { user_id: string; password_hash: string };

async function setUserContext(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  if (!CANONICAL_UUID.test(userId)) throw unauthenticated();
  await tx.$queryRaw`SELECT pg_catalog.set_config('app.user_id', ${userId}, true)`;
}

@Injectable()
export class IdentityService implements RestaurantAuthorization {
  constructor(private readonly database: IdentityDatabase) {}

  async createAccessToken(email: string, password: string) {
    try {
      const [credential] = await this.database.getClient().$queryRaw<Credential[]>`
        SELECT user_id, password_hash FROM public.lookup_auth_credentials(${email}::text)`;
      const valid = await verifyPassword(password, credential?.password_hash);
      if (!credential || !valid) throw new IdentityError(400, 'INVALID_CREDENTIALS', 'Invalid credentials.');
      return issueAccessToken(credential.user_id);
    } catch (error) {
      throw databaseError(error);
    }
  }

  async listMemberships(userId: string) {
    try {
      return await this.database.getClient().$transaction(async (tx) => {
        await setUserContext(tx, userId);
        const memberships = await tx.membership.findMany({
          where: { userId },
          select: { restaurantId: true, role: true },
          orderBy: { restaurantId: 'asc' },
        });
        return memberships.map(({ restaurantId, role }) => ({
          restaurantId,
          permissions: [...ROLE_PERMISSIONS[role]],
        }));
      });
    } catch (error) {
      throw databaseError(error);
    }
  }

  async executeAuthorized<T>(
    userId: string,
    restaurantId: string,
    permission: Permission,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!CANONICAL_UUID.test(restaurantId)) throw resourceNotFound();
    let operationRejected = false;
    try {
      return await this.database.getClient().$transaction(async (tx) => {
        await setUserContext(tx, userId);
        const membership = await tx.membership.findUnique({
          where: { userId_restaurantId: { userId, restaurantId } },
          select: { role: true },
        });
        if (!membership || !ROLE_PERMISSIONS[membership.role]?.includes(permission)) throw resourceNotFound();

        await tx.$queryRaw`SELECT pg_catalog.set_config('app.restaurant_id', ${restaurantId}, true)`;
        try {
          return await operation(tx);
        } catch (error) {
          operationRejected = true;
          throw error;
        }
      });
    } catch (error) {
      if (operationRejected) throw error;
      throw databaseError(error);
    }
  }
}
