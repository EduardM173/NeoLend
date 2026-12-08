import { fail, requireService } from './shared.mjs';

export function principal(req, role) {
  requireService(req);
  const { 'x-neolend-account': id, 'x-neolend-role': actual, 'x-neolend-fund': fund, 'x-neolend-person': person } = req.headers;
  if (!id || (role && actual !== role)) fail(403, 'Tu cuenta no tiene permiso para esta acción.');
  return { id, role: actual, fund, person };
}

export async function callService(name, path, { data, user, key, timeout = 7000 } = {}) {
  const base = Number(process.env.BASE_PORT || 8081);
  const ports = { credit: Number(process.env.PORT || 8080), scoring: base, portfolio: base + 1, education: base + 2 };
  let response;
  try {
    const origin = process.env[name.toUpperCase() + '_URL'] || 'http://127.0.0.1:' + ports[name];
    response = await fetch(origin + path, {
      method: data === undefined ? 'GET' : 'POST',
      signal: AbortSignal.timeout(timeout),
      headers: {
        Authorization: 'Bearer ' + process.env.INTERNAL_TOKEN,
        ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(key ? { 'Idempotency-Key': key } : {}),
        ...(user ? { 'X-NeoLend-Account': user.id, 'X-NeoLend-Role': user.role,
          ...(user.fund ? { 'X-NeoLend-Fund': user.fund } : {}),
          ...(user.person ? { 'X-NeoLend-Person': user.person } : {}) } : {})
      },
      body: data === undefined ? undefined : JSON.stringify(data)
    });
  } catch {
    fail(503, 'El servicio solicitado no está disponible.');
  }
  const result = await response.json();
  if (!response.ok) fail(response.status, result.error);
  return result;
}
