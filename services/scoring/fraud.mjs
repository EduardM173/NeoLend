import { db } from '../../storage/db.mjs';

const registry = [{ id: 'REGISTRO-DEMO-01', portrait: '0e14dde91219e4ecdcd82217e5e91812' }];
const threshold = Number(process.env.FRAUD_DISTANCE_THRESHOLD ?? 0.08);
if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw new Error('Umbral académico de fraude inválido.');

function pattern(portrait) {
  const pixels = [...Buffer.from(portrait, 'hex')];
  const mean = pixels.reduce((sum, value) => sum + value, 0) / pixels.length;
  return pixels.map(value => (value - mean) / 255);
}

export async function fraudFor(storage, id, portrait) {
  const existing = (await db.query('SELECT snapshot FROM fraud_matches WHERE id=$1', [id])).rows[0];
  if (existing) return storage.decrypt(existing.snapshot);
  const observed = pattern(portrait);
  const matches = registry.map(entry => {
    const registered = pattern(entry.portrait);
    const squared = observed.reduce((sum, value, index) => sum + (value - registered[index]) ** 2, 0);
    return { matchId: entry.id, distance: Math.sqrt(squared / observed.length) };
  }).sort((a, b) => a.distance - b.distance);
  const closest = matches[0];
  const result = { matched: closest.distance <= threshold, distance: closest.distance, threshold,
    matchId: closest.distance <= threshold ? closest.matchId : null, method: 'Distancia RMS sobre retratos académicos locales' };
  await db.query('INSERT INTO fraud_matches VALUES($1,$2) ON CONFLICT DO NOTHING', [id, storage.encrypt(result)]);
  return result;
}
