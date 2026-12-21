import { spawnSync } from 'node:child_process';

test('enforces module boundaries with the CI ESLint configuration', () => {
  const result = spawnSync(process.execPath, ['test/architecture-boundaries.mjs'], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });
  expect(`${result.stdout}\n${result.stderr}`).toContain('Architecture boundary scenarios passed.');
  expect(result.status).toBe(0);
});
