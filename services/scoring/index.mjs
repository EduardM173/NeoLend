import { db } from '../../storage/db.mjs';
import { encryptedStorage } from '../../storage/secrets.mjs';
import { body, fail, listen, now, requireService } from '../../shared/http.mjs';
import { demoIdentities, demoPortraits, uuidPattern } from '../../shared/fixtures.mjs';
import { bureauState, collectSources, startDemoProviders } from './sources.mjs';
import { callService } from '../../shared/service-client.mjs';
import { fraudFor } from './fraud.mjs';

const versions = {
  '1.0.0': { weights: [1.9, 1.5, 1.35, 1.15], reference: [0.5, 0.5, 0.5, 0.5], bias: -2.9 },
  '1.1.0': { weights: [1.75, 1.55, 1.45, 1.2], reference: [0.5, 0.5, 0.5, 0.5], bias: -2.92 }
};
const storage = encryptedStorage('scoring');

function infer(features, model, points = 0) {
  const logOdds = features.reduce((value, feature, i) => value + feature * model.weights[i], model.bias);
  const probability = 1 / (1 + Math.exp(-logOdds));
  const baseScore = Math.round(300 + 550 * probability);
  return { logOdds, probability, baseScore, score: Math.min(850, baseScore + points) };
}

async function activeModel() {
  const result = await db.query('SELECT m.version,m.parameters FROM models m JOIN active_model a ON a.version=m.version WHERE a.id');
  const { version, parameters } = result.rows[0];
  return { ...JSON.parse(parameters), version };
}

async function activate(req) {
  const { version } = await body(req);
  if (typeof version !== 'string' || !Object.hasOwn(versions, version)) fail(422, 'Versión de modelo desconocida.');
  const result = await db.query('SELECT parameters FROM models WHERE version=$1', [version]);
  const model = JSON.parse(result.rows[0].parameters);
  const valid = [model.weights, model.reference].every(values => Array.isArray(values) && values.length === 4 && values.every(Number.isFinite));
  if (!valid || !Number.isFinite(model.bias) || !Number.isFinite(infer([.5,.5,.5,.5], model).score)) fail(422, 'Modelo incompatible.');
  await db.query('UPDATE active_model SET version=$1 WHERE id', [version]);
  return { version };
}

async function evaluate(req) {
  const { id, personId, fixture, portrait } = await body(req);
  if (typeof id !== 'string' || !uuidPattern.test(id) || typeof personId !== 'string'
      || !uuidPattern.test(personId) || typeof fixture !== 'string' || !Object.hasOwn(demoIdentities, fixture)) {
    fail(422, 'Identidad demo desconocida.');
  }
  if (portrait !== undefined && portrait !== demoPortraits[fixture]) fail(422, 'Retrato académico inválido.');
  const started = performance.now();
  const existing = await db.query('SELECT person_id, snapshot, complete FROM evaluations WHERE id = $1', [id]);
  const previous = existing.rows[0];
  if (previous) {
    if (previous.person_id !== personId) fail(409, 'La evaluación ya tiene otra identidad.');
    if (previous.complete) return storage.decrypt(previous.snapshot);
  }
  const model = await activeModel();
  const fraud = await fraudFor(storage, id, portrait ?? demoPortraits[fixture]);
  const { weights, reference, bias, version } = model;
  const base = weights.reduce((sum, weight, index) => sum + weight * reference[index], bias);
  const benefit = fraud.matched ? { points: 0, discount: 0 } :
    await callService('education', '/rewards/' + personId);
  const observations = fraud.matched ? [] : await collectSources(fixture, providerPort);
  const sources = observations.map((source, index) => {
    const feature = source.value === null ? null : source.value / 100;
    return { ...source, feature, weight: weights[index], reference: reference[index],
      contribution: feature === null ? null : weights[index] * (feature - reference[index]) };
  });
  const complete = !fraud.matched && sources.length === 4 && sources.every(source => source.feature !== null);
  const inference = complete ? infer(sources.map(source => source.feature), model, benefit.points) :
    { logOdds: null, probability: null, score: null, baseScore: null };
  const score = inference.score;
  const result = { version, bias, base, ...inference, sources, weights, reference, fraud, benefit,
    rate: Math.max(0, 1800 - benefit.discount),
    risk: score === null ? null : score >= 700 ? 'Bajo' : score >= 650 ? 'Medio' : 'Alto',
    durationMs: Math.round(performance.now() - started) };
  const saved = await db.query(
    'INSERT INTO evaluations (id, person_id, snapshot, complete) VALUES ($1, $2, $3, $4) ' +
    'ON CONFLICT (id) DO UPDATE SET snapshot = EXCLUDED.snapshot, complete = EXCLUDED.complete ' +
    'WHERE evaluations.person_id = EXCLUDED.person_id AND NOT evaluations.complete RETURNING snapshot',
    [id, personId, storage.encrypt(result), complete || fraud.matched]);
  if (saved.rowCount) return result;
  const winner = await db.query('SELECT person_id, snapshot FROM evaluations WHERE id = $1', [id]);
  if (winner.rows[0].person_id !== personId) fail(409, 'La evaluación ya tiene otra identidad.');
  return storage.decrypt(winner.rows[0].snapshot);
}

// Academic holdout groups are used exclusively for the monthly audit.
const holdout = [
  { group: 'A', rows: [[.9,.8,.7,.7], [.8,.75,.82,.8], [.3,.4,.35,.2], [.6,.6,.55,.6], [.7,.7,.63,.6]] },
  { group: 'B', rows: [[.9,.71,.75,.8], [.55,.52,.5,.65], [.3,.5,.4,.4], [.53,.56,.54,.57], [.7,.73,.76,.81]] }
];
async function biasAudit() {
  const model = await activeModel();
  const period = now().slice(0, 7);
  const key = period + '/' + model.version;
  const report = { period, version: model.version, created: now(), data: 'Muestra académica sintética; no representa una población real.',
    groups: holdout.map(({ group, rows }) => {
      const approved = rows.filter(features => infer(features, model).score >= 650).length;
      return { group, count: rows.length, approved, rejected: rows.length - approved, approvalRate: approved / rows.length };
    }) };
  report.gap = Math.abs(report.groups[0].approvalRate - report.groups[1].approvalRate);
  await db.query('INSERT INTO bias_reports VALUES($1,$2) ON CONFLICT DO NOTHING', [key, storage.encrypt(report)]);
}

for (const [version, model] of Object.entries(versions)) {
  await db.query('INSERT INTO models VALUES ($1, $2) ON CONFLICT DO NOTHING', [version, JSON.stringify(model)]);
}
await db.query("INSERT INTO active_model VALUES(TRUE,'1.0.0') ON CONFLICT DO NOTHING");
const providerPort = Number(process.env.DEMO_PROVIDER_PORT);
await startDemoProviders(providerPort);
const biasJob = () => biasAudit().catch(error => console.error('Auditoría de modelo:', error.code || error.name));
await biasJob();
setInterval(biasJob, 30000).unref();

listen(async (req, res, path) => {
  requireService(req);
  if (path === '/evaluations' && req.method === 'POST') return evaluate(req);
  if (path === '/models/active' && req.method === 'GET') return { version: (await activeModel()).version };
  if (path === '/models/active' && req.method === 'POST') return activate(req);
  if (path === '/bureau/state' && req.method === 'GET') return bureauState();
  if (path === '/bias/reports' && req.method === 'GET') {
    const result = await db.query('SELECT snapshot FROM bias_reports ORDER BY period DESC');
    return result.rows.map(row => storage.decrypt(row.snapshot));
  }
  fail(404, 'Ruta no disponible.');
});
