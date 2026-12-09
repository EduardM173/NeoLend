import { createHash, randomUUID } from 'node:crypto';
import { atomic, db } from '../../storage/db.mjs';
import { encryptedStorage } from '../../storage/secrets.mjs';
import { body, fail, listen, now, requireService } from '../../shared/http.mjs';
import { callService, principal } from '../../shared/service-client.mjs';
import { uuidPattern } from '../../shared/fixtures.mjs';
import { balanceOf, businessDay, dateIsValid, day, installmentBalance, installments, monthAfter, overdueOf,
  outstandingInterest, outstandingPrincipal, xirr } from './loan-math.mjs';

const { encrypt, decrypt } = encryptedStorage('portfolio');
const channels = ['WhatsApp', 'SMS', 'Email'];
const sandbox = 'Sandbox académico de cartera';
const loanColumns = 'id, application_id, account_id, fund_id, snapshot';

function requireId(value) {
  if (typeof value !== 'string' || !uuidPattern.test(value)) fail(422, 'Identificador inválido.');
  return value;
}

function cents(value) {
  if (typeof value !== 'string' || !/^\d{1,14}(?:\.\d{1,2})?$/.test(value)) fail(422, 'Ingresa un monto con hasta dos decimales.');
  const [whole, fraction = ''] = value.split('.');
  const total = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(total) || total <= 0) fail(422, 'Ingresa un monto positivo.');
  return total;
}

function text(value, message, limit = 60) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) fail(422, message);
  return value.trim();
}

async function rowFor(client, id, lock = false) {
  const result = await client.query('SELECT ' + loanColumns + ' FROM loans WHERE id=$1 AND snapshot IS NOT NULL' +
    (lock ? ' FOR UPDATE' : ''), [id]);
  if (!result.rowCount) fail(404, 'Préstamo no encontrado.');
  return result.rows[0];
}

async function schedule(client, id, generation) {
  const result = await client.query('SELECT snapshot FROM installments WHERE loan_id=$1 AND generation=$2 ORDER BY position', [id, generation]);
  return result.rows.map(row => decrypt(row.snapshot));
}

async function writeSchedule(client, loanId, generation, rows) {
  for (const row of rows) {
    await client.query('INSERT INTO installments VALUES ($1,$2,$3,$4,$5,$6)',
      [row.id, loanId, row.due, row.position, generation, encrypt(row)]);
  }
}

async function history(client, table, id) {
  // Table names are fixed call-site literals.
  return (await client.query('SELECT snapshot FROM ' + table + ' WHERE loan_id=$1', [id])).rows
    .map(row => decrypt(row.snapshot)).sort((a, b) => a.created.localeCompare(b.created));
}

function loanView(row, loan, plan) {
  const balance = balanceOf(plan);
  const overdue = overdueOf(plan);
  return { id: row.id, applicationId: row.application_id, fundId: row.fund_id, ...loan,
    balance, overdue, status: !balance ? 'PAGADO' : overdue ? 'MOROSO' : 'ACTIVO',
    next: plan.find(item => installmentBalance(item) > 0) || null };
}

async function details(client, row, collections = false) {
  const loan = decrypt(row.snapshot);
  const plan = await schedule(client, row.id, loan.generation);
  const result = { ...loanView(row, loan, plan), installments: plan };
  if (!collections) return result;
  result.payments = await history(client, 'payments', row.id);
  result.arrangements = await history(client, 'arrangements', row.id);
  result.restructurings = await history(client, 'restructurings', row.id);
  result.bureauReports = await history(client, 'bureau_reports', row.id);
  result.notifications = (await client.query(
    'SELECT n.channel,n.reminder_day::text,n.created,COALESCE(r.status,\'PENDIENTE\') AS status FROM notifications n LEFT JOIN provider_receipts r USING(id) WHERE n.loan_id=$1 ORDER BY n.created DESC', [row.id])).rows;
  return result;
}

async function createLoan(client, id, application, account, fund, loan) {
  const insert = await client.query('INSERT INTO loans (id,application_id,account_id,fund_id,snapshot) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id',
    [id, application, account, fund, encrypt(loan)]);
  if (insert.rowCount) await writeSchedule(client, id, 1, installments(loan.principal, loan.rate, loan.term, loan.date));
  return insert.rowCount > 0;
}

function destination(input) {
  switch (input.channel) {
    case 'billetera': return { channel: input.channel, target: text(input.wallet, 'Ingresa el identificador de la billetera.') };
    case 'banco': return { channel: input.channel, bank: text(input.bank, 'Ingresa el banco.'),
      target: text(input.bankAccount, 'Ingresa el número de cuenta.') };
    case 'corresponsal':
      if (!['Centro', 'Zona Sur'].includes(input.branch)) fail(422, 'Selecciona un punto académico.');
      return { channel: input.channel, target: input.branch };
    default: fail(422, 'Selecciona el canal del desembolso.');
  }
}

function disbursementView(row) {
  if (!row) return null;
  const value = decrypt(row.snapshot);
  return { status: row.status, channel: value.channel, provider: sandbox, ticket: value.channel === 'corresponsal' ? row.request_id.slice(0, 8) : undefined,
    loanId: value.loanId, error: value.error };
}

async function provider(req, operation) {
  requireService(req);
  const input = await body(req);
  const id = requireId(input.id);
  return atomic(async client => {
    const initial = input.failure ? 'FALLIDO' : input.channel === 'corresponsal' ? 'ESPERA_ENTREGA' : 'CONFIRMADO';
    await client.query('INSERT INTO provider_receipts(id,status) VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, initial]);
    if (operation === 'handover') {
      if (input.channel !== 'corresponsal' || input.ticket !== id.slice(0, 8)) fail(422, 'Código de entrega académico inválido.');
      await client.query("UPDATE provider_receipts SET status='CONFIRMADO', acknowledged_at=now() WHERE id=$1 AND status='ESPERA_ENTREGA'", [id]);
    }
    const result = await client.query('SELECT status, acknowledged_at FROM provider_receipts WHERE id=$1', [id]);
    return result.rows[0];
  });
}

async function recordDelivery(req) {
  requireService(req);
  const { id, channel } = await body(req);
  if (typeof id !== 'string' || !/^[0-9a-f-]{36,64}$/.test(id) || ![...channels,'Buró'].includes(channel)) {
    fail(422, 'Envío académico inválido.');
  }
  await db.query("INSERT INTO provider_receipts(id,status) VALUES($1,'REGISTRADO_EN_SANDBOX') ON CONFLICT DO NOTHING", [id]);
  return { status: 'REGISTRADO_EN_SANDBOX' };
}
const deliveryId = (scope, id) => createHash('sha256').update(scope + ':' + id).digest('hex');

let flushing = false;
async function flushOutbox() {
  if (flushing) return;
  flushing = true;
  try {
    const result = await db.query('SELECT id,payload FROM portfolio_outbox WHERE NOT delivered ORDER BY id LIMIT 25');
    for (const item of result.rows) {
      try {
        await callService('credit', '/internal/disbursements', { data: decrypt(item.payload) });
        await db.query('UPDATE portfolio_outbox SET delivered=TRUE WHERE id=$1', [item.id]);
      } catch (error) {
        console.error('Sincronización de cartera pendiente:', error.status || error.name);
      }
    }
  } finally {
    flushing = false;
  }
}

async function disburse(req, user, id, handover) {
  const input = await body(req);
  const request = requireId(req.headers['idempotency-key']);
  const approved = await callService('credit', '/internal/applications/' + id, { user });
  const selection = handover ? null : destination(input);
  const attempt = await atomic(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [id]);
    const current = (await client.query('SELECT * FROM disbursements WHERE application_id=$1', [id])).rows[0];
    if (current?.status === 'CONFIRMADO') return current;
    if (current && current.status === 'FALLIDO' && request === current.request_id) return current;
    if (current && current.status !== 'FALLIDO') {
      const saved = decrypt(current.snapshot);
      if (!handover && (saved.channel !== selection.channel || saved.target !== selection.target || saved.bank !== selection.bank)) {
        fail(409, 'Ya hay un desembolso en curso para este crédito.');
      }
      if (handover && saved.channel !== 'corresponsal') fail(422, 'El desembolso no usa entrega en efectivo.');
      return current;
    }
    if (handover) fail(409, 'Primero solicita el retiro en un corresponsal.');
    if (approved.state !== 'APROBADO') fail(409, 'El crédito no está disponible para desembolso.');
    const created = await client.query(
      "INSERT INTO disbursements VALUES ($1,$2,$3,'PENDIENTE',$4) ON CONFLICT (application_id) DO UPDATE SET request_id=EXCLUDED.request_id,status=EXCLUDED.status,snapshot=EXCLUDED.snapshot RETURNING *",
      [id, user.id, request, encrypt({ ...selection, approved })]);
    return created.rows[0];
  }).catch(error => {
    if (error.code === '23505') fail(409, 'La clave de envío se usó para otro desembolso.');
    throw error;
  });
  if (['CONFIRMADO','FALLIDO'].includes(attempt.status) || attempt.status === 'ESPERA_ENTREGA' && !handover) return disbursementView(attempt);
  const value = decrypt(attempt.snapshot);
  const receipt = await callService('portfolio', '/sandbox/' + (handover ? 'handover' : 'transfer'), {
    data: { id: attempt.request_id, channel: value.channel, ticket: input.ticket,
      failure: value.target.toLowerCase() === 'fallo-demo' }
  });
  const row = await atomic(async client => {
    const latest = (await client.query('SELECT * FROM disbursements WHERE application_id=$1 FOR UPDATE', [id])).rows[0];
    if (latest.request_id !== attempt.request_id || latest.status === 'CONFIRMADO') return latest;
    if (receipt.status === 'CONFIRMADO') {
      const application = value.approved;
      const fund = application.risk === 'Alto' ? 'FONDO-B' : 'FONDO-A';
      const loanId = randomUUID();
      const date = businessDay(receipt.acknowledged_at);
      const loan = { principal: application.cents, rate: application.rate, term: application.term, date, generation: 1,
        identity: application.identity, risk: application.risk, channel: value.channel, origin: 'Desembolso académico' };
      await createLoan(client, loanId, id, user.id, fund, loan);
      value.loanId = loanId;
      const payload = { id, loanId, channel: value.channel, confirmedAt: receipt.acknowledged_at, receipt: attempt.request_id };
      await client.query('INSERT INTO portfolio_outbox(id,payload) VALUES($1,$2) ON CONFLICT DO NOTHING', [id, encrypt(payload)]);
    } else if (receipt.status === 'FALLIDO') {
      value.error = 'El proveedor académico rechazó el destino de prueba.';
    }
    return (await client.query('UPDATE disbursements SET status=$2,snapshot=$3 WHERE application_id=$1 RETURNING *',
      [id, receipt.status, encrypt(value)])).rows[0];
  });
  await flushOutbox();
  return disbursementView(row);
}

async function collections(req, id, operation) {
  const input = await body(req);
  const key = typeof req.headers['idempotency-key'] === 'string' ? requireId(req.headers['idempotency-key']) : randomUUID();
  const reportPeriod = businessDay().slice(0, 7);
  let receipt;
  if (operation === 'bureau') {
    await rowFor(db, id);
    receipt = await callService('portfolio', '/sandbox/delivery', { data: { id: deliveryId('bureau', id + reportPeriod), channel: 'Buró' } });
  }
  return atomic(async client => {
    const row = await rowFor(client, id, true);
    const loan = decrypt(row.snapshot);
    const plan = await schedule(client, id, loan.generation);
    const created = now();
    const today = businessDay();
    const balance = balanceOf(plan);
    if (operation === 'payment') {
      const reference = text(input.reference, 'Ingresa la referencia del pago.');
      const payment = { cents: cents(input.amount), date: input.date, reference };
      const found = (await client.query('SELECT snapshot FROM payments WHERE loan_id=$1 AND reference=$2', [id, reference])).rows[0];
      if (found) {
        const saved = decrypt(found.snapshot);
        if (saved.cents !== payment.cents || saved.date !== payment.date) fail(409, 'La referencia de pago ya fue utilizada.');
        return details(client, row, true);
      }
      if (!dateIsValid(payment.date) || payment.date < loan.date || payment.date > today) fail(422, 'Ingresa una fecha entre el desembolso y hoy.');
      if (payment.cents > balance) fail(422, 'El abono supera el saldo pendiente.');
      let remaining = payment.cents;
      const allocations = [];
      for (const item of plan) {
        if (!remaining) break;
        const interest = Math.min(remaining, outstandingInterest(item));
        remaining -= interest;
        const principalCents = Math.min(remaining, outstandingPrincipal(item));
        remaining -= principalCents;
        if (!interest && !principalCents) continue;
        item.paidInterest += interest;
        item.paidPrincipal += principalCents;
        allocations.push({ installmentId: item.id, interest, principal: principalCents });
        await client.query('UPDATE installments SET snapshot=$2 WHERE id=$1', [item.id, encrypt(item)]);
      }
      await client.query('INSERT INTO payments VALUES($1,$2,$3,$4)', [randomUUID(), id, reference, encrypt({ ...payment, created, allocations })]);
    } else if (operation === 'arrangement') {
      const amount = cents(input.amount);
      const previous = (await client.query('SELECT loan_id,snapshot FROM arrangements WHERE id=$1', [key])).rows[0];
      if (previous) {
        const value = decrypt(previous.snapshot);
        if (previous.loan_id !== id || value.amount !== amount || value.date !== input.date) fail(409, 'La clave ya se usó para otro acuerdo.');
        return details(client, row, true);
      }
      if (!dateIsValid(input.date) || input.date < today || amount > balance) fail(422, 'Indica una fecha vigente y un importe dentro del saldo.');
      await client.query('INSERT INTO arrangements VALUES($1,$2,$3)', [key, id, encrypt({ amount, date: input.date, created })]);
    } else if (operation === 'restructure') {
      const term = Number(input.term);
      const prior = (await client.query('SELECT loan_id,snapshot FROM restructurings WHERE id=$1', [key])).rows[0];
      if (prior) {
        if (prior.loan_id !== id || decrypt(prior.snapshot).term !== term) fail(409, 'La clave ya se usó para otra reestructuración.');
        return details(client, row, true);
      }
      if (!Number.isInteger(term) || term < 1 || term > 36 || !balance) fail(422, 'Indica entre 1 y 36 cuotas para un préstamo con saldo.');
      const previous = loan.generation;
      const principal = plan.reduce((sum, item) => sum + outstandingPrincipal(item) + (item.due <= today ? outstandingInterest(item) : 0), 0);
      if (!principal) fail(409, 'El saldo no contiene capital ni interés vencido para reestructurar.');
      const generation = previous + 1;
      await writeSchedule(client, id, generation, installments(principal, loan.rate, term, today));
      loan.generation = generation;
      loan.term = term;
      row.snapshot = encrypt(loan);
      await client.query('UPDATE loans SET snapshot=$2 WHERE id=$1', [id, row.snapshot]);
      await client.query('INSERT INTO restructurings VALUES($1,$2,$3)',
        [key, id, encrypt({ term, principal, previous, generation, created, priorSchedule: plan })]);
    } else {
      const period = reportPeriod;
      const report = { period, created, status: receipt.status, provider: sandbox, balance, overdue: overdueOf(plan) };
      await client.query('INSERT INTO bureau_reports VALUES($1,$2,$3,$4) ON CONFLICT (loan_id,period) DO NOTHING',
        [randomUUID(), id, period, encrypt(report)]);
    }
    return details(client, row, true);
  }).catch(error => {
    if (error.code === '23505') fail(409, 'La clave de registro ya fue utilizada.');
    throw error;
  });
}

async function reminders() {
  const today = businessDay();
  const until = day(Date.parse(today) + 5 * 86400000);
  const result = await db.query(
    'SELECT i.id,i.loan_id,i.snapshot AS installment,l.snapshot AS loan,i.generation FROM installments i JOIN loans l ON l.id=i.loan_id WHERE i.due<=$1 AND l.snapshot IS NOT NULL', [until]);
  for (const row of result.rows) {
    if (row.generation !== decrypt(row.loan).generation || !installmentBalance(decrypt(row.installment))) continue;
    for (const channel of channels) {
      await db.query('INSERT INTO notifications(id,loan_id,installment_id,channel,reminder_day) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
        [deliveryId('reminder',row.id + channel + today), row.loan_id, row.id, channel, today]);
    }
  }
  const pending = await db.query('SELECT n.id,n.channel FROM notifications n LEFT JOIN provider_receipts r USING(id) WHERE r.id IS NULL LIMIT 100');
  for (const notice of pending.rows) {
    await callService('portfolio', '/sandbox/delivery', { data: notice });
  }
}

async function investor(user) {
  if (!user.fund) fail(403, 'La cuenta no tiene un fondo asignado.');
  const fund = (await db.query('SELECT * FROM funds WHERE id=$1', [user.fund])).rows[0];
  if (!fund) fail(404, 'Fondo no encontrado.');
  const rows = (await db.query('SELECT ' + loanColumns + ' FROM loans WHERE fund_id=$1 AND snapshot IS NOT NULL', [fund.id])).rows;
  const flows = [];
  const groups = {};
  const projection = {};
  for (const row of rows) {
    const loan = decrypt(row.snapshot);
    const plan = await schedule(db, row.id, loan.generation);
    const payments = await history(db, 'payments', row.id);
    const group = groups[loan.risk] ||= { risk: loan.risk, balance: 0, overdue: 0 };
    group.balance += balanceOf(plan);
    group.overdue += overdueOf(plan);
    flows.push({ date: loan.date, cents: -loan.principal }, ...payments.map(payment => ({date: payment.date, cents: payment.cents})));
    const today = businessDay();
    for (const item of plan) {
      const due = item.due < today ? today : item.due;
      projection[due] = (projection[due] || 0) + installmentBalance(item);
    }
  }
  const segments = Object.values(groups);
  return { fund, updated: now(), irr: xirr(flows),
    balance: segments.reduce((sum, segment) => sum + segment.balance, 0), segments,
    projection: Object.entries(projection).filter(([, amount]) => amount > 0)
      .sort(([a], [b]) => a.localeCompare(b)).map(([date, amount]) => ({ date, amount })) };
}

await atomic(async client => {
  await client.query("INSERT INTO funds VALUES ('FONDO-A','Fondo Altiplano'),('FONDO-B','Fondo Oriente') ON CONFLICT DO NOTHING");
  const seeds = [
    ['e9eed311-31b9-4acc-b666-079c9a100001', 'FONDO-A', 'María Quispe', 'Medio', 42000, -3],
    ['e9eed311-31b9-4acc-b666-079c9a100002', 'FONDO-B', 'Elías Méndez', 'Bajo', 64000, 0]
  ];
  for (const [id, fund, identity, risk, principalCents, months] of seeds) {
    const date = monthAfter(businessDay(), months);
    const loan = { date, identity, risk, principal: principalCents, rate: 1800, term: 6, generation: 1,
      channel: 'billetera', origin: 'Semilla académica' };
    if (await createLoan(client, id, 'seed-' + id, null, fund, loan) && months < 0) {
      const [first] = await schedule(client, id, 1);
      first.paidInterest = first.interestCents;
      first.paidPrincipal = first.principalCents;
      await client.query('UPDATE installments SET snapshot=$2 WHERE id=$1', [first.id, encrypt(first)]);
      await client.query('INSERT INTO payments VALUES($1,$2,$3,$4)', [randomUUID(), id, 'DEMO-ABONO-01',
        encrypt({ cents: first.paidInterest + first.paidPrincipal, date: first.due, reference: 'DEMO-ABONO-01', created: now(),
          allocations: [{ installmentId: first.id, interest: first.paidInterest, principal: first.paidPrincipal }] })]);
    }
  }
});

let servicing = false;
async function cycle() {
  if (servicing) return;
  servicing = true;
  try {
    await flushOutbox();
    await reminders();
  } catch (error) {
    console.error('Cartera programada:', error.code || error.name);
  } finally {
    servicing = false;
  }
}

listen(async (req, res, path) => {
  const method = req.method;
  if (method === 'POST' && ['/sandbox/transfer', '/sandbox/handover'].includes(path)) return provider(req, path.split('/').at(-1));
  if (method === 'POST' && path === '/sandbox/delivery') return recordDelivery(req);
  const fund = path === '/fund';
  if (method === 'GET' && fund) return investor(principal(req, 'inversionista'));
  if (method === 'GET' && path === '/collections') {
    principal(req, 'gestor');
    const result = await db.query('SELECT ' + loanColumns + ' FROM loans WHERE snapshot IS NOT NULL ORDER BY id');
    const loans = [];
    for (const row of result.rows) {
      const loan = decrypt(row.snapshot);
      loans.push(loanView(row, loan, await schedule(db, row.id, loan.generation)));
    }
    return loans;
  }
  const collection = /^\/collections\/([a-f0-9-]+)(?:\/(payment|arrangement|restructure|bureau))?$/.exec(path);
  if (collection) {
    principal(req, 'gestor');
    const id = requireId(collection[1]);
    if (method === 'GET' && !collection[2]) return details(db, await rowFor(db, id), true);
    if (method === 'POST' && collection[2]) return collections(req, id, collection[2]);
  }
  const withdrawal = /^\/disbursements\/([a-f0-9-]+)(\/handover)?$/.exec(path);
  if (withdrawal) {
    const user = principal(req, 'solicitante');
    const id = requireId(withdrawal[1]);
    if (method === 'GET' && !withdrawal[2]) {
      const approved = await callService('credit', '/internal/applications/' + id, { user });
      const row = (await db.query('SELECT * FROM disbursements WHERE application_id=$1 AND account_id=$2', [id, user.id])).rows[0];
      return { approved, transfer: disbursementView(row) };
    }
    if (method === 'POST') return disburse(req, user, id, Boolean(withdrawal[2]));
  }
  const loan = /^\/loans\/([a-f0-9-]+)$/.exec(path);
  if (method === 'GET' && loan) {
    const user = principal(req, 'solicitante');
    const row = await rowFor(db, requireId(loan[1]));
    if (row.account_id !== user.id) fail(404, 'Préstamo no encontrado.');
    return details(db, row);
  }
  fail(404, 'Ruta no disponible.');
});
setInterval(cycle, 15000).unref();
void cycle();
