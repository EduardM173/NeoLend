import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { db } from '../storage/db.mjs';

export const [service, port] = process.argv.slice(2);
export const now = () => new Date().toISOString();
export const token = () => randomBytes(32).toString('hex');
export function equal(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  return left.length === right.length && timingSafeEqual(left, right);
}
export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
export function requireService(req) {
  if (!process.env.INTERNAL_TOKEN || !equal(req.headers.authorization, 'Bearer ' + process.env.INTERNAL_TOKEN)) {
    fail(403, 'Acceso denegado.');
  }
}
export async function readText(stream, limit = 16384) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit) fail(413, 'La solicitud supera el tamaño permitido.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
export async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) fail(415, 'Formato de solicitud inválido.');
  const raw = await readText(req.iterator({ destroyOnReturn: false }));
  try {
    const value = JSON.parse(raw);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  fail(400, 'Solicitud inválida.');
}

export function listen(route, listenPort = port, label = service, bind = process.env.BIND_HOST || '127.0.0.1') {
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const url = new URL(req.url, 'http://localhost');
      let data;
      if (url.pathname === '/health' && req.method === 'GET') {
        await db.query('SELECT 1');
        data = { service: label, ready: true };
      } else {
        data = await route(req, res, url.pathname);
      }
      if (!res.writableEnded) res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(data));
    } catch (error) {
      if (!error.status) console.error(label, error.code || error.name);
      if (!res.writableEnded) res.writeHead(error.status || 500, { 'Content-Type': 'application/json; charset=utf-8' })
        .end(JSON.stringify({ error: error.status ? error.message : 'No se pudo completar la operación.' }));
    }
  });
  server.requestTimeout = 30000;
  server.listen(Number(listenPort), bind, () => console.log(label + ' http://' + bind + ':' + listenPort));
  return server;
}
