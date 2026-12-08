import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { adminClient, provision } from './postgres.mjs';
import { secret } from './secrets.mjs';
import { snapshotSchema } from './snapshot.mjs';

const host = process.env.POSTGRES_HOST;
const password = process.env.POSTGRES_PASSWORD;
const backupPath = '/import/snapshot.json';
const backup = existsSync(backupPath) ? JSON.parse(readFileSync(backupPath, 'utf8')) : null;
if (backup && backup.schema !== 1) throw new Error('La copia lógica tiene una versión incompatible.');

async function restore(service, definition, entry) {
  const client = adminClient('neolend_' + service, 5432, password, host);
  await client.connect();
  try {
    await client.query('BEGIN');
    const restored = await client.query('SELECT 1 FROM schema_version WHERE version=3');
    if (restored.rowCount) {
      await client.query('COMMIT');
      return;
    }
    for (const table of definition.tables) {
      if ((await client.query('SELECT 1 FROM ' + table + ' LIMIT 1')).rowCount) {
        throw new Error('La importación exige un volumen nuevo y no modifica datos existentes: ' + service);
      }
    }
    for (const table of definition.tables) {
      for (const record of entry.tables[table] || []) {
        const columns = Object.keys(record);
        if (!columns.every(name => /^[a-z_][a-z_0-9]*$/.test(name))) throw new Error('Columna inválida en la copia lógica.');
        const values = columns.map((name, index) => '$' + (index + 1));
        await client.query('INSERT INTO ' + table + ' (' + columns.join(',') + ') VALUES (' + values.join(',') + ')', Object.values(record));
      }
    }
    for (const key of definition.keys) {
      if (!entry.keys[key]) continue;
      const filename = join(process.env.NEOLEND_DATA_DIR, key);
      const content = Buffer.from(entry.keys[key], 'base64');
      if (existsSync(filename)) {
        if (!readFileSync(filename).equals(content)) throw new Error('No se reemplazará una clave existente: ' + key);
      } else {
        writeFileSync(filename, content, { mode: 0o600, flag: 'wx' });
      }
    }
    await client.query('INSERT INTO schema_version VALUES(3)');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

process.env.NEOLEND_DATA_DIR = '/access';
secret('token.key', () => randomBytes(32).toString('hex'));
const cluster = adminClient('postgres', 5432, password, host);
await cluster.connect();
try {
  await cluster.query('SELECT pg_advisory_lock(624301)');
  await cluster.query('REVOKE CONNECT ON DATABASE postgres, template1 FROM PUBLIC');
  for (const [service, definition] of Object.entries(snapshotSchema)) {
    process.env.NEOLEND_DATA_DIR = '/states/' + service;
    const rolePassword = secret('db-password.key', () => randomBytes(32).toString('hex')).toString('utf8');
    await provision(cluster, service, 5432, password, { server: host, password: rolePassword, legacy: false });
    if (backup?.services[service]) await restore(service, definition, backup.services[service]);
  }
  console.log('Cuatro bases preparadas con credenciales independientes.');
} finally {
  await cluster.end();
}
