# Restaurant PostgreSQL tests

Run this suite from `backend` with the generated Prisma client and a local `@prisma/adapter-pg` matching the `@prisma/client` version in `package.json`. Use the migrated and seeded `foodstock_restaurant_test` database on `127.0.0.1:5432`. Load the assigned `foodstock_restaurant_runtime` `DATABASE_URL` into the test process or use a private, ignored `backend/.env`. See [Functional worktree databases](../../../README.md#functional-worktree-databases) for the credential handoff.

Set `NODE_OPTIONS=--experimental-vm-modules` before starting Jest. Prisma dynamically imports its PostgreSQL query compiler and WebAssembly module inside Jest’s VM. The Restaurant PostgreSQL Jest configuration selects `restaurant.postgres.ts` and resolves the generated Prisma client’s relative `.js` imports to their TypeScript sources.

PowerShell (use the dedicated Restaurant test shell):

```powershell
$env:NODE_OPTIONS = '--experimental-vm-modules'
npm.cmd test -- --config test/restaurant/jest.postgres.config.cjs
```

Bash or another POSIX shell:

```sh
NODE_OPTIONS=--experimental-vm-modules npm test -- --config test/restaurant/jest.postgres.config.cjs
```
