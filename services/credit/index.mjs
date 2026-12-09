import { createHash, createHmac, createPublicKey, generateKeyPairSync, randomUUID, scrypt, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { body, equal, fail, listen, now, requireService, token } from '../../shared/http.mjs';
import { atomic, db } from '../../storage/db.mjs';
import { encryptedStorage, secret } from '../../storage/secrets.mjs';
import { demoIdentities, demoPortraits, uuidPattern } from '../../shared/fixtures.mjs';
import { callService, principal } from '../../shared/service-client.mjs';
import { createAudit } from './audit.mjs';
import { passwordMaxLength, passwordRules } from '../../frontend/public/password-policy.js';
import { demoDocument, documentTypes, identifyDocument } from './demo-documents.mjs';

const { encrypt, decrypt } = encryptedStorage('credit');
const indexKey = secret('credit-index.key', () => Buffer.from(token(), 'hex'));
const signingKey = secret('credit-signing.pem', () =>
  generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }));
const publicKey = createPublicKey(signingKey);
const digest = value => createHash('sha256').update(value).digest('hex');
const keyId = digest(publicKey.export({ type: 'spki', format: 'der' }));
secret('credit-signing.pub.pem', () => publicKey.export({ type: 'spki', format: 'pem' }));

// Accounts serialize document binding. Each application serializes its own event stream.
async function lock(client, scope, id) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [scope + ':' + id]);
}

async function append(client, item, type, actor, data = item) {
  const history = await client.query(
    'SELECT id, version, hash FROM credit_events WHERE aggregate = $1 ORDER BY version DESC LIMIT 1', [item.id]);
  const previous = history.rows[0];
  const id = randomUUID();
  const version = (previous?.version ?? 0) + 1;
  const envelope = JSON.stringify({ schema: 1, id, aggregate: item.id, version, type, actor, occurredAt: now(),
    correlationId: item.id, causationId: previous?.id ?? null, previousHash: previous?.hash ?? null,
    keyId, payload: encrypt(data) });
  const hash = digest(envelope);
  await client.query('INSERT INTO credit_events VALUES ($1, $2, $3, $4, $5, $6)',
    [id, item.id, version, envelope, hash, sign(null, Buffer.from(hash, 'hex'), signingKey).toString('base64')]);
  await client.query(
    'INSERT INTO projection VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, snapshot = EXCLUDED.snapshot',
    [item.id, item.created, item.state, encrypt(item)]);
}

const derivePassword = promisify(scrypt);
async function hashPassword(password, salt = token()) {
  const derived = await derivePassword(password, salt, 64);
  return salt + ':' + derived.toString('hex');
}
const unknownHash = await hashPassword(token());
const account = async email => (await db.query('SELECT * FROM accounts WHERE email = $1', [email])).rows[0];
for (const [name, role, fund] of [
  ['solicitante', 'solicitante'], ['aprendiz', 'solicitante'], ['analista', 'analista'], ['gestor','gestor'],
  ['inversionista','inversionista','FONDO-A'], ['inversionista.oriente','inversionista','FONDO-B'],
  ['regulador','regulador']
]) {
  const email = name + '@neolend.demo';
  if (!await account(email)) {
    await db.query('INSERT INTO accounts (id,email,role,hash,fund) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (email) DO NOTHING',
      [randomUUID(), email, role, await hashPassword('NeoLendDemo2026!'), fund || null]);
  }
}

await atomic(async client => {
  const learner = (await client.query("SELECT id FROM accounts WHERE email='aprendiz@neolend.demo'")).rows[0];
  await lock(client,'account',learner.id);
  await personFor(client,learner,'NORA-EDU');
});

const browserPort = process.env.PORT || '8080';
const publicPort = process.env.PUBLIC_PORT || browserPort;
function cookie(res, value, age) {
  res.setHeader('Set-Cookie', 'neolend=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age);
}
async function login(req, res, register) {
  const { email, password, passwordConfirmation } = await body(req);
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof password !== 'string' || password.length > passwordMaxLength || password.length < 1) {
    fail(422, 'Verifica tu correo y contraseña.');
  }
  const address = email.trim().toLowerCase();
  let user;
  if (register) {
    const missing = passwordRules.filter(rule => !rule.test(password));
    if (missing.length) fail(422, 'Requisitos pendientes: ' + missing.map(rule => rule.label).join(' · ') + '.');
    if (passwordConfirmation !== password) fail(422, 'Las contraseñas deben coincidir.');
    const inserted = await db.query(
      'INSERT INTO accounts (id,email,role,hash) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING RETURNING id, email, role',
      [randomUUID(), address, 'solicitante', await hashPassword(password)]);
    user = inserted.rows[0];
    if (!user) fail(409, 'El correo ya tiene una cuenta.');
  } else {
    user = await account(address);
    const hash = user?.hash || unknownHash;
    if (!equal(hash, await hashPassword(password, hash.split(':')[0])) || !user) fail(401, 'Correo o contraseña incorrectos.');
  }
  const session = token();
  const timestamp = Date.now();
  await db.query('DELETE FROM sessions WHERE expires <= $1', [timestamp]);
  await db.query('INSERT INTO sessions VALUES ($1, $2, $3)', [digest(session), user.id, timestamp + 28800000]);
  cookie(res, session, 28800);
  return { email: user.email, role: user.role };
}
async function authenticate(req) {
  const raw = req.headers.cookie?.match(/(?:^|;\s*)neolend=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!raw) fail(401, 'Inicia sesión para continuar.');
  const { rows } = await db.query(
    'SELECT a.id, a.email, a.role, a.fund, p.id AS person, s.id AS session FROM sessions s JOIN accounts a ON a.id = s.account LEFT JOIN persons p ON p.account=a.id WHERE s.id = $1 AND s.expires > $2',
    [digest(raw), Date.now()]);
  if (!rows.length) fail(401, 'Inicia sesión para continuar.');
  return rows[0];
}
function requireRole(user, role) {
  if (user.role !== role) fail(403, 'Tu cuenta no tiene permiso para esta acción.');
}

const selectApplication = 'SELECT p.snapshot, a.account, a.person FROM projection p JOIN applications a USING (id)';
const find = async (client, id) => (await client.query(selectApplication + ' WHERE p.id = $1', [id])).rows[0];

function view(row, role) {
  const item = decrypt(row.snapshot);
  const { evaluation, identity, fixture, portrait, documentHash, ...summary } = item;
  return role === 'analista' ? { ...summary, evaluation, identity, documentHash } : { ...summary, score: evaluation?.score ?? null };
}

function amount(value) {
  if (typeof value !== 'string' || !/^\d{1,14}(?:\.\d{1,2})?$/.test(value)) {
    fail(422, 'Ingresa un monto válido con hasta dos decimales.');
  }
  const [whole, fraction = ''] = value.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) fail(422, 'El monto debe ser positivo y representable.');
  return cents;
}

const results = {
  APROBADO: ['CreditApproved', 'Aprobación automática según las reglas académicas.'],
  RECHAZADO: ['CreditRejected', 'El puntaje es inferior al mínimo de elegibilidad.'],
  REVISION_MANUAL: ['ManualReviewRequested', 'El monto supera USD 500 y requiere revisión de un analista.'],
  PENDIENTE_DATOS: ['CreditPendingData', 'Falta información de una fuente crítica.'],
  BLOQUEADO_FRAUDE: ['CreditBlocked', 'El documento coincide con un patrón de riesgo del entorno académico.']
};
const needsScoring = state => state === 'EN_EVALUACION' || state === 'PENDIENTE_DATOS';

async function personFor(client, user, fixture) {
  const protectedIdentity = createHmac('sha256', indexKey).update('BO:' + fixture).digest('hex');
  const owned = await client.query('SELECT id, identity FROM persons WHERE account = $1', [user.id]);
  if (owned.rowCount) {
    const person = owned.rows[0];
    if (person.identity !== protectedIdentity) fail(409, 'Usa el documento vinculado a tu cuenta.');
    return person.id;
  }
  const existing = await client.query(
    'INSERT INTO persons VALUES ($1, $2, $3) ON CONFLICT (identity) DO NOTHING RETURNING id',
    [randomUUID(), protectedIdentity, user.id]);
  if (!existing.rowCount) fail(409, 'No se pudo vincular el documento a tu cuenta.');
  return existing.rows[0].id;
}

async function completeScoring(row, user, started) {
  const item = decrypt(row.snapshot);
  if (!needsScoring(item.state)) return view(row, user.role);
  let evaluation = null;
  try {
    evaluation = await callService('scoring', '/evaluations', {
      data: { id: item.id, personId: row.person, fixture: item.fixture, portrait: item.portrait }, timeout: 24500
    });
  } catch (error) {
    console.error('Scoring no disponible:', error.name);
  }
  return atomic(async client => {
    await lock(client, 'application', item.id);
    const current = await find(client, item.id);
    const latest = decrypt(current.snapshot);
    if (!needsScoring(latest.state)) return view(current, user.role);
    if (latest.state === 'PENDIENTE_DATOS' && !evaluation?.fraud?.matched
        && (!evaluation || latest.evaluation && evaluation.score === null)) {
      return view(current, user.role);
    }
    let state = 'PENDIENTE_DATOS';
    if (evaluation?.fraud?.matched) state = 'BLOQUEADO_FRAUDE';
    else if (evaluation?.score != null) {
      state = item.cents > 50000 ? 'REVISION_MANUAL' : evaluation.score >= 650 ? 'APROBADO' : 'RECHAZADO';
    }
    const final = { ...item, state, evaluation, rate: evaluation?.rate ?? 1800, term: 6,
      reason: results[state][1], durationMs: Math.round(performance.now() - started) };
    if (evaluation?.fraud) await append(client, { ...final, state: 'EN_EVALUACION' }, 'FraudChecked', 'sistema', evaluation.fraud);
    if (evaluation) await append(client, { ...final, state: 'EN_EVALUACION' }, 'ScoringCompleted', 'sistema', evaluation);
    await append(client, final, results[state][0], 'sistema');
    return view(await find(client, item.id), user.role);
  });
}

async function apply(req, user) {
  requireRole(user, 'solicitante');
  const started = performance.now();
  const input = await body(req);
  const cents = amount(input.amount);
  const identity = identifyDocument(input.document, input.format);
  if (!identity) fail(422, 'Carga un documento demo válido en TXT, PDF o PNG.');
  const { fixture, portrait } = identity;
  if (portrait !== demoPortraits[fixture]) fail(422, 'El retrato no coincide con el documento académico emitido.');
  const request = req.headers['idempotency-key'];
  if (typeof request !== 'string' || !uuidPattern.test(request)) fail(422, 'Identificador de envío inválido.');
  const documentHash = digest(input.format === 'pdf' || input.format === 'png' ? Buffer.from(input.document, 'base64') : input.document);
  const fingerprint = createHmac('sha256', indexKey).update(JSON.stringify([cents, fixture, documentHash])).digest('hex');
  const row = await atomic(async client => {
    await lock(client, 'account', user.id);
    const previous = await client.query('SELECT id, fingerprint FROM applications WHERE account = $1 AND request = $2',
      [user.id, request]);
    if (previous.rowCount) {
      if (previous.rows[0].fingerprint !== fingerprint) fail(409, 'La clave de envío ya corresponde a otra solicitud.');
      return find(client, previous.rows[0].id);
    }
    const person = await personFor(client, user, fixture);
    const item = { id: randomUUID(), created: now(), cents, fixture, portrait, identity: demoIdentities[fixture],
      documentHash, state: 'EN_EVALUACION' };
    await client.query('INSERT INTO applications VALUES ($1, $2, $3, $4, $5)',
      [item.id, person, user.id, request, fingerprint]);
    await append(client, item, 'CreditRequested', user.id, { ...item, document: input.document, ...(input.format && { documentFormat: input.format }) });
    return find(client, item.id);
  });
  return completeScoring(row, user, started);
}

async function retry(user, id) {
  requireRole(user, 'solicitante');
  const row = await find(db, id);
  if (!row || row.account !== user.id) fail(404, 'Solicitud no encontrada.');
  return completeScoring(row, user, performance.now());
}
async function decide(req, user, id) {
  requireRole(user, 'analista');
  const { decision, reason } = await body(req);
  if (!['APROBADO', 'RECHAZADO'].includes(decision) || typeof reason !== 'string' || reason.trim().length < 3 || reason.length > 500) {
    fail(422, 'Ingresa un motivo de entre 3 y 500 caracteres.');
  }
  return atomic(async client => {
    await lock(client, 'application', id);
    const row = await find(client, id);
    if (!row) fail(404, 'Solicitud no encontrada.');
    const item = decrypt(row.snapshot);
    if (item.state !== 'REVISION_MANUAL' || item.evaluation?.score == null || item.evaluation?.fraud?.matched) fail(409, 'La solicitud ya no admite decisiones.');
    await append(client, { ...item, state: decision, reason: reason.trim() }, results[decision][0], user.id);
    return view(await find(client, id), user.role);
  });
}

const audit = createAudit({ decrypt, signingKey, publicKey, keyId });

async function internal(req, path) {
  const item = /^\/internal\/applications\/([a-f0-9-]+)$/.exec(path);
  if (req.method === 'GET' && item) {
    const user = principal(req, 'solicitante');
    const row = await find(db, item[1]);
    if (!row || row.account !== user.id) fail(404, 'Solicitud no encontrada.');
    const record = decrypt(row.snapshot);
    if (!['APROBADO','DESEMBOLSADO'].includes(record.state)) fail(409, 'El crédito aún no está aprobado.');
    return { id: record.id, cents: record.cents, state: record.state, identity: record.identity,
      risk: record.evaluation?.risk || 'Medio', rate: record.rate ?? 1800, term: record.term ?? 6 };
  }
  if (req.method === 'POST' && path === '/internal/disbursements') {
    requireService(req);
    const event = await body(req);
    if (!uuidPattern.test(event.id || '') || !uuidPattern.test(event.loanId || '') || !uuidPattern.test(event.receipt || '') ||
        !['billetera','banco','corresponsal'].includes(event.channel) || !Number.isFinite(Date.parse(event.confirmedAt))) {
      fail(422, 'Confirmación de desembolso inválida.');
    }
    return atomic(async client => {
      await lock(client, 'application', event.id);
      const row = await find(client, event.id);
      if (!row) fail(404, 'Solicitud no encontrada.');
      const item = decrypt(row.snapshot);
      if (item.state === 'DESEMBOLSADO' && item.loanId === event.loanId) return { ok: true };
      if (item.state !== 'APROBADO') fail(409, 'No se puede confirmar este desembolso.');
      await append(client, { ...item, loanId: event.loanId, state: 'DESEMBOLSADO',
        reason: 'El proveedor académico confirmó el desembolso.' }, 'DisbursementConfirmed', 'cartera', event);
      return { ok: true };
    });
  }
  fail(404, 'Ruta no disponible.');
}

const files = { '/app.js': 'text/javascript', '/password-policy.js': 'text/javascript', '/views.js': 'text/javascript', '/styles.css': 'text/css', '/neolend-login-fondo.jpg': 'image/jpeg', '/neolend-logo.png': 'image/png' };
async function route(req, res, path) {
  const method = req.method;
  if (path.startsWith('/internal/')) return internal(req, path);
  if (method === 'GET' && Object.hasOwn(files, path)) {
    res.writeHead(200, { 'Content-Type': files[path].startsWith('image/') ? files[path] : files[path] + '; charset=utf-8' }).end(readFileSync(new URL('../../frontend/public' + path, import.meta.url)));
    return;
  }
  if (method === 'GET' && /^\/(?:login|app\/(?:solicitar|creditos|aprender|desembolso\/[a-f0-9-]+)|analista\/solicitudes(?:\/[a-f0-9-]+)?|cobranza\/(?:cartera|prestamos(?:\/[a-f0-9-]*)?)|inversionistas\/cartera|regulador\/auditoria)?$/.test(path)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(readFileSync(new URL('../../frontend/public/index.html', import.meta.url)));
    return;
  }
  const demo = method === 'GET' && /^\/demo\/([A-Z0-9-]+)\.(txt|pdf|png)$/.exec(path);
  const file = demo && demoDocument(demo[1], demo[2]);
  if (file) {
    res.writeHead(200, { 'Content-Type': documentTypes[demo[2]], 'Content-Disposition': 'attachment; filename="' + demo[1] + '.' + demo[2] + '"' }).end(file);
    return;
  }
  if (!path.startsWith('/api/')) fail(404, 'Ruta no disponible.');
  if (method === 'POST' && req.headers.origin &&
      !['http://127.0.0.1:' + publicPort, 'http://localhost:' + publicPort].includes(req.headers.origin)) {
    fail(403, 'Origen no autorizado.');
  }
  if (method === 'POST' && ['/api/login', '/api/register'].includes(path)) return login(req, res, path.endsWith('/register'));
  const user = await authenticate(req);
  if (path === '/api/audit' || path.startsWith('/api/audit/')) {
    requireRole(user, 'regulador');
    return audit(req, path);
  }
  const downstream = /^\/api\/(portfolio|education)(\/.*)$/.exec(path);
  if (downstream && ['GET','POST'].includes(method)) {
    if (downstream[1] === 'portfolio' && !/^\/(?:disbursements|loans|collections|fund)(?:\/|$)/.test(downstream[2])) fail(404, 'Ruta no disponible.');
    if (downstream[1] === 'education' && !/^\/(?:course|activities)(?:\/|$)/.test(downstream[2])) fail(404, 'Ruta no disponible.');
    return callService(downstream[1], downstream[2], {
      user, data: method === 'POST' ? await body(req) : undefined, key: req.headers['idempotency-key'], timeout: 10000
    });
  }
  if (method === 'GET' && path === '/api/session') return { email: user.email, role: user.role };
  if (method === 'POST' && path === '/api/logout') {
    await db.query('DELETE FROM sessions WHERE id = $1', [user.session]);
    cookie(res, '', 0);
    return { ok: true };
  }
  if (path === '/api/applications' && method === 'POST') return apply(req, user);
  if (path === '/api/applications' && method === 'GET') {
    if (!['analista','solicitante'].includes(user.role)) fail(403, 'Tu cuenta no tiene permiso para esta acción.');
    const own = user.role !== 'analista';
    const { rows } = await db.query(selectApplication + (own ? ' WHERE a.account = $1' : '') + ' ORDER BY p.created DESC, p.id',
      own ? [user.id] : []);
    return rows.map(row => view(row, user.role));
  }
  const match = /^\/api\/applications\/([a-f0-9-]+)(?:\/(decision|retry))?$/.exec(path);
  if (match && uuidPattern.test(match[1])) {
    const [, id, action] = match;
    if (method === 'POST' && action === 'decision') return decide(req, user, id);
    if (method === 'POST' && action === 'retry') return retry(user, id);
    if (method === 'GET' && !action) {
      if (!['analista','solicitante'].includes(user.role)) fail(403, 'Tu cuenta no tiene permiso para esta acción.');
      const row = await find(db, id);
      if (!row || user.role !== 'analista' && row.account !== user.id) fail(404, 'Solicitud no encontrada.');
      return view(row, user.role);
    }
  }
  fail(404, 'Ruta no disponible.');
}
listen(route, browserPort);
