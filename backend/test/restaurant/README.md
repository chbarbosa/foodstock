# Restaurant PostgreSQL tests

Run this suite from `backend` after generating Prisma Client. Use the migrated and seeded `foodstock_restaurant_test` database on `127.0.0.1:5432`. The Database Agent supplies the `foodstock_restaurant_runtime` `DATABASE_URL` in the private, Git-ignored `backend/.env`. [Functional worktree databases](../../../README.md#functional-worktree-databases)

Prisma dynamically imports its PostgreSQL query compiler and WebAssembly module inside Jest’s VM. Start Node with `--experimental-vm-modules` and load the private configuration before Jest starts.

```sh
node --experimental-vm-modules --env-file=.env ./node_modules/jest/bin/jest.js --runInBand --config test/restaurant/jest.postgres.config.cjs
```
