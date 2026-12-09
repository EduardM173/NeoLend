import { atomic, db } from '../../storage/db.mjs';
import { fail, listen, requireService } from '../../shared/http.mjs';
import { principal } from '../../shared/service-client.mjs';
import { uuidPattern } from '../../shared/fixtures.mjs';

const courseId = 'finanzas-esenciales';
const courseTitle = 'Finanzas esenciales';
const contents = [
  ['presupuesto', 'Organiza tu presupuesto', 'Identifica tus ingresos del mes y clasifica tus gastos en fijos y variables. Resta ambos del ingreso y reserva una parte del saldo para imprevistos.'],
  ['costos', 'Compara el costo del crédito', 'Compara la tasa, el plazo y el total de cuotas. Un plazo más largo puede bajar la cuota mensual y elevar el interés total.'],
  ['pagos', 'Planifica tus pagos', 'Anota fechas de vencimiento y separa el importe de la cuota. Si prevés un atraso, solicita opciones antes del vencimiento.']
];

async function benefit(client, person) {
  const result = person && await client.query('SELECT course_id FROM rewards WHERE person_id=$1 LIMIT 1', [person]);
  return result?.rowCount ? { points: 20, discount: 100 } : { points: 0, discount: 0 };
}

async function courses(client, person) {
  const content = await client.query(
    'SELECT a.*,p.person_id IS NOT NULL AS completed FROM activities a LEFT JOIN progress p ON p.activity_id=a.id AND p.person_id=$1 ORDER BY a.position', [person || null]);
  return { id: courseId, title: courseTitle, activities: content.rows, benefit: await benefit(client, person), linked: Boolean(person) };
}

await atomic(async client => {
  await client.query('INSERT INTO courses VALUES ($1,$2) ON CONFLICT DO NOTHING', [courseId, courseTitle]);
  for (const [index, [id, title, content]] of contents.entries()) {
    await client.query('INSERT INTO activities VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [id, courseId, index + 1, title, content]);
  }
});

listen(async (req, res, path) => {
  const method = req.method;
  const lookup = /^\/rewards\/([a-f0-9-]+)$/.exec(path);
  if (method === 'GET' && lookup) {
    requireService(req);
    if (!uuidPattern.test(lookup[1])) fail(422, 'Identidad inválida.');
    return benefit(db, lookup[1]);
  }
  const user = principal(req, 'solicitante');
  if (method === 'GET' && path === '/course') return courses(db, user.person);
  const activity = /^\/activities\/([a-z]+)\/complete$/.exec(path);
  if (method === 'POST' && activity) {
    if (!user.person) fail(409, 'Vincula tu documento enviando una solicitud antes de guardar el progreso.');
    return atomic(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [user.person]);
      const known = await client.query('SELECT id FROM activities WHERE id=$1', [activity[1]]);
      if (!known.rowCount) fail(404, 'Actividad no encontrada.');
      await client.query('INSERT INTO progress VALUES($1,$2) ON CONFLICT DO NOTHING', [user.person, activity[1]]);
      const remaining = await client.query(
        'SELECT 1 FROM activities a WHERE a.course_id=$1 AND NOT EXISTS (SELECT 1 FROM progress p WHERE p.activity_id=a.id AND p.person_id=$2) LIMIT 1',
        [courseId, user.person]);
      if (!remaining.rowCount) await client.query('INSERT INTO rewards VALUES($1,$2) ON CONFLICT DO NOTHING', [user.person, courseId]);
      return courses(client, user.person);
    });
  }
  fail(404, 'Ruta no disponible.');
});
