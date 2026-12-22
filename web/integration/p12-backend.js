// Test-only harness: the real Nest application and its own IdentityDatabase client.
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../backend');
const backendRequire = createRequire(path.join(backend, 'package.json'));
backendRequire('reflect-metadata');
const { NestFactory } = backendRequire('@nestjs/core');
const { AppModule } = backendRequire('./dist/app.module.js');
const { IdentityDatabase } = backendRequire('./dist/identity/identity-database.js');

async function main() {
  const app = await NestFactory.create(AppModule, { logger: false });
  const requests = new Map();
  app.use((req, _res, next) => {
    const key = `${req.method} ${req.path}`;
    requests.set(key, (requests.get(key) ?? 0) + 1);
    next();
  });
  // This is the exact injected client used by Identity to authenticate and authorize.
  const client = app.get(IdentityDatabase, { strict: false }).getClient();
  const [database] = await client.$queryRawUnsafe(`
    SELECT current_user AS role, current_database() AS database,
      current_setting('foodstock_p12.marker', true) AS marker,
      NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole AND NOT r.rolcreatedb
        AND NOT pg_has_role(r.oid, (SELECT relowner FROM pg_class WHERE oid='public.memberships'::regclass), 'MEMBER')
        AND NOT pg_has_role(r.oid, 'foodstock_admin', 'MEMBER')
        AND NOT pg_has_role(r.oid, 'foodstock_migration', 'MEMBER')
        AND NOT pg_has_role(r.oid, 'foodstock_dispatcher', 'MEMBER')
        AND NOT pg_has_role(r.oid, 'foodstock_auth_owner', 'MEMBER')
        AND row_security_active('public.memberships'::regclass) AS restricted
    FROM pg_roles r WHERE r.rolname=current_user
  `);
  await app.listen(33050, '127.0.0.1');
  process.send?.({ type: 'ready', database });
  process.on('message', async (message) => {
    if (message?.type === 'count') process.send?.({ type: 'count', count: requests.get(message.key) ?? 0 });
    if (message?.type === 'stop') { await app.close(); process.exit(0); }
  });
}
main().catch(() => { process.send?.({ type: 'error' }); process.exit(1); });
