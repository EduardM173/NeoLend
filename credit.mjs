import { createCipheriv, createDecipheriv, createHash, createHmac, generateKeyPairSync, randomBytes, randomUUID, scryptSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { atomic, body, db, equal, fail, listen, now, secret, token } from './shared.mjs';

db.exec([
  'CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, role TEXT NOT NULL, hash TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, account TEXT REFERENCES accounts, expires INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS persons (id TEXT PRIMARY KEY, identity TEXT NOT NULL UNIQUE, account TEXT NOT NULL UNIQUE REFERENCES accounts)',
  'CREATE TABLE IF NOT EXISTS applications (id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES persons, account TEXT NOT NULL REFERENCES accounts, request TEXT NOT NULL, fingerprint TEXT NOT NULL, UNIQUE(account,request))',
  'CREATE TABLE IF NOT EXISTS projection (id TEXT PRIMARY KEY REFERENCES applications, created TEXT NOT NULL, state TEXT NOT NULL, snapshot TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS credit_events (id TEXT PRIMARY KEY, aggregate TEXT NOT NULL REFERENCES applications, version INTEGER NOT NULL, envelope TEXT NOT NULL, hash TEXT NOT NULL, signature TEXT NOT NULL, UNIQUE(aggregate,version))',
  "CREATE TRIGGER IF NOT EXISTS no_event_update BEFORE UPDATE ON credit_events BEGIN SELECT RAISE(ABORT,'append only'); END",
  "CREATE TRIGGER IF NOT EXISTS no_event_delete BEFORE DELETE ON credit_events BEGIN SELECT RAISE(ABORT,'append only'); END"
].join(';'));
const key = secret('credit-aes.key', () => randomBytes(32));
const indexKey = secret('credit-index.key', () => randomBytes(32));
const signingKey = secret('credit-signing.pem', () => generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'pem'}));
const digest = value => createHash('sha256').update(value).digest('hex');
function encrypt(value) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const output = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), output]).toString('base64');
}
function decrypt(value) {
  const bytes = Buffer.from(value,'base64');
  const cipher = createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  cipher.setAuthTag(bytes.subarray(12,28));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]));
}
function append(item,type,actor,data=item) {
  const previous = db.prepare('SELECT id,version,hash FROM credit_events WHERE aggregate=? ORDER BY version DESC LIMIT 1').get(item.id);
  const id = randomUUID();
  const version = (previous?.version ?? 0) + 1;
  const envelope = JSON.stringify({ schema:1, id, aggregate:item.id, version, type, actor, occurredAt:now(),
    correlationId:item.id, causationId:previous?.id ?? null, previousHash:previous?.hash ?? null, payload:encrypt(data) });
  const hash = digest(envelope);
  db.prepare('INSERT INTO credit_events VALUES (?,?,?,?,?,?)').run(id,item.id,version,envelope,hash,
    sign(null,Buffer.from(hash,'hex'),signingKey).toString('base64'));
  db.prepare('INSERT INTO projection VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,snapshot=excluded.snapshot')
    .run(item.id,item.created,item.state,encrypt(item));
}
const hashPassword = (password,salt=token()) => salt + ':' + scryptSync(password,salt,64).toString('hex');
const unknownHash = hashPassword(token());
const account = email => db.prepare('SELECT * FROM accounts WHERE email=?').get(email);
for (const role of ['solicitante','analista']) {
  const email = role + '@neolend.demo';
  if (!account(email)) db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(randomUUID(),email,role,hashPassword('NeoLendDemo2026!'));
}
const fixtures = { 'ALBA-450':'Alba Vargas','DIEGO-750':'Diego Rojas','LUCIA-BAJO':'Lucía Flores','MATEO-SIN-BURO':'Mateo Salas' };
const browserPort = process.env.PORT || '8080';
function cookie(res,value,age) {
  res.setHeader('Set-Cookie','neolend='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age);
}
async function login(req,res,register) {
  const {email,password} = await body(req);
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      typeof password !== 'string' || password.length > 128 || password.length < (register ? 10 : 1)) {
    fail(422,register ? 'Ingresa un correo y una contraseña de al menos 10 caracteres.' : 'Verifica tu correo y contraseña.');
  }
  const address = email.trim().toLowerCase();
  let user = account(address);
  if (register) {
    if (user) fail(409,'El correo ya tiene una cuenta.');
    user = { id:randomUUID(),email:address,role:'solicitante' };
    db.prepare('INSERT INTO accounts VALUES (?,?,?,?)').run(user.id,address,user.role,hashPassword(password));
  } else {
    const hash = user?.hash || unknownHash;
    if (!equal(hash,hashPassword(password,hash.split(':')[0])) || !user) fail(401,'Correo o contraseña incorrectos.');
  }
  const session = token();
  db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(session),user.id,Date.now()+28800000);
  cookie(res,session,28800);
  return {email:user.email,role:user.role};
}
function authenticate(req) {
  const raw = req.headers.cookie?.match(/(?:^|;\s*)neolend=([a-f0-9]{64})(?:;|$)/)?.[1];
  const user = raw && db.prepare('SELECT a.id,a.email,a.role,s.id AS session FROM sessions s JOIN accounts a ON a.id=s.account WHERE s.id=? AND s.expires>?')
    .get(digest(raw),Date.now());
  if (!user) fail(401,'Inicia sesión para continuar.');
  return user;
}
function requireRole(user,role) {
  if (user.role !== role) fail(403,'Tu cuenta no tiene permiso para esta acción.');
}
const select = 'SELECT p.snapshot,a.account,a.person FROM projection p JOIN applications a USING(id)';
const find = id => db.prepare(select+' WHERE p.id=?').get(id);
function view(row,role) {
  const item = decrypt(row.snapshot);
  const {evaluation,identity,fixture,documentHash,...summary} = item;
  return role === 'analista' ? {...summary,evaluation,identity,documentHash} : {...summary,score:evaluation?.score ?? null};
}
function amount(value) {
  if (typeof value !== 'string' || !/^\d{1,14}(?:\.\d{1,2})?$/.test(value)) fail(422,'Ingresa un monto válido con hasta dos decimales.');
  const [whole,fraction=''] = value.split('.');
  const cents = Number(whole)*100+Number(fraction.padEnd(2,'0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) fail(422,'El monto debe ser positivo y representable.');
  return cents;
}
const results = {
  APROBADO:['CreditApproved','Aprobación automática según las reglas académicas.'],
  RECHAZADO:['CreditRejected','El puntaje es inferior al mínimo de elegibilidad.'],
  REVISION_MANUAL:['ManualReviewRequested','El monto supera USD 500 y requiere revisión de un analista.'],
  PENDIENTE_DATOS:['CreditPendingData','Falta información de una fuente crítica.']
};
async function apply(req,user) {
  requireRole(user,'solicitante');
  const started = performance.now();
  const input = await body(req);
  const cents = amount(input.amount);
  const fixture = typeof input.document === 'string' && /^NEOLEND DEMO BO\r?\n([A-Z0-9-]+)\r?\n?$/.exec(input.document)?.[1];
  if (!fixture || !Object.hasOwn(fixtures,fixture)) fail(422,'Carga un documento de identidad demo válido.');
  const request = req.headers['idempotency-key'];
  if (typeof request !== 'string' || !/^[a-f0-9-]{36}$/i.test(request)) fail(422,'Identificador de envío inválido.');
  const documentHash = digest(input.document);
  const fingerprint = createHmac('sha256',indexKey).update(JSON.stringify([cents,fixture,documentHash])).digest('hex');
  const row = atomic(() => {
    const previous = db.prepare('SELECT id,fingerprint FROM applications WHERE account=? AND request=?').get(user.id,request);
    if (previous) {
      if (previous.fingerprint !== fingerprint) fail(409,'La clave de envío ya corresponde a otra solicitud.');
      return find(previous.id);
    }
    const identity = createHmac('sha256',indexKey).update('BO:'+fixture).digest('hex');
    let person = db.prepare('SELECT * FROM persons WHERE identity=?').get(identity);
    if (person && person.account !== user.id) fail(409,'No se pudo vincular el documento.');
    if (!person) {
      if (db.prepare('SELECT id FROM persons WHERE account=?').get(user.id)) fail(409,'Usa el documento vinculado a tu cuenta.');
      person = {id:randomUUID()};
      db.prepare('INSERT INTO persons VALUES (?,?,?)').run(person.id,identity,user.id);
    }
    const item = {id:randomUUID(),created:now(),cents,fixture,identity:fixtures[fixture],documentHash,state:'EN_EVALUACION'};
    db.prepare('INSERT INTO applications VALUES (?,?,?,?,?)').run(item.id,person.id,user.id,request,fingerprint);
    append(item,'CreditRequested',user.id,{...item,document:input.document});
    return find(item.id);
  });
  const item = decrypt(row.snapshot);
  if (!['EN_EVALUACION','PENDIENTE_DATOS'].includes(item.state)) return view(row,user.role);
  let evaluation = null;
  try {
    const response = await fetch('http://127.0.0.1:'+process.env.BASE_PORT+'/evaluations',{
      method:'POST',signal:AbortSignal.timeout(20000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.INTERNAL_TOKEN},
      body:JSON.stringify({id:item.id,personId:row.person,fixture})
    });
    if (response.ok) evaluation = await response.json();
  } catch (error) { console.error('Scoring no disponible:',error.name); }
  return atomic(() => {
    const current = find(item.id);
    const latest = decrypt(current.snapshot);
    if (!['EN_EVALUACION','PENDIENTE_DATOS'].includes(latest.state) ||
        latest.state === 'PENDIENTE_DATOS' && (!evaluation || latest.evaluation && evaluation.score === null)) return view(current,user.role);
    const state = evaluation?.score == null ? 'PENDIENTE_DATOS' :
      cents > 50000 ? 'REVISION_MANUAL' : evaluation.score >= 650 ? 'APROBADO' : 'RECHAZADO';
    const final = {...item,state,evaluation,reason:results[state][1],durationMs:Math.round(performance.now()-started)};
    if (evaluation) append({...final,state:'EN_EVALUACION'},'ScoringCompleted','sistema',evaluation);
    append(final,results[state][0],'sistema');
    return view(find(item.id),user.role);
  });
}
async function decide(req,user,id) {
  requireRole(user,'analista');
  const {decision,reason} = await body(req);
  if (!['APROBADO','RECHAZADO'].includes(decision) || typeof reason !== 'string' || reason.trim().length < 3 || reason.length > 500) {
    fail(422,'Ingresa un motivo de entre 3 y 500 caracteres.');
  }
  return atomic(() => {
    const row = find(id);
    if (!row) fail(404,'Solicitud no encontrada.');
    const item = decrypt(row.snapshot);
    if (item.state !== 'REVISION_MANUAL' || item.evaluation?.score == null) fail(409,'La solicitud ya no admite decisiones.');
    append({...item,state:decision,reason:reason.trim()},results[decision][0],user.id);
    return view(find(id),user.role);
  });
}
const files = {'/app.js':'text/javascript','/styles.css':'text/css'};
async function route(req,res,path) {
  const method = req.method;
  if (method === 'GET' && Object.hasOwn(files,path)) {
    res.writeHead(200,{'Content-Type':files[path]+'; charset=utf-8'}).end(readFileSync('web'+path));
    return;
  }
  if (method === 'GET' && /^\/(?:login|app\/(?:solicitar|creditos)|analista\/solicitudes(?:\/[a-f0-9-]+)?)?$/.test(path)) {
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(readFileSync('web/index.html'));
    return;
  }
  const demo = method === 'GET' && /^\/demo\/([A-Z0-9-]+)\.txt$/.exec(path);
  if (demo && Object.hasOwn(fixtures,demo[1])) {
    res.writeHead(200,{'Content-Type':'text/plain','Content-Disposition':'attachment; filename="'+demo[1]+'.txt"'})
      .end('NEOLEND DEMO BO\n'+demo[1]+'\n');
    return;
  }
  if (!path.startsWith('/api/')) fail(404,'Ruta no disponible.');
  if (method === 'POST' && req.headers.origin &&
      !['http://127.0.0.1:'+browserPort,'http://localhost:'+browserPort].includes(req.headers.origin)) fail(403,'Origen no autorizado.');
  if (method === 'POST' && ['/api/login','/api/register'].includes(path)) return login(req,res,path.endsWith('/register'));
  const user = authenticate(req);
  if (method === 'GET' && path === '/api/session') return {email:user.email,role:user.role};
  if (method === 'POST' && path === '/api/logout') {
    db.prepare('DELETE FROM sessions WHERE id=?').run(user.session);
    cookie(res,'',0);
    return {ok:true};
  }
  if (path === '/api/applications' && method === 'POST') return apply(req,user);
  if (path === '/api/applications' && method === 'GET') {
    const rows = user.role === 'analista' ? db.prepare(select+' ORDER BY p.created DESC').all() :
      db.prepare(select+' WHERE a.account=? ORDER BY p.created DESC').all(user.id);
    return rows.map(row => view(row,user.role));
  }
  const match = /^\/api\/applications\/([a-f0-9-]{36})(\/decision)?$/.exec(path);
  if (match && method === 'POST' && match[2]) return decide(req,user,match[1]);
  if (match && method === 'GET' && !match[2]) {
    const row = find(match[1]);
    if (!row || user.role !== 'analista' && row.account !== user.id) fail(404,'Solicitud no encontrada.');
    return view(row,user.role);
  }
  fail(404,'Ruta no disponible.');
}
listen(route,browserPort);
