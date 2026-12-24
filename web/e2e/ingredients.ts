import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

// The guarded P12 fixture contains Flour in A and Rice in B. The 41 low
// rows below have identical names and quantities that identify their ID order.
export const ingredientFixtures = `
  INSERT INTO public.ingredients (id, restaurant_id, name, unit, quantity, minimum_stock)
  SELECT ('60000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid,
    '10000000-0000-0000-0000-000000000001', 'Mix %_&+ citrus', 'G', i, 41
  FROM generate_series(1, 42) AS i;
`;

export async function browseIngredients(page: Page, restaurant: string, width: number) {
  await page.setViewportSize({ width, height: 800 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const press = (name: string) => button(name).press('Enter');
  await press(restaurant);
  await press('Ingredients');
  const list = page.getByRole('region', { name: 'Ingredients', exact: true });
  const status = list.getByRole('status');
  await expect(status).toHaveText('43 results. Page 1 of 3.');
  await expect(list.getByLabel('Ingredient name')).toBeFocused();
  await expect(list.getByText('Rice')).toHaveCount(0);
  await press('Edit');
  const draft = page.getByLabel('Restaurant name');
  await draft.fill('Unsubmitted draft');
  const name = list.getByLabel('Ingredient name');
  await name.focus();
  await page.keyboard.type('mIx %_&+ ');
  await page.keyboard.press('Tab');
  await expect(list.getByLabel('Stock')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  await expect(list.getByLabel('Name order')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button('Apply')).toBeFocused();
  await page.keyboard.press('Enter');
  for (const descending of [false, true]) {
    if (descending) {
      await list.getByLabel('Name order').press('ArrowDown');
      await press('Apply');
    }
    for (const index of [0, 1, 2]) {
      if (index) {
        await page.keyboard.press('Tab');
        if (index === 1) {
          await expect(button('Clear')).toBeFocused();
          await page.keyboard.press('Tab');
        }
        await expect(list.getByRole('region', { name: 'Ingredient results' })).toBeFocused();
        await page.keyboard.press('Tab');
        if (index === 2) {
          await expect(button('Previous')).toBeFocused();
          await page.keyboard.press('Tab');
        }
        await expect(button('Next')).toBeFocused();
        await page.keyboard.press('Enter');
      }
      await expect(status).toHaveText('41 results. Page ' + (index + 1) + ' of 3.');
      if (index) await expect(status).toBeFocused();
      const count = index === 2 ? 1 : 20;
      await expect(list.locator('tbody tr td:first-of-type')).toHaveText(
        Array.from({ length: count }, (_, i) =>
          (descending ? 41 - index * 20 - i : index * 20 + i + 1) + '.000'),
      );
      await expect(list.getByRole('cell', { name: 'Low' })).toHaveCount(count);
      if (index === 0) await expect(button('Previous')).toBeDisabled();
    }
    await expect(button('Next')).toBeDisabled();
  }
  await list.getByLabel('Stock').press('ArrowDown');
  await press('Apply');
  await expect(status).toHaveText('1 result. Page 1 of 1.');
  await expect(list.getByRole('cell', { name: '42.000' })).toBeVisible();
  await press('Clear');
  await expect(status).toHaveText('43 results. Page 1 of 3.');
  await expect(name).toHaveValue('');
  await expect(button(restaurant)).toHaveAttribute('aria-pressed', 'true');
  await expect(draft).toHaveValue('Unsubmitted draft');
  await press('Cancel');
  await press('Edit');
  await expect(draft).not.toHaveValue('Unsubmitted draft');
  const saved = 'Kitchen ' + width;
  await draft.fill(saved);
  await press('Save');
  await expect(page.getByRole('heading', { name: saved })).toBeVisible();
  await expect(status).toHaveText('43 results. Page 1 of 3.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(list.getByRole('region', { name: 'Ingredient results' })).toHaveAttribute('tabindex', '0');
}
