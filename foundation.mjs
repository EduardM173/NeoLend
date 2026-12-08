import { db, fail, listen, service } from './shared.mjs';

db.exec(service === 'portfolio'
  ? 'CREATE TABLE IF NOT EXISTS loans (id TEXT PRIMARY KEY, application_id TEXT NOT NULL UNIQUE)'
  : 'CREATE TABLE IF NOT EXISTS courses (id TEXT PRIMARY KEY, title TEXT NOT NULL)');
listen(() => fail(404, 'Ruta no disponible.'));
