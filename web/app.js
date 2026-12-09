import { createViews } from './views.js';

const root = document.querySelector('#root');
const brand = '<div class="brand"><img src="/neolend-logo.png" width="156" height="52" alt="NeoLend Financial Corp."></div>';
const labels = { EN_EVALUACION:'En evaluación', APROBADO:'Aprobado', RECHAZADO:'Rechazado', REVISION_MANUAL:'Revisión manual',
  PENDIENTE_DATOS:'Pendiente de datos', BLOQUEADO_FRAUDE:'Bloqueado', DESEMBOLSADO:'Desembolsado', ACTIVO:'Activo',
  MOROSO:'Moroso', PAGADO:'Pagado' };
const sourceStatuses = { DISPONIBLE:'Disponible', SIN_DATOS:'Sin datos', ERROR_PROVEEDOR:'Fuente no disponible', VENCIDA:'Dato vencido',
  CIRCUITO_ABIERTO:'Circuito abierto', LIMITE_PROVEEDOR:'Proveedor ocupado' };
const money = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',currencyDisplay:'code'});
const date = new Intl.DateTimeFormat('es-BO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/La_Paz'});
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pill = state => '<span class="pill '+esc(state)+'">'+esc(labels[state] || state)+'</span>';
const tag = id => esc(id.slice(0,8).toUpperCase());
let user;
let screen = 0;
const navigation = {
  solicitante: { profile:'Solicitante', top:'Crédito digital', area:'app', links:[['/app/solicitar','Solicitar'],['/app/creditos','Créditos'],['/app/aprender','Aprender']] },
  analista: { profile:'Analista de riesgo', top:'Análisis de crédito', area:'analista', links:[['/analista/solicitudes','Solicitudes']] },
  gestor: { profile:'Gestor de cobranza', top:'Cobranza', area:'cobranza', links:[['/cobranza/cartera','Cartera']] },
  inversionista: { profile:'Inversionista', top:'Cartera del fondo', area:'inversionistas', links:[['/inversionistas/cartera','Cartera del fondo']] },
  regulador: { profile:'Regulador', top:'Cumplimiento', area:'regulador', links:[['/regulador/auditoria','Auditoría']] }
};
const sidebarIdentity = {
  solicitante: ['SC','Créditos','＋'],
  analista: ['AR','Análisis de riesgo','☷'],
  gestor: ['GC','Cobranza','▣'],
  inversionista: ['IF','Inversión','⌁'],
  regulador: ['RE','Cumplimiento','✓']
};
async function api(path,data,key) {
  const headers = data ? {'Content-Type':'application/json'} : {};
  if (key) headers['Idempotency-Key'] = key;
  const response = await fetch('/api'+path,data ? {method:'POST',headers,body:JSON.stringify(data)} : {});
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error),{status:response.status});
  return result;
}
function message(form,text) { form.querySelector('[role=status]').textContent = text; }
function home() { return navigation[user.role].links[0][0]; }
function go(path,replace=false) {
  if (location.pathname+location.search !== path) history[replace ? 'replaceState' : 'pushState'](null,'',path);
  render();
}
function links(path, icon = '') {
  return navigation[user.role].links.map(([href,label]) => '<a href="'+href+'" data-route'+
    (path.startsWith(href) || href==='/app/creditos'&&path.startsWith('/app/desembolso/') ||
    href==='/cobranza/cartera'&&path.startsWith('/cobranza/prestamos/') ? ' aria-current="page"' : '')+'>'+
    (icon ? '<span class="sidebar-icon" aria-hidden="true">'+icon+'</span>' : '')+label+'</a>').join('');
}
function shell(path,content) {
  const nav = links(path);
  const role = navigation[user.role];
  const [initials, section, icon] = sidebarIdentity[user.role];
  const avatar = '<span class="profile-avatar" aria-hidden="true">'+initials+'</span>';
  root.innerHTML = '<div class="layout"><aside class="sidebar">'+brand+'<nav aria-label="Menú principal"><span class="sidebar-section">'+section+'</span>'+links(path,icon)+
    '</nav><div class="profile"><div class="profile-summary">'+avatar+'<div><strong>'+role.profile+'</strong><small>'+
    esc(user.email)+'</small></div></div><button class="neutral" id="logout"><span aria-hidden="true">↪</span> Cerrar sesión</button></div></aside>'+
    '<div class="workspace"><header class="top">'+brand+'<span>'+role.top+
    '</span>'+(user.role==='inversionista'?'<div class="fund-top-note"><small>Entorno de prueba</small><b aria-hidden="true">IF</b></div>':'')+
    '<div class="mobile-profile">'+avatar+'<button class="neutral mobile-logout" id="mobile-logout">Salir</button></div></header><main tabindex="-1">'+content+
    '</main><nav class="bottom" aria-label="Menú móvil">'+nav+'</nav></div></div>';
  for (const button of [document.querySelector('#logout'),document.querySelector('#mobile-logout')]) {
    button.onclick = async () => { try { await api('/logout',{}); user = null; go('/login'); } catch (error) { button.textContent = error.message; } };
  }
}
function login(register=false) {
  root.innerHTML = '<main class="access"><section class="login-banner">'+brand+
    '<div class="login-story"><p class="login-headline">Crédito que abre<br> oportunidades.</p>'+
    '<p>Una experiencia financiera clara, accesible y transparente.</p>'+
    '<small>NeoLend Financial Corp. · Entorno académico de prueba</small></div></section>'+
    '<section class="login-panel"><div class="login-card"><div class="login-brand">'+brand+'</div>'+
    '<p class="login-kicker">Acceso a NeoLend</p><h1>'+
    (register ? 'Crear cuenta' : 'Iniciar sesión')+'</h1><p class="login-intro">'+
    (register ? 'Crea tu cuenta de solicitante.' : 'Ingresa con tu cuenta para continuar.')+'</p><form id="access-form">'+
    '<label for="email">Correo electrónico</label><input required id="email" name="email" type="email" autocomplete="email" maxlength="254" placeholder="nombre@ejemplo.com">'+
    '<label for="password">Contraseña</label><input required id="password" name="password" type="password" maxlength="128" placeholder="Introduce tu contraseña" autocomplete="'+
    (register ? 'new-password" minlength="10' : 'current-password')+'"><p role="status" class="message"></p><button type="submit">'+
    '<span aria-hidden="true">→</span>'+(register ? 'Crear cuenta' : 'Iniciar sesión')+'</button></form><div class="login-switch">'+
    (register ? '' : '¿No tienes una cuenta? ')+'<button type="button" class="link switch">'+
    (register ? 'Volver a iniciar sesión' : 'Crear cuenta')+'</button></div></div></section></main>';
  document.querySelector('.switch').onclick = () => login(!register);
  const form = document.querySelector('#access-form');
  form.onsubmit = async event => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    message(form,'');
    try {
      user = await api(register ? '/register' : '/login',Object.fromEntries(new FormData(form)));
      go(home(),true);
    } catch (error) { message(form,error.message); }
    finally { button.disabled = false; }
  };
}
function request(path) {
  shell(path,'<h1>Solicita tu crédito</h1><div class="request-grid"><section class="card"><form id="request-form">'+
    '<label for="amount">Monto solicitado (USD)</label><input id="amount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required>'+
    '<label id="document-label" for="document">Documento de identidad</label><div class="upload"><div class="upload-control">'+
    '<input type="file" id="document" accept=".txt,text/plain" aria-labelledby="document-label" aria-required="true" aria-describedby="document-help file-name">'+
    '<label class="upload-button" for="document">Seleccionar archivo</label><span id="file-name" aria-live="polite">Ningún archivo seleccionado</span></div>'+
    '<small id="document-help">Usa un archivo ficticio de NeoLend.</small></div><p class="message" role="status"></p>'+
    '<button type="submit">Solicitar crédito</button></form></section><section class="card demo"><h2>Documentos demo</h2>'+
    '<ul><li><a href="/demo/ALBA-450.txt">Alba Vargas</a></li><li><a href="/demo/DIEGO-750.txt">Diego Rojas</a></li>'+
    '<li><a href="/demo/LUCIA-BAJO.txt">Lucía Flores</a></li><li><a href="/demo/MATEO-SIN-BURO.txt">Mateo Salas</a></li>'+
    '<li><a href="/demo/INES-FRAUDE.txt">Inés Vega</a></li>'+
    (user.email==='aprendiz@neolend.demo'?'<li><a href="/demo/NORA-EDU.txt">Nora Méndez</a></li>':'')+'</ul></section></div>');
  const form = document.querySelector('#request-form');
  const documentInput = form.querySelector('#document');
  const fileName = form.querySelector('#file-name');
  const fileLabel = form.querySelector('.upload-button');
  let key = crypto.randomUUID();
  form.oninput = () => { key = crypto.randomUUID(); };
  documentInput.onchange = () => {
    const file = documentInput.files[0];
    fileName.textContent = file?.name || 'Ningún archivo seleccionado';
    fileLabel.textContent = file ? 'Cambiar archivo' : 'Seleccionar archivo';
    message(form,'');
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const button = event.submitter;
    const file = documentInput.files[0];
    if (!file || file.size > 4096) { message(form,'Selecciona un documento demo de hasta 4 KB.'); return; }
    const current = screen;
    const amount = form.amount.value;
    button.disabled = true;
    form.amount.disabled = true;
    documentInput.disabled = true;
    message(form,'Consultando la evidencia de la solicitud…');
    try {
      const result = await api('/applications',{amount,document:await file.text()},key);
      if (current !== screen) return;
      history.pushState(null,'','/app/creditos?id='+encodeURIComponent(result.id));
      render();
    } catch (error) { message(form,error.message); }
    finally {
      button.disabled = false;
      form.amount.disabled = false;
      documentInput.disabled = false;
    }
  };
}
function record(item) {
  return '<dl class="facts"><div><dt>Monto solicitado</dt><dd>'+money.format(item.cents/100)+'</dd></div>'+
    '<div><dt>Puntaje</dt><dd>'+esc(item.evaluation?.score ?? item.score ?? '—')+'</dd></div>'+
    (item.evaluation ? '<div><dt>Riesgo</dt><dd>'+esc(item.evaluation.risk ?? '—')+'</dd></div>' : '')+'</dl>';
}
function credits(path,items) {
  const id = new URLSearchParams(location.search).get('id') || items[0]?.id;
  const item = items.find(row => row.id === id);
  const list = items.map(row => '<a class="credit-row" href="/app/creditos?id='+esc(row.id)+'" data-route'+
    (row.id === id ? ' aria-current="true"' : '')+'>'+
    '<span><strong>'+money.format(row.cents/100)+'</strong><small>'+date.format(new Date(row.created))+'</small></span>'+pill(row.state)+'</a>').join('');
  const retry = item && ['PENDIENTE_DATOS','EN_EVALUACION'].includes(item.state);
  const resultCard = item ? '<section class="card" id="application-result" tabindex="-1"><div class="heading"><h2>Solicitud '+tag(item.id)+'</h2>'+pill(item.state)+'</div>'+record(item)+
      '<p>'+esc(item.reason || 'Evaluación en curso.')+'</p>'+
      (item.state === 'APROBADO' ? '<p class="muted">Condiciones académicas previstas · '+(item.term??6)+' cuotas mensuales · '+
        ((item.rate??1800)/100).toFixed(2)+' % tasa nominal anual.</p><a class="button" href="/app/desembolso/'+esc(item.id)+'" data-route>Elegir desembolso</a>' : '')+
      (item.loanId ? '<div id="loan-summary"></div>' : '')+
      (retry ? '<form id="retry"><p class="message" role="status"></p><button>Reintentar evaluación</button></form>' : '')+'</section>' :
      '<section class="card" id="application-result"><p>Selecciona una solicitud de la lista para ver su resultado.</p></section>';
  shell(path,'<h1>Mis créditos</h1>'+(items.length ? '<div class="request-grid credits-grid">'+resultCard+
    '<section class="card credit-list"><h2>Solicitudes</h2>'+list+'</section></div>' :
    '<section class="card"><p>Aún no tienes solicitudes.</p><a class="button" href="/app/solicitar" data-route>Solicitar crédito</a></section>'));
  views.showLoan(item);
  if (item && location.search && matchMedia('(max-width: 720px)').matches) {
    const result = document.querySelector('#application-result');
    result.focus({ preventScroll: true });
  }
  if (retry) document.querySelector('#retry').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = event.submitter;
    const current = screen;
    button.disabled = true;
    message(form,'Volviendo a consultar las fuentes…');
    try {
      const result = await api('/applications/'+item.id+'/retry',{});
      if (current !== screen) return;
      if (result.state === 'PENDIENTE_DATOS') message(form,'Una fuente crítica sigue sin estar disponible.');
      else render();
    } catch (error) { message(form,error.message); }
    finally { button.disabled = false; }
  };
}
function analyst(path,items) {
  const usd = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
  const day = new Intl.DateTimeFormat('es-BO',{day:'2-digit',month:'short',year:'numeric',timeZone:'America/La_Paz'});
  const time = new Intl.DateTimeFormat('es-BO',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'America/La_Paz'});
  const stamp = value => {
    const d = new Date(value);
    return day.format(d).replaceAll('.','').replace(/\bde\b\s*/gi,'').replace(/\s+/g,' ').trim()+' · '+time.format(d);
  };
  const stateLabels = { ...labels, REVISION_MANUAL:'En revisión manual', BLOQUEADO_FRAUDE:'Bloqueado por fraude' };
  const badge = state => '<span class="p04-badge p04-state-'+esc(state)+'">'+esc(stateLabels[state] || state)+'</span>';
  const states = [...new Set(['REVISION_MANUAL','APROBADO','BLOQUEADO_FRAUDE','RECHAZADO','PENDIENTE_DATOS','EN_EVALUACION',...items.map(r=>r.state)])];
  const options = ['<option value="">Todos los estados</option>',...states.map(s=>'<option value="'+esc(s)+'">'+esc(stateLabels[s] || s)+'</option>')].join('');
  const funnel = '<svg class="p04-funnel" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h12l-4.5 5.2v4.1l-3 1.4V8.2L2 3z"/></svg>';
  const chevron = '<svg class="p04-chevron" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>';
  shell(path,'<div class="p04"><div class="p04-heading"><h1>Solicitudes</h1><p>Consulta y evaluación de las solicitudes de crédito.</p></div>'+
    '<section class="card p04-card"><div class="p04-bar"><h2>Bandeja de solicitudes</h2>'+
    '<label class="p04-filter" for="p04-state-filter">'+funnel+'<select id="p04-state-filter" aria-label="Filtrar por estado">'+options+'</select>'+chevron+'</label>'+
    '</div><div id="p04-body"></div><div class="p04-footer" id="p04-footer"></div></section></div>');
  const body = document.querySelector('#p04-body');
  const footer = document.querySelector('#p04-footer');
  const select = document.querySelector('#p04-state-filter');
  const paint = () => {
    const active = select.value;
    const list = active ? items.filter(row => row.state === active) : items;
    const rows = list.map(row => '<tr><td class="p04-id">'+tag(row.id)+'</td><td class="p04-name">'+esc(row.identity)+
      '</td><td class="p04-num">'+usd.format(row.cents/100)+'</td><td class="p04-date">'+esc(stamp(row.created))+
      '</td><td class="p04-num">'+esc(row.evaluation?.score ?? 'N/D')+'</td><td>'+badge(row.state)+
      '</td><td><a class="p04-action" href="/analista/solicitudes/'+esc(row.id)+'" data-route>Ver evaluación →</a></td></tr>').join('');
    body.innerHTML = rows ?
      '<div class="table-scroll" tabindex="0" aria-label="Solicitudes de crédito"><table class="p04-table"><thead><tr>'+
      '<th scope="col">ID</th><th scope="col">Solicitante</th><th scope="col">Monto (USD)</th><th scope="col">Fecha de solicitud</th>'+
      '<th scope="col">Score</th><th scope="col">Estado</th><th scope="col">Acción</th></tr></thead><tbody>'+rows+'</tbody></table></div>' :
      '<p class="p04-empty">'+(items.length ? 'No hay solicitudes con el estado seleccionado.' : 'Aún no hay solicitudes de crédito.')+'</p>';
    footer.textContent = (list.length === 1 ? '1 solicitud' : list.length+' solicitudes')+' · Entorno de prueba';
  };
  select.onchange = paint;
  paint();
}
function detail(path,item) {
  const evaluation = item.evaluation;
  const signed = value => Number.isFinite(value) ? new Intl.NumberFormat('es-BO',{signDisplay:'exceptZero',maximumFractionDigits:3}).format(value) : '—';
  const metrics = (evaluation?.sources || []).slice().sort((a,b)=>(b.contribution ?? -Infinity)-(a.contribution ?? -Infinity)).map(source => {
    const c = source.contribution;
    const width = Math.min(50, Math.abs(c ?? 0)*30);
    return '<div class="shap-row"><span>'+esc(source.name)+'</span><div class="p05-axis" aria-hidden="true"><i class="'+
      (c < 0 ? 'negative' : '')+'" style="width:'+width+'%;left:'+(c < 0 ? 50-width : 50)+'%"></i></div><strong class="'+
      (c < 0 ? 'p05-negative' : 'p05-score')+'">'+signed(c)+'</strong></div>';
  }).join('');
  const rows = (evaluation?.sources || []).map(source => {
    const available = source.status === 'DISPONIBLE';
    const label = available && /sandbox|demo|prueba|académico/i.test(source.provider || '') ? 'Prueba' :
      (sourceStatuses[source.status] || 'Sin datos');
    const observed = source.observedAt ? date.format(new Date(source.observedAt)) : '—';
    return '<tr><td>'+esc(source.name)+'</td><td>'+ (Number.isFinite(source.feature) ? source.feature.toFixed(2) : '—')+
      '</td><td><span class="p05-badge '+(available?'p05-good':'p05-pending')+'">'+esc(label)+'</span></td>'+
      '<td title="'+esc([source.provider,source.protocol,source.validUntil && 'Vigente hasta '+date.format(new Date(source.validUntil))].filter(Boolean).join(' · '))+'">'+esc(observed)+'</td></tr>';
  }).join('');
  const manual = item.state === 'REVISION_MANUAL' && evaluation?.score != null && !evaluation.fraud?.matched;
  const stat = (label,value,note,modifier='') => '<section class="card p05-stat"><span>'+label+'</span><strong class="'+modifier+
    '">'+value+'</strong><small>'+note+'</small></section>';
  const risk = evaluation?.risk ? 'Riesgo '+esc(evaluation.risk.toLowerCase()) : 'Riesgo sin determinar';
  const model = evaluation?.version ? ' · Modelo '+esc(evaluation.version) : '';
  const fraud = evaluation?.fraud;
  shell(path,'<div class="p05"><div class="heading p05-heading"><div><h1>Evaluación crediticia</h1><p><a href="/analista/solicitudes" data-route>Solicitud '+tag(item.id)+'</a> · '+date.format(new Date(item.created))+'</p></div>'+pill(item.state)+'</div>'+
    '<div class="p05-stats">'+stat('Score crediticio',evaluation?.score == null ? '—' : esc(evaluation.score)+' / 850',risk+model,'p05-score')+
    stat('Monto solicitado',new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(item.cents/100),'USD · '+esc(labels[item.state] || item.state))+
    stat('Identidad recuperada',esc(item.identity),'Identidad de prueba','p05-identity')+'</div>'+
    '<div class="evaluation-grid p05-grid"><div><section class="card"><div class="heading"><h2>Explicabilidad del modelo</h2><small>SHAP · log-odds</small></div>'+
    (metrics?'<p class="p05-desc">Contribución de cada fuente a la elegibilidad</p>'+metrics+
      '<div class="p05-model"><span>Valor base: '+signed(evaluation.base)+'</span><strong>Salida del modelo: '+signed(evaluation.logOdds)+'</strong></div>'+
      (evaluation.benefit?.points?'<p class="p05-desc">Bonificación educativa: +'+evaluation.benefit.points+' puntos.</p>':''):
      '<p>'+(fraud?.matched?'Evaluación detenida por coincidencia de fraude.':'Scoring no disponible.')+'</p>')+
    '</section><section class="card p05-sources"><h2>Fuentes de información</h2>'+
    (rows?'<div class="table-scroll" tabindex="0" aria-label="Fuentes de información"><table><thead><tr><th scope="col">Fuente</th><th scope="col">Valor normalizado</th><th scope="col">Estado</th><th scope="col">Consulta</th></tr></thead><tbody>'+rows+'</tbody></table></div>':'<p>Sin evidencia de fuentes.</p>')+
    '</section></div><div><section class="card"><h2>Evidencia de identidad</h2><div class="p05-document"><span aria-hidden="true">▤</span><div><strong>Documento de identidad</strong><small>Archivo de prueba</small></div></div>'+
    '<dl class="p05-document-data"><div><dt>Identidad</dt><dd>'+esc(item.identity)+'</dd></div><div><dt>País emisor</dt><dd>Bolivia (demo)</dd></div></dl>'+
    '<h3>Detección de fraude</h3><span class="p05-badge '+(fraud?(fraud.matched?'p05-danger':'p05-good'):'p05-pending')+'">'+
    (fraud?(fraud.matched?'Coincidencia detectada':'Sin coincidencia'):'Sin resultado registrado')+'</span>'+
    '<p class="p05-desc p05-fraud-note">'+(fraud?'Comparación local con patrones sintéticos.':'Este expediente no tiene evidencia de fraude registrada.')+'</p>'+
    '</section><section class="card"><h2>'+(manual?'Decisión manual':'Decisión registrada')+'</h2><p class="p05-desc">'+esc(item.reason || 'Evaluación en curso.')+'</p>'+
    (manual?'<form id="decision"><label for="reason">Motivo de la decisión</label><textarea id="reason" required minlength="3" maxlength="500" rows="2" placeholder="Escribe la justificación..."></textarea>'+
      '<p class="message" role="status"></p><div class="actions"><button class="secondary" value="RECHAZADO">Rechazar</button>'+
      '<button value="APROBADO">Aprobar</button></div></form>':'')+'</section></div></div></div>');
  const form = document.querySelector('#decision');
  if (form) form.onsubmit = async event => {
    event.preventDefault();
    const decision = event.submitter.value;
    if (!confirm(decision === 'APROBADO' ? '¿Confirmas la aprobación?' : '¿Confirmas el rechazo?')) return;
    const buttons = [...form.querySelectorAll('button')];
    buttons.forEach(button => button.disabled = true);
    try { await api('/applications/'+item.id+'/decision',{decision,reason:form.querySelector('#reason').value}); render(); }
    catch (error) { message(form,error.message); }
    finally { buttons.forEach(button => button.disabled = false); }
  };
}
const views = createViews({ api, shell, esc, money, date, pill, tag });

async function render() {
  const current = ++screen;
  const path = location.pathname;
  if (!user) { if (path !== '/login') history.replaceState(null,'','/login'); login(); return; }
  if (!path.startsWith('/'+navigation[user.role].area+'/')) {
    go(home(),true);
    return;
  }
  if (user.role === 'gestor' && /^\/cobranza\/prestamos\/?$/.test(path)) { go('/cobranza/cartera',true); return; }
  if (path === '/app/solicitar') { request(path); return; }
  shell(path,'<p role="status">Cargando solicitudes…</p>');
  try {
    if (path!=='/app/creditos'&&!path.startsWith('/analista/solicitudes')) {
      await views.load(path,()=>screen===current);
      return;
    }
    const id = path.split('/')[3];
    const result = await api('/applications'+(id ? '/'+id : ''));
    if (screen !== current) return;
    if (path === '/app/creditos') credits(path,result);
    else if (id) detail(path,result);
    else analyst(path,result);
  } catch (error) {
    if (screen !== current) return;
    if (error.status === 401) { user=null; go('/login',true); return; }
    shell(path,'<section class="card"><p role="alert">'+esc(error.message)+'</p><a href="'+home()+'" data-route>Volver</a></section>');
  }
}
document.addEventListener('click',event => {
  const link = event.target.closest('a[data-route]');
  if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  const target = link.pathname+link.search;
  if (target !== location.pathname+location.search) history.pushState(null,'',target);
  render();
});
window.addEventListener('popstate',render);
try { user = await api('/session'); } catch {}
render();
