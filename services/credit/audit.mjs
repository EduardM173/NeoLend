import { createHash, sign, verify } from 'node:crypto';
import { db } from '../../storage/db.mjs';
import { body, fail, now } from '../../shared/http.mjs';
import { callService } from '../../shared/service-client.mjs';

const decisionTypes = new Set(['ManualReviewRequested', 'CreditApproved', 'CreditRejected', 'CreditBlocked', 'CreditPendingData']);
const hash = value => createHash('sha256').update(value).digest('hex');

function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  const forbidden = new Set(['document', 'fixture', 'identity', 'personId', 'portrait', 'pattern']);
  return Object.fromEntries(Object.entries(value).filter(([name]) => !forbidden.has(name)).map(([name, item]) => [name, redact(item)]));
}

export function createAudit({ decrypt, signingKey, publicKey, keyId }) {
  const signed = row => hash(row.envelope) === row.hash &&
    verify(null, Buffer.from(row.hash, 'hex'), publicKey, Buffer.from(row.signature, 'base64'));
  async function refresh() {
    const current = now().slice(0, 7);
    const { rows } = await db.query('SELECT id,hash,envelope FROM credit_events ORDER BY aggregate,version');
    const periods = new Map([[current, []]]);
    for (const row of rows) {
      const event = JSON.parse(row.envelope);
      if (!decisionTypes.has(event.type)) continue;
      const period = event.occurredAt.slice(0, 7);
      if (!periods.has(period)) periods.set(period, []);
      periods.get(period).push({ id: row.id, hash: row.hash, decision: event.type });
    }
    for (const [period, decisions] of periods) {
      const provisional = period === current;
      const key = period + (provisional ? '/preview' : '');
      const previous = (await db.query('SELECT envelope FROM audit_reports WHERE period=$1', [key])).rows[0];
      const fingerprint = hash(JSON.stringify(decisions));
      if (previous && (!provisional || JSON.parse(previous.envelope).fingerprint === fingerprint)) continue;
      const created = now();
      const counts = {};
      for (const decision of decisions) counts[decision.decision] = (counts[decision.decision] || 0) + 1;
      const envelope = JSON.stringify({ period, provisional, created, keyId, fingerprint, total: decisions.length,
        counts, decisions, delivery: 'DISPONIBLE_LOCALMENTE' });
      const digest = hash(envelope);
      await db.query(
        'INSERT INTO audit_reports VALUES($1,$2,$3,$4,$5) ON CONFLICT (period) ' +
        (provisional ? 'DO UPDATE SET created=EXCLUDED.created,envelope=EXCLUDED.envelope,hash=EXCLUDED.hash,signature=EXCLUDED.signature' : 'DO NOTHING'),
        [key, created, envelope, digest, sign(null, Buffer.from(digest, 'hex'), signingKey).toString('base64')]);
    }
  }
  async function catalog() {
    const { rows } = await db.query('SELECT id,aggregate,hash,envelope FROM credit_events ORDER BY aggregate,version');
    const decisions = rows.flatMap(row => {
      const event = JSON.parse(row.envelope);
      if (!decisionTypes.has(event.type)) return [];
      const payload = decrypt(event.payload);
      return [{ id: row.id, aggregate: row.aggregate, hash: row.hash, type: event.type, occurredAt: event.occurredAt,
        version: payload.evaluation?.version, state: payload.state }];
    }).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    const reports = (await db.query('SELECT * FROM audit_reports ORDER BY period DESC')).rows.map(row => ({
      ...JSON.parse(row.envelope), hash: row.hash, signature: row.signature, verified: signed(row)
    }));
    let bias = [];
    try {
      bias = await callService('scoring', '/bias/reports');
    } catch {}
    return { decisions, reports, bias };
  }
  async function timeline(id) {
    const result = await db.query('SELECT * FROM credit_events WHERE aggregate=$1 ORDER BY version', [id]);
    if (!result.rowCount) fail(404, 'Expediente no encontrado.');
    const people = (await db.query('SELECT id,email,role FROM accounts WHERE id IN (SELECT envelope::jsonb->>\'actor\' FROM credit_events WHERE aggregate=$1)', [id])).rows;
    let previous = null;
    const events = result.rows.map(row => {
      const raw = JSON.parse(row.envelope);
      const { payload, ...event } = raw;
      const actor = people.find(person => person.id === event.actor);
      const result = { ...event, actor: actor?.email || event.actor, actorRole: actor?.role, data: redact(decrypt(payload)), hash: row.hash, signature: row.signature,
        envelope: row.envelope, verified: signed(row) && event.previousHash === (previous?.hash ?? null) &&
          event.causationId === (previous?.id ?? null) && event.version === (previous?.version ?? 0) + 1 };
      previous = row;
      return result;
    });
    return { id, events, verified: events.every(event => event.verified),
      publicKey: publicKey.export({ type: 'spki', format: 'pem' }) };
  }
  async function route(req, path) {
    if (req.method === 'GET' && path === '/api/audit') return catalog();
    const linked = /^\/api\/audit\/([a-f0-9-]+)(\/verify)?$/.exec(path);
    if (linked && req.method === 'GET' && !linked[2]) return timeline(linked[1]);
    if (linked && req.method === 'POST' && linked[2]) {
      const input = await body(req);
      const report = await timeline(linked[1]);
      if (input.envelope === undefined) return { verified: report.verified };
      const original = report.events.find(event => event.id === input.eventId);
      if (!original || typeof input.envelope !== 'string') fail(422, 'Indica la evidencia firmada.');
      return { verified: report.verified && signed({ ...original, envelope: input.envelope }) };
    }
    fail(404, 'Ruta no disponible.');
  }
  const job = () => refresh().catch(error => console.error('Reporte regulatorio:', error.code || error.name));
  setInterval(job, 20000).unref();
  void job();
  return route;
}
