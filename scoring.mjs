import { db } from './storage/db.mjs';
import { encryptedStorage } from './storage/secrets.mjs';
import { body, fail, listen, requireService } from './shared.mjs';
import { demoIdentities, uuidPattern } from './fixtures.mjs';
import { collectSources, startDemoProviders } from './sources.mjs';

const version = '1.0.0';
const initialModel = { weights: [1.9, 1.5, 1.35, 1.15], reference: [0.5, 0.5, 0.5, 0.5], bias: -2.9 };
await db.query('INSERT INTO models VALUES ($1, $2) ON CONFLICT DO NOTHING', [version, JSON.stringify(initialModel)]);
const model = await db.query('SELECT parameters FROM models WHERE version = $1', [version]);
const { weights, reference, bias } = JSON.parse(model.rows[0].parameters);
const storage = encryptedStorage('scoring');
const providerPort = Number(process.env.DEMO_PROVIDER_PORT);
await startDemoProviders(providerPort);

async function evaluate(req) {
  const { id, personId, fixture } = await body(req);
  if (typeof id !== 'string' || !uuidPattern.test(id) || typeof personId !== 'string'
      || !uuidPattern.test(personId) || typeof fixture !== 'string' || !Object.hasOwn(demoIdentities, fixture)) {
    fail(422, 'Identidad demo desconocida.');
  }
  const started = performance.now();
  const existing = await db.query('SELECT person_id, snapshot, complete FROM evaluations WHERE id = $1', [id]);
  const previous = existing.rows[0];
  if (previous) {
    if (previous.person_id !== personId) fail(409, 'La evaluación ya tiene otra identidad.');
    if (previous.complete) return storage.decrypt(previous.snapshot);
  }
  const observations = await collectSources(fixture, providerPort);
  const snapshot = observations.map((source, index) => {
    const feature = source.value === null ? null : source.value / 100;
    return { ...source, feature, weight: weights[index], reference: reference[index],
      contribution: feature === null ? null : weights[index] * (feature - reference[index]) };
  });
  const base = weights.reduce((sum, weight, index) => sum + weight * reference[index], bias);
  const complete = snapshot.every(source => source.feature !== null);
  const logOdds = complete ? snapshot.reduce((sum, source) => sum + source.contribution, base) : null;
  const probability = complete ? 1 / (1 + Math.exp(-logOdds)) : null;
  const score = complete ? Math.round(300 + 550 * probability) : null;
  const result = { version, bias, base, logOdds, score, probability, sources: snapshot, weights, reference,
    risk: score === null ? null : score >= 700 ? 'Bajo' : score >= 650 ? 'Medio' : 'Alto',
    durationMs: Math.round(performance.now() - started) };
  const saved = await db.query(
    'INSERT INTO evaluations (id, person_id, snapshot, complete) VALUES ($1, $2, $3, $4) ' +
    'ON CONFLICT (id) DO UPDATE SET snapshot = EXCLUDED.snapshot, complete = EXCLUDED.complete ' +
    'WHERE evaluations.person_id = EXCLUDED.person_id AND NOT evaluations.complete RETURNING snapshot',
    [id, personId, storage.encrypt(result), complete]);
  if (saved.rowCount) return result;
  const winner = await db.query('SELECT person_id, snapshot FROM evaluations WHERE id = $1', [id]);
  if (winner.rows[0].person_id !== personId) fail(409, 'La evaluación ya tiene otra identidad.');
  return storage.decrypt(winner.rows[0].snapshot);
}

listen((req, res, path) => {
  requireService(req);
  if (path !== '/evaluations' || req.method !== 'POST') fail(404, 'Ruta no disponible.');
  return evaluate(req);
});
