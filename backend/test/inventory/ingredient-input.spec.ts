import { BadRequestException } from '@nestjs/common';
import {
  createIngredientInput,
  ingredientListInput,
  renameIngredientInput,
  validateIdentifier,
} from '../../src/inventory/ingredient-input';

describe('ingredient input', () => {
  const create = (minimumStock: unknown) =>
    createIngredientInput({ name: 'Flour', unit: 'KG', minimumStock });

  it.each(['0', '0.001', '12.50', '999999999999.999'])('preserves exact input %s', (value) => {
    expect(create(value).minimumStock).toBe(value);
  });

  it.each([0, 0.1, null, '-1', '+1', '00', '.1', '1.', '1.0000', '1e-3', 'NaN', 'Infinity',
    '1000000000000', '1\n'])('rejects invalid minimum stock %p', (value) => {
    expect(() => create(value)).toThrow(BadRequestException);
  });

  it.each(['UNIT', 'KG', 'G', 'L', 'ML'])('accepts unit %s', (unit) => {
    expect(createIngredientInput({ name: 'Oil', unit, minimumStock: '0' }).unit).toBe(unit);
  });

  it.each([
    { name: 'Flour', unit: 'LB', minimumStock: '0' },
    { name: 'Flour', unit: 'KG', minimumStock: '0', quantity: '1' },
    { name: 'Flour', unit: 'KG' },
  ])('rejects invalid create payload %p', (body) => {
    expect(() => createIngredientInput(body)).toThrow(BadRequestException);
  });

  it('preserves names and counts Unicode characters', () => {
    const name = ` ${'🍋'.repeat(118)} `;
    expect(renameIngredientInput({ name })).toEqual({ name });
    expect(() => renameIngredientInput({ name: name + 'x' })).toThrow(BadRequestException);
  });

  it.each([{}, { name: '\t ' }, { name: 1 }, { name: 'Oil\0' }, { name: 'Oil', unit: 'L' },
    { name: 'Oil', quantity: '0' }, { name: 'Oil', minimumStock: '0' }])(
    'rejects invalid rename payload %p',
    (body) => expect(() => renameIngredientInput(body)).toThrow(BadRequestException),
  );

  it('uses default paging and accepts explicit filters and order', () => {
    expect(ingredientListInput({})).toEqual({
      page: 0, size: 20, direction: 'asc', name: undefined, lowStock: undefined,
    });
    expect(ingredientListInput({ page: '2', size: '50', direction: 'desc', name: '%_\\',
      sort: 'name', lowStock: 'false' })).toEqual({
      page: 2, size: 50, direction: 'desc', name: '%_\\', lowStock: false,
    });
  });

  it.each([{ page: '-1' }, { page: '1.5' }, { page: ['0', '1'] }, { page: '9007199254740992' },
    { size: '0' }, { size: '51' }, { size: '2.5' }, { sort: 'quantity' }, { direction: 'ASC' },
    { lowStock: 'False' }, { name: ' ' }])('rejects invalid list query %p', (query) => {
    expect(() => ingredientListInput(query)).toThrow(BadRequestException);
  });

  it('requires canonical lowercase UUIDs', () => {
    expect(() => validateIdentifier('abcdef00-0000-0000-0000-000000000000')).not.toThrow();
    expect(() => validateIdentifier('ABCDEF00-0000-0000-0000-000000000000')).toThrow(BadRequestException);
    expect(() => validateIdentifier('abcdef00-0000-0000-0000-000000000000\n')).toThrow(BadRequestException);
  });

  it.each(['\uD800', '\uDC00', 'x\uD800\uDC00\uDC00'])('U04 rejects malformed names at all Inventory entry points %j', (name) => {
    expect(() => createIngredientInput({ name, unit: 'KG', minimumStock: '0' })).toThrow(BadRequestException);
    expect(() => renameIngredientInput({ name })).toThrow(BadRequestException);
    expect(() => ingredientListInput({ name })).toThrow(BadRequestException);
  });

  it('U04 preserves supplementary names at all Inventory entry points', () => {
    const name = ' e\u0301\uD83C\uDF4B ';
    expect(createIngredientInput({ name, unit: 'KG', minimumStock: '0.012' }))
      .toEqual({ name, unit: 'KG', minimumStock: '0.012' });
    expect(renameIngredientInput({ name })).toEqual({ name });
    expect(ingredientListInput({ name }).name).toBe(name);
    expect(ingredientListInput({}).name).toBeUndefined();
  });

});
