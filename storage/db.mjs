import pg from 'pg';

if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL. Usa node start.mjs para preparar la base local.');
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
