import pg from 'pg';
import { readFileSync } from 'node:fs';
import { dataPath } from './secrets.mjs';

if (!process.env.DATABASE_URL && process.env.PG_SERVICE) {
  const name = 'neolend_' + process.env.PG_SERVICE;
  const password = readFileSync(dataPath('db-password.key'), 'utf8');
  process.env.DATABASE_URL = 'postgresql://' + name + '_app:' + password + '@' + process.env.POSTGRES_HOST + ':5432/' + name;
  process.env.INTERNAL_TOKEN = readFileSync('/access/token.key', 'utf8');
}
if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL. Inicia el proyecto desde su lanzador.');
export const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 4,
  connectionTimeoutMillis: 3000,
  statement_timeout: 8000
});

db.on('error', error => console.error('Conexión inactiva:', error.code || error.name));

export async function atomic(work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
