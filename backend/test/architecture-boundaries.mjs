import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { ESLint } from 'eslint';

const eslint = new ESLint();
const modules = ['identity', 'restaurant', 'inventory', 'notification'];

async function check(filePath, code, rejected) {
  const [result] = await eslint.lintText(code, { filePath });
  const failures = result.messages.filter((message) =>
    ['no-restricted-imports', 'no-restricted-syntax'].includes(message.ruleId),
  );
  assert.equal(failures.length > 0, rejected, `${filePath}: ${code}\n${JSON.stringify(result.messages)}`);
}

for (const owner of modules) {
  const file = `src/${owner}/nested/example.ts`;
  await check(file, "import './local';", false);
  await check(file, "import '../../shared/authorization';", false);
  await check(file, "import '@nestjs/common';", false);
  await check(file, "import 'private-alias';", true);
  for (const target of modules.filter((name) => name !== owner)) {
    await check(file, `import '../../${target}/${target}.service';`, true);
    await check(file, `import '../../${target}/repository';`, true);
    await check(file, `import '../../${target}';`, true);
    await check(file, `export * from '../../${target}/private.js';`, true);
    await check(file, `import type { X } from '../../${target}/private';`, true);
    await check(file, `import '@/src/${target}/private';`, true);
    await check(file, `import '@${target}/private';`, true);
  }
  if (owner !== 'identity') {
    await check(file, "import '../../identity/identity.module';", false);
    await check(file, "import '../../identity/identity-authentication';", false);
    await check(file, "import '../../identity/identity-database';", true);
    await check(file, "import '../../identity/identity.module/private';", true);
  }
  await check(file, "import('../../identity/identity-database');", true);
  await check(file, "require('../../identity/identity-database');", true);
  await check(file, "require(path);", true);
  await check(file, "import forbidden = require('../../identity/identity-database');", true);
  await check(file, "type X = import('../../identity/identity-database').X;", true);
}
await check('src/app.module.ts', "import './identity/identity.module'; import './inventory/inventory.module';", false);

// Exercise the same CLI as npm run lint; violations must make it fail.
const cli = spawnSync(process.execPath, ['node_modules/eslint/bin/eslint.js', '--stdin', '--stdin-filename', 'src/inventory/example.ts'], {
  input: "import '../notification/private';\n", encoding: 'utf8',
});
assert.equal(cli.status, 1, `${cli.stdout}\n${cli.stderr}`);
assert.match(cli.stdout, /no-restricted-imports/);
const cleanCli = spawnSync(process.execPath, ['node_modules/eslint/bin/eslint.js', '--stdin', '--stdin-filename', 'src/inventory/example.ts'], {
  input: "import '../shared/authorization';\n", encoding: 'utf8',
});
assert.equal(cleanCli.status, 0, `${cleanCli.stdout}\n${cleanCli.stderr}`);
console.log('Architecture boundary scenarios passed.');
