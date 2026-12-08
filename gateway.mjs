import { createServer, request } from 'node:http';

const frontend = new URL(process.env.FRONTEND_URL || 'http://frontend:8080');
const credit = new URL(process.env.CREDIT_URL || 'http://credit:8080');
const excluded = new Set(['connection','proxy-connection','transfer-encoding','upgrade','keep-alive','te','trailer']);
const forward = headers => Object.fromEntries(Object.entries(headers).filter(([name]) => !excluded.has(name)));

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (req.method === 'GET' && path === '/health') {
    const parts = await Promise.all([frontend, credit].map(async target => {
      try {
        const response = await fetch(new URL('/health', target), { signal: AbortSignal.timeout(1500) });
        await response.body?.cancel();
        return response.ok;
      } catch { return false; }
    }));
    const ready = parts.every(Boolean);
    return res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ ready, service: 'gateway' }));
  }
  if (path.startsWith('/internal/') || path.startsWith('/sandbox/')) return res.writeHead(404).end();
  const target = /^\/(?:api|demo)(?:\/|$)/.test(path) ? credit : frontend;
  const proxy = request({ hostname: target.hostname, port: target.port, method: req.method,
    path: req.url, headers: { ...forward(req.headers), host: target.host } }, upstream => {
    res.writeHead(upstream.statusCode, forward(upstream.headers));
    upstream.pipe(res);
  });
  proxy.setTimeout(29000, () => proxy.destroy());
  proxy.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' }).end('{"error":"Servicio no disponible."}');
    else res.destroy();
  });
  res.on('close', () => { if (!res.writableEnded) proxy.destroy(); });
  req.pipe(proxy);
}).listen(Number(process.env.PORT || 8080), '0.0.0.0');
