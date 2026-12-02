import {
  BadRequestException, Inject, Injectable, NotFoundException, Optional, ServiceUnavailableException,
} from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { RESTAURANT_AUTHORIZATION } from '../shared/authorization';
import type { Permission, RestaurantAuthorization } from '../shared/authorization';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![\s\S])/;

@Injectable()
export class RestaurantService {
  constructor(
    @Optional() @Inject(RESTAURANT_AUTHORIZATION)
    private readonly authorization?: RestaurantAuthorization,
  ) {}

  get(userId: string, restaurantId: string) {
    return this.execute(userId, restaurantId, 'restaurant:read', async (tx) => {
      const restaurant = await tx.restaurant.findUnique({
        where: { id: restaurantId },
        select: { id: true, name: true },
      });
      return this.toResponse(restaurant);
    });
  }

  update(userId: string, restaurantId: string, body: unknown) {
    return this.execute(userId, restaurantId, 'restaurant:update', async (tx) => {
      const name = this.displayName(body);
      const [restaurant] = await tx.restaurant.updateManyAndReturn({
        where: { id: restaurantId },
        data: { name },
        select: { id: true, name: true },
      });
      return this.toResponse(restaurant);
    });
  }

  private execute<T>(
    userId: string,
    restaurantId: string,
    permission: Permission,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    if (!uuid.test(restaurantId)) {
      throw new BadRequestException();
    }
    if (!this.authorization) {
      throw new ServiceUnavailableException();
    }
    return this.authorization.executeAuthorized(userId, restaurantId, permission, operation);
  }

  private displayName(body: unknown): string {
    if (typeof body !== 'object' || body === null || Array.isArray(body) ||
        Object.keys(body).length !== 1 || !Object.hasOwn(body, 'name')) {
      throw new BadRequestException();
    }

    const { name } = body as { name: unknown };
    if (typeof name !== 'string' || !/\S/.test(name) || [...name].length > 120 ||
        /[\uD800-\uDFFF]/u.test(name) || name.includes('\u0000')) {
      throw new BadRequestException();
    }
    return name;
  }

  private toResponse(restaurant: { id: string; name: string } | null | undefined) {
    if (!restaurant) {
      throw new NotFoundException();
    }
    return { restaurantId: restaurant.id, name: restaurant.name };
  }
}
