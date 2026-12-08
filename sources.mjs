import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { SaxesParser } from 'saxes';
import { body, fail, listen, now, readText, requireService } from './shared.mjs';
import { demoIdentities } from './fixtures.mjs';

const soapNamespace = 'http://schemas.xmlsoap.org/soap/envelope/';
const demoNamespace = 'urn:neolend:demo:bureau:v1';
const sandboxLabel = 'Sandbox académico NeoLend';
const sources = [
  { id: 'bureau', name: 'Buró de crédito', metric: 'Historial al día', protocol: 'SOAP', values: [95, 88, 18, null] },
  { id: 'utilities', name: 'Servicios públicos', metric: 'Pagos puntuales', protocol: 'REST', values: [88, 94, 36, 75] },
  { id: 'wallet', name: 'Billetera digital', metric: 'Regularidad de transacciones', protocol: 'REST', values: [91, 78, 28, 87] },
  { id: 'commerce', name: 'Comercio electrónico', metric: 'Compras sin incidencias', protocol: 'REST', values: [74, 89, 20, 82] }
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
  }, port, 'fuentes-academicas');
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
  return Promise.all(sources.map(source => collect(source, fixture, port)));
}
