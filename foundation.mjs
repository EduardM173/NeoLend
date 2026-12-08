import { db } from './storage/db.mjs';
import { fail, listen } from './shared.mjs';

await db.query('SELECT 1');
listen(() => fail(404, 'Ruta no disponible.'));
