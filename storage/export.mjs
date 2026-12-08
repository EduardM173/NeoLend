import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { adminClient } from './postgres.mjs';
import { dataPath } from './secrets.mjs';
import { snapshotSchema } from './snapshot.mjs';

if (existsSync('.env')) process.loadEnvFile();
const password = readFileSync(dataPath('pg-admin.key'), 'utf8');
const port = Number(process.env.NEOLEND_PG_PORT || 5436);
const services = {};
for (const [service, definition] of Object.entries(snapshotSchema)) {
  const client = adminClient('neolend_' + service, port, password);
  await client.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const tables = {};
    for (const table of definition.tables) {
      const known = (await client.query('SELECT to_regclass($1) AS name', ['public.' + table])).rows[0].name;
      if (known) tables[table] = (await client.query('SELECT * FROM ' + table)).rows;
    }
    const keys = Object.fromEntries(definition.keys.filter(key => existsSync(dataPath(key)))
      .map(key => [key, readFileSync(dataPath(key)).toString('base64')]));
    services[service] = { tables, keys };
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
}

const directory = dataPath('compose-import');
mkdirSync(directory, { recursive: true });
const temporary = dataPath('compose-import', 'snapshot-' + randomUUID() + '.tmp');
const target = dataPath('compose-import', 'snapshot.json');
writeFileSync(temporary, JSON.stringify({ schema: 1, services }), { flag: 'wx', mode: 0o600 });
renameSync(temporary, target);
console.log('Copia lógica disponible para un despliegue Compose nuevo:', target);
