const { Client } = require('pg');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');

// Only this parent reads the disposable operator secret. Jest receives a
// fixed-command channel on fd 3, never a SQL interface or operator URL.
const manager = '00000000-0000-0000-0000-000000000001';
const a = '10000000-0000-0000-0000-000000000001';
const b = '10000000-0000-0000-0000-000000000002';
const target = [manager, a];
const membership = 'user_id=$1 AND restaurant_id=$2';

async function run() {
  const [password, cluster] = readFileSync(0, 'utf8').trim().split('\n');
  const db = new Client({
    host: '127.0.0.1', port: 5432, database: 'foodstock_integration_test',
    user: 'foodstock_admin', password, connectionTimeoutMillis: 3000,
  });
  await db.connect();
  try {
    const identity = await db.query(`
      SELECT system_identifier::text AS id FROM pg_control_system()
      WHERE current_database()='foodstock_integration_test' AND current_user='foodstock_admin'`);
    if (!cluster || identity.rows[0]?.id !== cluster) throw Error('Unexpected fixture cluster');

    let original;
    async function snapshot() {
      const restaurants = await db.query('SELECT * FROM public.restaurants WHERE id IN ($1,$2) ORDER BY id', [a,b]);
      const roles = await db.query('SELECT * FROM public.memberships WHERE user_id=$1 ORDER BY restaurant_id', [manager]);
      return { restaurants: restaurants.rows, roles: roles.rows };
    }
    async function fixture(command) {
      if (command === 'save' && !original) {
        const state = await snapshot();
        if (state.restaurants.length !== 2 || state.roles.length !== 2 ||
            state.roles[0].restaurant_id !== a || state.roles[0].role !== 'MANAGER' ||
            state.roles[1].restaurant_id !== b || state.roles[1].role !== 'EMPLOYEE') {
          throw Error('Unexpected synthetic fixtures');
        }
        original = state;
        return state;
      }
      if (!original) throw Error('Missing fixture snapshot');
      if (command === 'snapshot') return snapshot();
      if (command === 'restore') {
        await db.query(`INSERT INTO public.memberships (user_id,restaurant_id,role) VALUES ($1,$2,'MANAGER')
          ON CONFLICT (user_id,restaurant_id) DO UPDATE SET role=EXCLUDED.role`, target);
        for (const row of original.restaurants) {
          await db.query('UPDATE public.restaurants SET name=$2 WHERE id=$1 AND name IS DISTINCT FROM $2', [row.id,row.name]);
        }
        const restored = await snapshot();
        original = undefined;
        return restored;
      }
      if (command !== 'downgrade' && command !== 'revoke') throw Error('Unknown fixture command');
      const action = command === 'downgrade'
        ? "UPDATE public.memberships SET role='EMPLOYEE'" : 'DELETE FROM public.memberships';
      // A standalone statement commits before pg resolves. Read back in a new transaction.
      const result = await db.query(`${action} WHERE ${membership} AND role='MANAGER'`, target);
      if (result.rowCount !== 1) throw Error('Expected one membership transition');
      return snapshot();
    }

    const child = spawn(process.execPath, process.argv.slice(2), { env: { ...process.env, FOODSTOCK_FIXTURE_CHANNEL: '3' }, stdio: ['ignore','inherit','inherit','pipe'] });
    const exited = once(child, 'exit');
    const channel = child.stdio[3];
    try {
      for await (const command of createInterface({ input: channel })) {
        try {
          channel.write(JSON.stringify(await fixture(command)) + '\n');
        } catch {
          process.exitCode = 1;
          channel.write('null\n');
        }
      }
      const [code] = await exited;
      if (code !== 0) process.exitCode = 1;
    } finally {
      if (original) {
        process.exitCode = 1;
        await fixture('restore');
      }
    }
  } finally {
    await db.end();
  }
}

run().catch(() => {
  console.error('Disposable membership fixture operator failed');
  process.exitCode = 1;
});
