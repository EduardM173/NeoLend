import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const types = { '/app.js': 'text/javascript', '/password-policy.js': 'text/javascript', '/views.js': 'text/javascript', '/styles.css': 'text/css', '/neolend-login-fondo.jpg': 'image/jpeg', '/neolend-logo.png': 'image/png' };
createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (req.method !== 'GET') return res.writeHead(405).end();
  if (path === '/health') return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ready":true,"service":"frontend"}');
  const asset = Object.hasOwn(types, path);
  if (!asset && path.split('/').at(-1).includes('.')) return res.writeHead(404).end();
  res.writeHead(200, {
    'Content-Type': asset && types[path].startsWith('image/') ? types[path] : (asset ? types[path] : 'text/html') + '; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
  });
  res.end(readFileSync(new URL('./public' + (asset ? path : '/index.html'), import.meta.url)));
}).listen(Number(process.env.PORT || 8080), '0.0.0.0');
