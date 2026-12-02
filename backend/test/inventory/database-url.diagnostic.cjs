const { existsSync } = require('node:fs');
const nodeProcess = require('node:process');

// Run as setupFilesAfterEnv and select this probe with --testNamePattern.
// Mirror assignedDatabase() without creating a client or logging any URL values.
test('diagnoses the assigned Inventory DATABASE_URL', () => {
  const nodeBefore = nodeProcess.env.DATABASE_URL;
  const jestBefore = process.env.DATABASE_URL;
  const envFileExists = existsSync('.env');
  let envFileLoad = 'skipped';
  if (!jestBefore && envFileExists) {
    try {
      process.loadEnvFile('.env');
      envFileLoad = 'completed';
    } catch {
      envFileLoad = 'threw';
    }
  }

  const connectionString = process.env.DATABASE_URL;
  const url = URL.parse(connectionString ?? '');
  const checks = [
    ['DATABASE_URL is nonempty', Boolean(connectionString)],
    ['URL.parse returns a URL', Boolean(url)],
    ['protocol is postgresql:', url?.protocol === 'postgresql:'],
    ['hostname is 127.0.0.1', url?.hostname === '127.0.0.1'],
    ['port is explicitly 5432', url?.port === '5432'],
    ['path is /foodstock_inventory_test', url?.pathname === '/foodstock_inventory_test'],
    ['username is foodstock_inventory_runtime', url?.username === 'foodstock_inventory_runtime'],
    ['first schema parameter is public', url?.searchParams.get('schema') === 'public'],
  ];
  const failed = checks.filter(([, passed]) => !passed).map(([label]) => label);

  console.log(JSON.stringify({
    workingDirectory: process.cwd(),
    nodeHadNonemptyValue: Boolean(nodeBefore),
    jestHadNonemptyValue: Boolean(jestBefore),
    nodeAndJestValuesMatchedBeforeLoad: nodeBefore === jestBefore,
    envFileExists,
    envFileLoad,
    nodeHasNonemptyValueAfterLoad: Boolean(nodeProcess.env.DATABASE_URL),
    jestHasNonemptyValueAfterLoad: Boolean(connectionString),
    nodeAndJestValuesMatchAfterLoad: nodeProcess.env.DATABASE_URL === connectionString,
    firstFailure: envFileLoad === 'threw' ? 'process.loadEnvFile(.env)' : failed[0] ?? null,
    checks: Object.fromEntries(checks.map(([label, passed], index) => [
      label,
      index > 1 && !url ? 'not evaluated (no parsed URL)' : passed ? 'pass' : 'fail',
    ])),
  }, null, 2));
});
