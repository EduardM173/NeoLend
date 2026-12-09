import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { SaxesParser } from 'saxes';
import { body, fail, listen, now, readText, requireService } from '../../shared/http.mjs';
import { demoIdentities } from '../../shared/fixtures.mjs';
import { createHmac, randomBytes } from 'node:crypto';
import { db } from '../../storage/db.mjs';
import { encryptedStorage, secret } from '../../storage/secrets.mjs';

const soapNamespace = 'http://schemas.xmlsoap.org/soap/envelope/';
const demoNamespace = 'urn:neolend:demo:bureau:v1';
const sandboxLabel = 'Sandbox académico NeoLend';
const sources = [
  { id: 'bureau', name: 'Buró de crédito', metric: 'Historial al día', protocol: 'SOAP', values: [95, 88, 18, null, 90, 92] },
  { id: 'utilities', name: 'Servicios públicos', metric: 'Pagos puntuales', protocol: 'REST', values: [88, 94, 36, 75, 94, 85] },
  { id: 'wallet', name: 'Billetera digital', metric: 'Regularidad de transacciones', protocol: 'REST', values: [91, 78, 28, 87, 91, 85] },
  { id: 'commerce', name: 'Comercio electrónico', metric: 'Compras sin incidencias', protocol: 'REST', values: [74, 89, 20, 82, 93, 82] }
];
const fixtureIds = Object.keys(demoIdentities);

function soap(operation, fields) {
  return '<?xml version="1.0" encoding="UTF-8"?>' +
    '<s:Envelope xmlns:s="' + soapNamespace + '" xmlns:n="' + demoNamespace + '"><s:Body><n:' + operation + '>' +
    Object.entries(fields).map(([tag, value]) => '<n:' + tag + '>' + (value ?? '') + '</n:' + tag + '>').join('') +
    '</n:' + operation + '></s:Body></s:Envelope>';
}

// The academic SOAP adapter expects one namespaced operation in an envelope.
function readSoap(xml, operation) {
  const parser = new SaxesParser({ xmlns: true });
  const path = [];
  const fields = Object.create(null);
  let operations = 0;
  const inOperation = () => path[0]?.local === 'Envelope' && path[0].uri === soapNamespace
    && path[1]?.local === 'Body' && path[1].uri === soapNamespace
    && path[2]?.local === operation && path[2].uri === demoNamespace;
  parser.on('doctype', () => { throw new Error('DTD no admitido'); });
  parser.on('opentag', tag => {
    path.push(tag);
    if (path.length === 3 && inOperation()) operations++;
    if (path.length === 4 && inOperation() && tag.uri === demoNamespace) {
      if (Object.hasOwn(fields, tag.local)) throw new Error('Campo SOAP duplicado');
      fields[tag.local] = '';
    }
  });
  parser.on('text', text => {
    if (path.length === 4 && inOperation() && path[3].uri === demoNamespace) fields[path[3].local] += text;
  });
  parser.on('closetag', () => path.pop());
  parser.write(xml).close();
  if (operations !== 1) throw new Error('Operación SOAP inválida');
  return fields;
}

function writeSoap(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'text/xml; charset=utf-8' }).end(payload);
}

function sandboxData(source, fixture) {
  const index = fixtureIds.indexOf(fixture);
  if (index < 0) fail(422, 'Identidad académica desconocida.');
  return { value: source.values[index], observedAt: now(), validUntil: new Date(Date.now() + 900000).toISOString() };
}

export async function startDemoProviders(port) {
  const bureauDelay = Number(process.env.DEMO_BUREAU_DELAY_MS ?? 120);
  if (!Number.isInteger(bureauDelay) || bureauDelay < 0 || bureauDelay > 15000) {
    throw new Error('DEMO_BUREAU_DELAY_MS debe estar entre 0 y 15000.');
  }
  const server = listen(async (req, res, path) => {
    requireService(req);
    const source = sources.find(item => path === '/sandbox/' + item.id);
    if (!source || req.method !== 'POST') fail(404, 'Fuente no disponible.');
    if (source.protocol === 'REST') return sandboxData(source, (await body(req)).fixture);
    if (!/^text\/xml(?:;|$)/i.test(req.headers['content-type'] || '')) fail(415, 'Se requiere XML SOAP.');
    const xml = await readText(req.iterator({ destroyOnReturn: false }));
    let fixture;
    try {
      fixture = readSoap(xml, 'GetBureauHistory').Fixture?.trim();
    } catch {
      fail(422, 'Solicitud SOAP inválida.');
    }
    await delay(bureauDelay);
    const record = sandboxData(source, fixture);
    if (record.value === null) {
      writeSoap(res, 503, '<s:Envelope xmlns:s="' + soapNamespace + '"><s:Body><s:Fault>' +
        '<faultcode>s:Server</faultcode><faultstring>Historial no disponible en el sandbox</faultstring>' +
        '</s:Fault></s:Body></s:Envelope>');
      return;
    }
    writeSoap(res, 200, soap('GetBureauHistoryResponse', {
      Value: record.value, ObservedAt: record.observedAt, ValidUntil: record.validUntil
    }));
  }, port, 'fuentes-academicas', '127.0.0.1');
  await once(server, 'listening');
}

async function collect(source, fixture, port) {
  const base = { id: source.id, name: source.name, metric: source.metric, provider: sandboxLabel, protocol: source.protocol };
  const unavailable = status => ({ ...base, status, value: null, observedAt: null, validUntil: null });
  const isSoap = source.protocol === 'SOAP';
  try {
    const response = await fetch('http://127.0.0.1:' + port + '/sandbox/' + source.id, {
      method: 'POST',
      signal: AbortSignal.timeout(isSoap ? 18000 : 3500),
      headers: {
        Authorization: 'Bearer ' + process.env.INTERNAL_TOKEN,
        'Content-Type': isSoap ? 'text/xml; charset=utf-8' : 'application/json'
      },
      body: isSoap ? soap('GetBureauHistory', { Fixture: fixture }) : JSON.stringify({ fixture })
    });
    if (!response.ok) {
      await response.body?.cancel();
      return unavailable('ERROR_PROVEEDOR');
    }
    const payload = await readText(response.body);
    let record;
    if (isSoap) {
      const { Value, ObservedAt, ValidUntil } = readSoap(payload, 'GetBureauHistoryResponse');
      record = { value: Value?.trim() ? Number(Value) : null, observedAt: ObservedAt, validUntil: ValidUntil };
    } else {
      record = JSON.parse(payload);
    }
    const { value, observedAt, validUntil } = record;
    if (!Number.isFinite(Date.parse(observedAt)) || !Number.isFinite(Date.parse(validUntil))
        || Date.parse(observedAt) > Date.now() || Date.parse(validUntil) <= Date.parse(observedAt)) {
      return unavailable('ERROR_PROVEEDOR');
    }
    const evidence = { ...base, observedAt, validUntil };
    if (Date.parse(validUntil) <= Date.now()) return { ...evidence, status: 'VENCIDA', value: null };
    if (value === null) return { ...evidence, status: 'SIN_DATOS', value };
    if (!Number.isFinite(value) || value < 0 || value > 100) return unavailable('ERROR_PROVEEDOR');
    return { ...evidence, status: 'DISPONIBLE', value };
  } catch {
    return unavailable('ERROR_PROVEEDOR');
  }
}

export function collectSources(fixture, port) {
  return Promise.all(sources.map(source => source.id === 'bureau' ? bureau(source, fixture, port) : collect(source, fixture, port)));
}

const cacheKey = secret('bureau-cache-index.key', () => randomBytes(32));
const cacheStore = encryptedStorage('scoring');
const cacheTtl = Number(process.env.BUREAU_CACHE_TTL_MS ?? 900000);
if (!Number.isInteger(cacheTtl) || cacheTtl < 0) throw new Error('TTL de caché del buró inválido.');
const requests = [];
const pending = new Map();
let consecutiveFailures = 0;
let openUntil = 0;
let probe = false;

export function bureauState() {
  return { state: probe ? 'HALF_OPEN' : openUntil > Date.now() ? 'OPEN' : openUntil ? 'READY_TO_PROBE' : 'CLOSED',
    openUntil: openUntil ? new Date(openUntil).toISOString() : null, consecutiveFailures };
}

async function limit() {
  const deadline = Date.now() + 2500;
  while (Date.now() < deadline) {
    const time = Date.now();
    while (requests.length && requests[0] <= time - 1000) requests.shift();
    if (requests.length < 10) {
      requests.push(time);
      return true;
    }
    await delay(Math.max(1, requests[0] + 1000 - time));
  }
  return false;
}

async function bureau(source, fixture, port) {
  const identity = createHmac('sha256', cacheKey).update('BO:' + fixture).digest('hex');
  const cache = await db.query('SELECT snapshot FROM bureau_cache WHERE identity=$1 AND valid_until>clock_timestamp()', [identity]);
  if (cache.rowCount) return { ...cacheStore.decrypt(cache.rows[0].snapshot), cached: true };
  const existing = pending.get(identity);
  if (existing) return existing;
  const unavailable = status => ({ id: source.id, name: source.name, metric: source.metric, provider: sandboxLabel,
    protocol: source.protocol, status, value: null, observedAt: null, validUntil: null });
  const attempt = (async () => {
    if (openUntil > Date.now() || probe) return unavailable('CIRCUITO_ABIERTO');
    const halfOpen = Boolean(openUntil);
    if (halfOpen) probe = true;
    try {
      if (!await limit()) return unavailable('LIMITE_PROVEEDOR');
      if (!halfOpen && openUntil) return unavailable('CIRCUITO_ABIERTO');
      const observation = await collect(source, fixture, port);
      if (observation.status === 'DISPONIBLE') {
        if (halfOpen || !openUntil) {
          consecutiveFailures = 0;
          openUntil = 0;
        }
        const expiry = new Date(Math.min(Date.parse(observation.validUntil), Date.now() + cacheTtl));
        await db.query('INSERT INTO bureau_cache VALUES($1,$2,$3) ON CONFLICT (identity) DO UPDATE SET valid_until=EXCLUDED.valid_until,snapshot=EXCLUDED.snapshot',
          [identity, expiry.toISOString(), cacheStore.encrypt(observation)]);
      } else if (observation.status === 'ERROR_PROVEEDOR') {
        if (!openUntil || halfOpen) {
          consecutiveFailures++;
          if (halfOpen || consecutiveFailures >= 3) openUntil = Date.now() + 30000;
        }
      } else if (halfOpen) {
        openUntil = 0;
        consecutiveFailures = 0;
      }
      return observation;
    } finally {
      if (halfOpen) probe = false;
    }
  })();
  pending.set(identity, attempt);
  try {
    return await attempt;
  } finally {
    pending.delete(identity);
  }
}
