import { db, now, body, fail, listen, requireService } from './shared.mjs';

db.exec(`
  CREATE TABLE IF NOT EXISTS models (version TEXT PRIMARY KEY, parameters TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS evaluations (id TEXT PRIMARY KEY, person_id TEXT NOT NULL, snapshot TEXT NOT NULL)
`);
const model = { weights: [1.9, 1.5, 1.35, 1.15], reference: [0.5, 0.5, 0.5, 0.5], bias: -2.9 };
db.prepare('INSERT OR IGNORE INTO models VALUES (?,?)').run('1.0.0', JSON.stringify(model));
const sources = [
  { name: 'Buró de crédito', metric: 'Historial al día', values: [95, 88, 18, null] },
  { name: 'Servicios públicos', metric: 'Pagos puntuales', values: [88, 94, 36, 75] },
  { name: 'Billetera digital', metric: 'Regularidad de transacciones', values: [91, 78, 28, 87] },
  { name: 'Comercio electrónico', metric: 'Compras sin incidencias', values: [74, 89, 20, 82] }
];
const fixtures = ['ALBA-450', 'DIEGO-750', 'LUCIA-BAJO', 'MATEO-SIN-BURO'];

listen(async (req, res, path) => {
  requireService(req);
  if (path !== '/evaluations' || req.method !== 'POST') fail(404, 'Ruta no disponible.');
  const { id, personId, fixture } = await body(req);
  const index = fixtures.indexOf(fixture);
  if (index < 0 || typeof id !== 'string' || typeof personId !== 'string') fail(422, 'Identidad demo desconocida.');
  const previous = db.prepare('SELECT * FROM evaluations WHERE id=?').get(id);
  if (previous) {
    if (previous.person_id !== personId) fail(409, 'La evaluación ya tiene otra identidad.');
    return JSON.parse(previous.snapshot);
  }
  const started = performance.now();
  const version = '1.0.0';
  const { weights, reference, bias } = JSON.parse(db.prepare('SELECT parameters FROM models WHERE version=?').get(version).parameters);
  const snapshot = await Promise.all(sources.map(async (source, i) => {
    const value = source.values[index];
    const feature = value === null ? null : value / 100;
    return { name: source.name, metric: source.metric, provider: 'Proveedor académico local', observedAt: now(),
      validUntil: new Date(Date.now() + 900000).toISOString(), value, feature, weight: weights[i], reference: reference[i],
      status: value === null ? 'SIN_DATOS' : 'DISPONIBLE',
      contribution: feature === null ? null : weights[i] * (feature - reference[i]) };
  }));
  const base = bias + weights.reduce((sum, weight, i) => sum + weight * reference[i], 0);
  const complete = snapshot.every(source => source.feature !== null);
  const logOdds = complete ? snapshot.reduce((sum, source) => sum + source.contribution, base) : null;
  const probability = complete ? 1 / (1 + Math.exp(-logOdds)) : null;
  const score = complete ? Math.round(300 + 550 * probability) : null;
  const result = { version, bias, base, logOdds, score, probability, sources: snapshot, weights, reference,
    risk: score === null ? null : score >= 700 ? 'Bajo' : score >= 650 ? 'Medio' : 'Alto',
    durationMs: Math.round(performance.now() - started) };
  db.prepare('INSERT OR IGNORE INTO evaluations VALUES (?,?,?)').run(id, personId, JSON.stringify(result));
  return JSON.parse(db.prepare('SELECT snapshot FROM evaluations WHERE id=?').get(id).snapshot);
});
