import type { Prisma } from '../src/generated/prisma/client';
import { RESTAURANT_AUTHORIZATION } from '../src/shared/authorization';
import { mockRestaurantAuthorization } from './support/authorization.mock';

const grant = { userId: 'user-a', restaurantId: 'restaurant-a', permission: 'restaurant:read' } as const;
const tx = {} as Prisma.TransactionClient;

describe('mockRestaurantAuthorization', () => {
  const provider = mockRestaurantAuthorization(grant, tx);

  it('provides the shared token and returns the operation result', async () => {
    const operation = jest.fn<Promise<string>, [Prisma.TransactionClient]>().mockResolvedValue('result');

    expect(provider.provide).toBe(RESTAURANT_AUTHORIZATION);
    await expect(provider.useValue.executeAuthorized(
      grant.userId, grant.restaurantId, grant.permission, operation,
    )).resolves.toBe('result');
    expect(operation).toHaveBeenCalledTimes(1);
    expect(operation).toHaveBeenCalledWith(tx);
  });

  it.each([
    { ...grant, userId: 'user-b' },
    { ...grant, restaurantId: 'restaurant-b' },
    { ...grant, permission: 'restaurant:update' as const },
  ])('denies a mismatched grant ($userId, $restaurantId, $permission)', async (request) => {
    const operation = jest.fn();

    await expect(provider.useValue.executeAuthorized(
      request.userId, request.restaurantId, request.permission, operation,
    )).rejects.toMatchObject({ status: 404, response: { code: 'RESOURCE_NOT_FOUND' } });
    expect(operation).not.toHaveBeenCalled();
  });
});
