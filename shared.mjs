import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

export const [service, port] = process.argv.slice(2);
export const db = new DatabaseSync('.data/' + service + '.sqlite');
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000');
export const now = () => new Date().toISOString();
export function secret(name, generate) {
  const path = '.data/' + name;
  try { writeFileSync(path, generate(), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  return readFileSync(path);
}
export const token = () => randomBytes(32).toString('hex');
export function equal(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  return left.length === right.length && timingSafeEqual(left, right);
}
export function fail(status, message) { throw Object.assign(new Error(message), { status }); }
export function requireService(req) {
  if (!process.env.INTERNAL_TOKEN || !equal(req.headers.authorization, 'Bearer ' + process.env.INTERNAL_TOKEN)) fail(403, 'Acceso denegado.');
}
export function atomic(work) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = work(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}
export async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) fail(415, 'Formato de solicitud inválido.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) fail(413, 'El documento demo supera el tamaño permitido.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  fail(400, 'Solicitud inválida.');
}
export function listen(route, listenPort = port) {
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const url = new URL(req.url, 'http://localhost');
      const data = url.pathname === '/health' && req.method === 'GET'
        ? { service, ready: db.prepare('SELECT 1 AS ready').get().ready === 1 }
        : await route(req, res, url.pathname);
      if (!res.writableEnded) res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(data));
    } catch (error) {
      if (!error.status) console.error(service, error.code || error.name);
      if (!res.writableEnded) res.writeHead(error.status || 500, { 'Content-Type': 'application/json; charset=utf-8' })
        .end(JSON.stringify({ error: error.status ? error.message : 'No se pudo completar la operación.' }));
    }
  });
  server.listen(Number(listenPort), '127.0.0.1', () => console.log(service + ' http://127.0.0.1:' + listenPort));
}
