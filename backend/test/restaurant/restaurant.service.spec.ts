import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '../../src/generated/prisma/client';
import { RestaurantService } from '../../src/restaurant/restaurant.service';
import type { Permission } from '../../src/shared/authorization';
import { mockRestaurantAuthorization } from '../support/authorization.mock';

const userId = '00000000-0000-0000-0000-000000000001';
const restaurantId = '10000000-0000-0000-0000-000000000001';
const otherId = '10000000-0000-0000-0000-000000000002';

function fixture(permission: Permission) {
  const findUnique = jest.fn();
  const updateManyAndReturn = jest.fn();
  const tx = { restaurant: { findUnique, updateManyAndReturn } } as unknown as Prisma.TransactionClient;
  const authorization = mockRestaurantAuthorization({ userId, restaurantId, permission }, tx).useValue;
  const execute = jest.spyOn(authorization, 'executeAuthorized');
  return { service: new RestaurantService(authorization), execute, findUnique, updateManyAndReturn };
}

describe('RestaurantService', () => {
  it('uses only the authorized transaction for reads and returns the public representation', async () => {
    const { service, execute, findUnique, updateManyAndReturn } = fixture('restaurant:read');
    findUnique.mockResolvedValue({ id: restaurantId, name: 'Kitchen', privateField: 'unused' });
    await expect(service.get(userId, restaurantId)).resolves.toEqual({ restaurantId, name: 'Kitchen' });
    expect(execute).toHaveBeenCalledWith(userId, restaurantId, 'restaurant:read', expect.any(Function));
    expect(findUnique).toHaveBeenCalledWith({ where: { id: restaurantId }, select: { id: true, name: true } });
    expect(updateManyAndReturn).not.toHaveBeenCalled();
  });

  it.each(['x', '  Kitchen  ', '🍽'.repeat(120)])('preserves the valid name %s', async (name) => {
    const { service, execute, findUnique, updateManyAndReturn } = fixture('restaurant:update');
    updateManyAndReturn.mockResolvedValue([{ id: restaurantId, name }]);
    await expect(service.update(userId, restaurantId, { name })).resolves.toEqual({ restaurantId, name });
    expect(execute).toHaveBeenCalledWith(userId, restaurantId, 'restaurant:update', expect.any(Function));
    expect(updateManyAndReturn).toHaveBeenCalledWith({
      where: { id: restaurantId }, data: { name }, select: { id: true, name: true },
    });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it.each([
    undefined, null, [], 'Kitchen', {}, { name: 7 }, { name: '' }, { name: ' \t\u00a0' },
    { name: 'a'.repeat(121) }, { name: '🍽'.repeat(121) }, { name: 'a\u0000b' },
    { name: '\ud800' }, { name: 'Kitchen', restaurantId: otherId },
  ].map((body, index) => [index, body]))('rejects invalid body #%s after authorization', async (_, body) => {
    const { service, execute, updateManyAndReturn } = fixture('restaurant:update');
    await expect(service.update(userId, restaurantId, body)).rejects.toBeInstanceOf(BadRequestException);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(updateManyAndReturn).not.toHaveBeenCalled();
  });

  it.each(['not-a-uuid', 'A0000000-0000-0000-0000-000000000001', `${restaurantId}\n`])(
    'rejects invalid identifier %j before authorization', (id) => {
      const { service, execute } = fixture('restaurant:read');
      expect(() => service.get(userId, id)).toThrow(BadRequestException);
      expect(execute).not.toHaveBeenCalled();
    },
  );

  it('does not access denied tenants or validate their update bodies', async () => {
    const { service, findUnique, updateManyAndReturn } = fixture('restaurant:read');
    await expect(service.get(userId, otherId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update(userId, restaurantId, {})).rejects.toBeInstanceOf(NotFoundException);
    expect(findUnique).not.toHaveBeenCalled();
    expect(updateManyAndReturn).not.toHaveBeenCalled();
  });

  it('treats missing and RLS-hidden rows as not found', async () => {
    const read = fixture('restaurant:read');
    read.findUnique.mockResolvedValue(null);
    await expect(read.service.get(userId, restaurantId)).rejects.toBeInstanceOf(NotFoundException);

    const write = fixture('restaurant:update');
    write.updateManyAndReturn.mockResolvedValue([]);
    await expect(write.service.update(userId, restaurantId, { name: 'Kitchen' }))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('fails closed while the Identity authorization provider is absent', () => {
    expect(() => new RestaurantService().get(userId, restaurantId)).toThrow(ServiceUnavailableException);
  });

  it.each(['\uDC00', '\uDC00\uD800', 'x\uD800\uDC00\uDC00'])('U04 rejects malformed name %j after authorization', async (name) => {
    const { service, execute, updateManyAndReturn } = fixture('restaurant:update');
    await expect(service.update(userId, restaurantId, { name })).rejects.toBeInstanceOf(BadRequestException);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(updateManyAndReturn).not.toHaveBeenCalled();
  });

  it('U04 preserves mixed supplementary and decomposed name', async () => {
    const { service, updateManyAndReturn } = fixture('restaurant:update');
    const name = ' e\u0301\uD83C\uDF4B ';
    updateManyAndReturn.mockResolvedValue([{ id: restaurantId, name }]);
    await expect(service.update(userId, restaurantId, { name })).resolves.toEqual({ restaurantId, name });
    expect(updateManyAndReturn).toHaveBeenCalledWith({
      where: { id: restaurantId }, data: { name }, select: { id: true, name: true },
    });
  });

});
