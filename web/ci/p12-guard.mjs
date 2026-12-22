// Only the CI-created container and its marked database may receive test mutations.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import process from 'node:process';
import console from 'node:console';
const { Client } = createRequire(import.meta.url)('../../backend/node_modules/pg');

const id = process.env.FOODSTOCK_P12_CONTAINER_ID;
const nonce = process.env.FOODSTOCK_P12_NONCE;
const marker = process.env.FOODSTOCK_P12_MARKER;
const password = process.env.FOODSTOCK_P12_ADMIN_PASSWORD;
const image = 'postgres@sha256:c971265bf9c7e0a53d124a8d1d08ec8ced4d51476eba8ae119301a925f8b83f5';
const docker = (args, options = {}) => execFileSync('docker', args, { encoding: 'utf8', ...options });
let stage = 'identity';
function inspect(allowStopped = false) {
  if (!/^[a-f0-9]{64}$/.test(id || '') || !/^[a-f0-9]{32}$/.test(nonce || '') ||
      (!allowStopped && (!/^[a-f0-9]{32}$/.test(marker || '') || !/^[a-f0-9]{48}$/.test(password || '')))) throw Error('Missing P12 identity');
  const [c] = JSON.parse(docker(['inspect', id]));
  const [named] = JSON.parse(docker(['inspect', 'foodstock-issue50-p12']));
  const port = c.NetworkSettings.Ports?.['5432/tcp'];
  if (c.Id !== id || named.Id !== id || c.Config.Labels?.['foodstock.p12.owner'] !== nonce ||
      c.Config.Image !== image || (!allowStopped && (!c.State.Running || port?.length !== 1 ||
      port[0].HostIp !== '127.0.0.1' || port[0].HostPort !== '55439'))) throw Error('P12 container identity mismatch');
}
function sql(input) {
  return docker(['exec', '-i', '-e', `PGPASSWORD=${password}`, id, 'psql', '-X', '-w', '-h', '127.0.0.1', '-U', 'foodstock_admin', '-d', 'foodstock', '-v', 'ON_ERROR_STOP=1', '-q'], { input, stdio: ['pipe', 'pipe', 'pipe'] });
}
async function verify() {
  inspect();
  const expected = `${marker}|foodstock|foodstock_admin`;
  const inner = docker(['exec', '-e', `PGPASSWORD=${password}`, id, 'psql', '-X', '-w', '-h', '127.0.0.1', '-U', 'foodstock_admin', '-d', 'foodstock', '-Atc', "SELECT current_setting('foodstock_p12.marker',true), current_database(), current_user"], { stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  if (inner !== expected) throw Error('P12 container database marker mismatch');
  const client = new Client({ host: '127.0.0.1', port: 55439, database: 'foodstock', user: 'foodstock_admin', password, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    const { rows } = await client.query("SELECT current_setting('foodstock_p12.marker',true) AS marker, current_database() AS database, current_user AS role");
    if (rows.length !== 1 || rows[0].marker !== marker || rows[0].database !== 'foodstock' || rows[0].role !== 'foodstock_admin') throw Error('P12 host database marker mismatch');
  } finally { await client.end(); }
  inspect();
}
async function main() {
  switch (process.argv[2]) {
    case 'bootstrap':
      inspect();
      sql(`ALTER DATABASE foodstock SET foodstock_p12.marker = '${marker}';`);
      await verify();
      break;
    case 'verify': await verify(); break;
    case 'sql': {
      stage = 'read input';
      let input = '';
      process.stdin.setEncoding('utf8');
      for await (const chunk of process.stdin) input += chunk;
      stage = 'verify identity';
      await verify();
      // Assert the marker in the same session that executes the privileged SQL.
      stage = 'execute SQL';
      sql(`DO $$ BEGIN IF current_database() <> 'foodstock' OR current_setting('foodstock_p12.marker', true) IS DISTINCT FROM '${marker}' THEN RAISE EXCEPTION 'P12 database identity mismatch'; END IF; END $$;\n${input}`);
      break;
    }
    case 'cleanup':
      // Cleanup does not require database availability, but never removes an unowned container.
      inspect(true);
      docker(['rm', '-f', '-v', id]);
      break;
    default: throw Error('Expected bootstrap, verify, sql or cleanup');
  }
}
main().catch(() => { console.error(`P12 identity guard failed (${stage})`); process.exitCode = 1; });
