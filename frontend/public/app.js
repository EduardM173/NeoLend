import { passwordMaxLength, passwordRules } from './password-policy.js';
import { createViews } from './views.js';

const root = document.querySelector('#root');
const confirmationDialog = document.createElement('dialog');
confirmationDialog.className = 'confirmation-dialog';
confirmationDialog.setAttribute('aria-labelledby', 'confirmation-title');
confirmationDialog.setAttribute('aria-describedby', 'confirmation-message');
confirmationDialog.innerHTML = '<form method="dialog"><h2 id="confirmation-title">Confirmar acción</h2>'+
  '<p id="confirmation-message"></p><div class="confirmation-actions">'+
  '<button type="submit" value="cancel" class="secondary" autofocus>Cancelar</button>'+
  '<button type="submit" value="confirm" id="confirmation-accept">Confirmar</button></div></form>';
document.body.append(confirmationDialog);

function confirmAction(text, action = 'Confirmar') {
  if (confirmationDialog.open) return Promise.resolve(false);
  confirmationDialog.querySelector('#confirmation-message').textContent = text;
  confirmationDialog.querySelector('#confirmation-accept').textContent = action;
  confirmationDialog.returnValue = '';
  return new Promise(resolve => {
    confirmationDialog.addEventListener('close', () => resolve(confirmationDialog.returnValue === 'confirm'), { once:true });
    confirmationDialog.showModal();
  });
}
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
const svg = (body,size=22) => '<svg class="icon" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+body+'</svg>';
const paths = {
  wallet:'<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  file:'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  cap:'<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
  login:'<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="m10 17 5-5-5-5"/><path d="M15 12H3"/>',
  arrow:'<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  lock:'<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  check:'<path d="M20 6 9 17l-5-5"/>',
  clipboard:'<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  briefcase:'<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
  trend:'<path d="M22 7 13.5 15.5 8.5 10.5 2 17"/><path d="M16 7h6v6"/>',
  shield:'<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>'
};
const navIcons = { '/app/solicitar':'wallet', '/app/creditos':'file', '/app/aprender':'cap', '/analista/solicitudes':'clipboard',
  '/cobranza/cartera':'briefcase', '/inversionistas/cartera':'trend', '/regulador/auditoria':'shield' };
const icon = (name,size) => svg(paths[name],size);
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
function links(path,icons=false) {
  return navigation[user.role].links.map(([href,label]) => '<a href="'+href+'" data-route'+
    (path.startsWith(href) || href==='/app/creditos'&&path.startsWith('/app/desembolso/') ||
    href==='/cobranza/cartera'&&path.startsWith('/cobranza/prestamos/') ? ' aria-current="page"' : '')+'>'+(icons ? icon(navIcons[href] || 'file')+'<span>'+label+'</span>' : label)+'</a>').join('');
}
function shell(path,content) {
  const mobileNav = links(path,true);
  const role = navigation[user.role];
  const [initials, section] = sidebarIdentity[user.role];
  const avatar = '<span class="profile-avatar" aria-hidden="true">'+initials+'</span>';
  root.innerHTML = '<div class="layout"><aside class="sidebar">'+brand+'<nav aria-label="Menú principal"><span class="sidebar-section">'+section+'</span>'+links(path,true)+
    '</nav><div class="profile"><div class="profile-summary">'+avatar+'<div><strong>'+role.profile+'</strong><small>'+
    esc(user.email.endsWith('@qa.demo') ? 'Cuenta de prueba' : user.email)+'</small></div></div><button class="neutral" id="logout"><span aria-hidden="true">↪</span> Cerrar sesión</button></div></aside>'+
    '<div class="workspace"><header class="top">'+brand+'<span>'+role.top+
    '</span>'+(user.role==='inversionista'?'<div class="fund-top-note"><small>Entorno de prueba</small><b aria-hidden="true">IF</b></div>':'')+
    '<div class="mobile-profile">'+avatar+'<button class="neutral mobile-logout" id="mobile-logout" aria-label="Cerrar sesión" title="Cerrar sesión">'+icon('login',24)+'</button></div></header><main tabindex="-1">'+content+
    '</main><nav class="bottom" aria-label="Menú móvil">'+mobileNav+'</nav></div></div>';
  for (const button of [document.querySelector('#logout'),document.querySelector('#mobile-logout')]) {
    button.onclick = async () => { try { await api('/logout',{}); user = null; go('/login'); } catch (error) { button.title = error.message; button.setAttribute('aria-label',error.message); } };
  }
}
function passwordVisibility(id, label) {
  return '<button type="button" class="password-visibility" data-password-toggle aria-controls="'+id+
    '" aria-label="Mostrar '+label+'" data-label="'+label+'">Mostrar</button>';
}
function login(register=false) {
  const passwordGuide = register ? '<div class="password-guide" id="password-guide">'+
    '<div class="password-guide-heading"><strong>Requisitos de contraseña</strong><span id="password-count">0 de '+passwordRules.length+'</span></div>'+
    '<progress id="password-progress" value="0" max="'+passwordRules.length+'" aria-label="Requisitos de contraseña cumplidos"></progress>'+
    '<ul>'+passwordRules.map(rule=>'<li><span class="password-check" aria-hidden="true">○</span> '+esc(rule.label)+
      '<span class="sr-only password-rule-status"> · Pendiente</span></li>').join('')+'</ul></div>'+
    '<label for="password-confirmation">Confirmar contraseña</label>'+
    '<div class="password-input"><input required id="password-confirmation" name="passwordConfirmation" type="password" autocomplete="new-password" maxlength="'+
    passwordMaxLength+'" placeholder="Repite tu contraseña" aria-describedby="password-match">'+passwordVisibility('password-confirmation','confirmación de contraseña')+'</div>'+
    '<p id="password-match" class="password-match" aria-live="polite"></p>' : '';
  root.innerHTML = '<main class="access"><section class="login-banner">'+brand+
    '<div class="login-story"><p class="login-headline">Crédito que abre<br> oportunidades.</p>'+
    '<p>Una experiencia financiera clara, accesible y transparente.</p>'+
    '<small>NeoLend Financial Corp. · Entorno académico de prueba</small></div></section>'+
    '<section class="login-panel"><div class="login-card"><div class="login-brand">'+brand+'</div>'+
    '<p class="login-kicker">Acceso a NeoLend</p><h1>'+
    (register ? 'Crear cuenta' : 'Iniciar sesión')+'</h1><p class="login-intro">'+
    (register ? 'Crea tu cuenta de solicitante.' : 'Ingresa con tu cuenta para continuar.')+'</p><form id="access-form">'+
    '<label for="email">Correo electrónico</label><input required id="email" name="email" type="email" autocomplete="email" maxlength="254" placeholder="nombre@ejemplo.com">'+
    '<label for="password">Contraseña</label><div class="password-input"><input required id="password" name="password" type="password" maxlength="128" placeholder="Introduce tu contraseña" autocomplete="'+
    (register ? 'new-password" aria-describedby="password-guide' : 'current-password')+'">'+passwordVisibility('password','contraseña')+'</div>'+passwordGuide+'<p role="status" class="message"></p><button type="submit">'+
    '<span aria-hidden="true">→</span>'+(register ? 'Crear cuenta' : 'Iniciar sesión')+'</button></form><div class="login-switch">'+
    (register ? '' : '¿No tienes una cuenta? ')+'<button type="button" class="link switch">'+
    (register ? 'Volver a iniciar sesión' : 'Crear cuenta')+'</button></div></div></section></main>';
  document.querySelector('.switch').onclick = () => login(!register);
  const form = document.querySelector('#access-form');
  for (const toggle of form.querySelectorAll('[data-password-toggle]')) {
    const input = form.querySelector('#'+toggle.getAttribute('aria-controls'));
    toggle.addEventListener('click', () => {
      const show = input.type === 'password';
      const action = show ? 'Ocultar' : 'Mostrar';
      input.type = show ? 'text' : 'password';
      toggle.textContent = action;
      toggle.setAttribute('aria-label', action+' '+toggle.dataset.label);
    });
  }
  if (register) {
    const password = form.elements.password;
    const confirmation = form.elements.passwordConfirmation;
    const progress = form.querySelector('#password-progress');
    const count = form.querySelector('#password-count');
    const match = form.querySelector('#password-match');
    const indicators = form.querySelectorAll('.password-guide li');
    function showRequirements() {
      const checks = passwordRules.map(rule=>rule.test(password.value));
      const completed = checks.filter(Boolean).length;
      progress.value = completed;
      count.textContent = completed+' de '+checks.length;
      indicators.forEach((item,index)=>{
        item.classList.toggle('met', checks[index]);
        item.querySelector('.password-check').textContent = checks[index] ? '✓' : '○';
        item.querySelector('.password-rule-status').textContent = checks[index] ? ' · Cumplido' : ' · Pendiente';
      });
      const same = confirmation.value === password.value;
      const feedback = confirmation.value ? (same ? 'Las contraseñas coinciden.' : 'Las contraseñas no coinciden.') : '';
      if (match.textContent !== feedback) match.textContent = feedback;
      match.classList.toggle('met', same && !!confirmation.value);
      confirmation.setCustomValidity(confirmation.value && !same ? 'Las contraseñas deben coincidir.' : '');
      password.setCustomValidity(password.value && completed !== checks.length ? 'Completa los requisitos de contraseña.' : '');
    }
    form.addEventListener('input', showRequirements);
  }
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
function hero(title,subtitle) {
  return '<header class="page-hero"><h1>'+title+'</h1><p>'+subtitle+'</p></header>';
}
function request(path) {
  shell(path,hero('Solicita tu crédito','Solo necesitas tu documento de identidad.')+'<div class="request-grid"><form id="request-form" class="request-form">'+
    '<section class="card"><label for="amount">Monto solicitado (USD)</label><div class="amount-field"><span aria-hidden="true">$</span>'+
    '<input id="amount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="0.00" aria-describedby="amount-help" required></div>'+
    '<small id="amount-help">Hasta USD 500: evaluación automática si eres elegible.</small></section>'+
    '<section class="card"><h2 id="document-label">Documento de identidad</h2><p class="muted card-sub">Sube un documento de identidad de prueba.</p>'+
    '<label class="dropzone" for="document">'+
    '<input type="file" id="document" accept=".txt,.pdf,.png,text/plain,application/pdf,image/png" aria-labelledby="document-label" aria-required="true" aria-describedby="document-help file-name">'+
    icon('upload',32)+'<span class="upload-button">Subir documento</span><span id="file-name" aria-live="polite">Seleccionar archivo</span></label>'+
    '<small id="document-help">Formatos de esta demo: TXT, PDF y PNG (hasta 4 KB).</small></section>'+
    '<p class="message" role="status"></p>'+
    '<button type="submit" class="primary-wide">'+icon('arrow',20)+'<span>Solicitar crédito</span></button>'+
    '<p class="secure-note">'+icon('lock',16)+'<span>Tus datos se procesan de forma protegida</span></p></form>'+
    '<section class="card demo"><h2>Documentos demo</h2>'+
    '<ul>'+[['ALBA-450','Alba Vargas'],['DIEGO-750','Diego Rojas'],['LUCIA-BAJO','Lucía Flores'],
      ['MATEO-SIN-BURO','Mateo Salas'],['INES-FRAUDE','Inés Vega'],
      ...(user.email==='aprendiz@neolend.demo' ? [['NORA-EDU','Nora Méndez']] : [])]
      .map(([id,name])=>'<li>'+name+' · '+['txt','pdf','png'].map(format=>
        '<a href="/demo/'+id+'.'+format+'" aria-label="'+name+' en '+format.toUpperCase()+'">'+format.toUpperCase()+'</a>').join(' · ')+'</li>')
      .join('')+'</ul></section></div>');
  const form = document.querySelector('#request-form');
  const documentInput = form.querySelector('#document');
  const fileName = form.querySelector('#file-name');
  const fileLabel = form.querySelector('.upload-button');
  let key = crypto.randomUUID();
  form.oninput = () => { key = crypto.randomUUID(); };
  documentInput.onchange = () => {
    const file = documentInput.files[0];
    fileName.textContent = file?.name || 'Seleccionar archivo';
    fileLabel.textContent = file ? 'Cambiar documento' : 'Subir documento';
    message(form,'');
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const button = event.submitter;
    const file = documentInput.files[0];
    const format = file?.name.split('.').pop().toLowerCase();
    if (!file?.size || file.size > 4096 || !['txt','pdf','png'].includes(format)) {
      message(form,'Selecciona un documento demo TXT, PDF o PNG de hasta 4 KB.');
      return;
    }
    const current = screen;
    const amount = form.amount.value;
    button.disabled = true;
    form.amount.disabled = true;
    documentInput.disabled = true;
    message(form,'Consultando la evidencia de la solicitud…');
    try {
      const document = format === 'txt' ? await file.text() : btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer())));
      const result = await api('/applications',{amount,document,format},key);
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
const appNumber = item => 'NL-'+tag(item.id);
const shortDate = value => new Intl.DateTimeFormat('es-BO',{day:'2-digit',month:'short',year:'numeric',timeZone:'America/La_Paz'}).format(new Date(value)).replace(/\./g,'').replace(/ de /g,' ');
const dotPill = state => pill(state).replace('class="pill ','class="pill dot ');
function firstInstallment(item) {
  const term = item.term ?? 6;
  const rate = item.rate ?? 1800;
  const principal = Math.floor(item.cents/term)+(item.cents%term ? 1 : 0);
  const interest = Math.floor((item.cents*rate+60000)/120000);
  return principal+interest;
}
function credits(path,items) {
  const id = new URLSearchParams(location.search).get('id') || items[0]?.id;
  const item = items.find(row => row.id === id);
  const list = items.map(row => '<a class="credit-row" href="/app/creditos?id='+esc(row.id)+'" data-route'+
    (row.id === id ? ' aria-current="true"' : '')+'>'+
    '<span class="credit-meta">'+appNumber(row)+' · '+esc(shortDate(row.created))+'</span>'+dotPill(row.state)+'</a>').join('');
  const retry = item && ['PENDIENTE_DATOS','EN_EVALUACION'].includes(item.state);
  const approved = item?.state === 'APROBADO';
  const blocked = item?.state === 'BLOQUEADO_FRAUDE';
  const term = item?.term ?? 6;
  const rate = item?.rate ?? 1800;
  const score = item?.evaluation?.score ?? item?.score;
  const resultCard = item ? '<div id="application-result" class="result-col" tabindex="-1"><section class="card result-card">'+
      '<div class="result-top"><span class="muted">Solicitud '+appNumber(item)+'</span>'+dotPill(item.state)+'</div>'+
      '<p class="amount-big">'+money.format(item.cents/100).replace('USD','').trim().replace(/^/,'$')+' <small>USD</small></p>'+
      (approved ? '<p class="approved-line">'+icon('check',18)+'<span>Tu crédito fue aprobado</span></p>' : '')+
      (blocked ? '<div class="fraud-summary"><strong>Solicitud detenida por seguridad</strong>'+
        '<p>La verificación del documento detuvo esta solicitud antes de calcular el score. El desembolso está deshabilitado.</p></div>' :
        '<dl class="rows"><div><dt>Score crediticio</dt><dd>'+(score != null ? esc(score)+' / 850' : '—')+'</dd></div></dl>')+
      (blocked ? '' : '<p class="muted note">'+esc(approved ? 'Evaluación automática favorable · Datos de prueba.' : (item.reason || 'Evaluación en curso.'))+'</p>')+
      (item.loanId ? '<div id="loan-summary"></div>' : '')+
      (retry ? '<form id="retry"><p class="message" role="status"></p><button>Reintentar evaluación</button></form>' : '')+'</section>'+
      (approved ? '<section class="card"><h2>Condiciones de tu crédito</h2><dl class="rows">'+
        '<div><dt>Monto aprobado</dt><dd>'+money.format(item.cents/100).replace('USD','').trim().replace(/^/,'$')+'</dd></div>'+
        '<div><dt>Plazo</dt><dd>'+term+' meses</dd></div>'+
        '<div><dt>Tasa nominal anual</dt><dd>'+(rate/100).toFixed(2)+' %</dd></div>'+
        '<div><dt>Primera cuota estimada</dt><dd>$'+(firstInstallment(item)/100).toFixed(2)+'</dd></div></dl>'+
        '<p class="muted note divided">Condiciones académicas de demostración.</p></section>'+
        '<a class="button primary-wide" href="/app/desembolso/'+esc(item.id)+'" data-route>'+icon('arrow',20)+'<span>Elegir desembolso</span></a>' : '')+'</div>' :
      '<section class="card" id="application-result"><p>Selecciona una solicitud de la lista para ver su resultado.</p></section>';
  shell(path,hero('Mis créditos','Consulta de solicitudes')+(items.length ? '<div class="request-grid credits-grid">'+resultCard+
    '<section class="card credit-list"><h2>Mis solicitudes</h2>'+list+'</section></div>' :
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
  const blocked = item.state === 'BLOQUEADO_FRAUDE';
  const manual = item.state === 'REVISION_MANUAL' && evaluation?.score != null && !evaluation.fraud?.matched;
  const stat = (label,value,note,modifier='') => '<section class="card p05-stat"><span>'+label+'</span><strong class="'+modifier+
    '">'+value+'</strong><small>'+note+'</small></section>';
  const risk = evaluation?.risk ? 'Riesgo '+esc(evaluation.risk.toLowerCase()) : 'Riesgo sin determinar';
  const model = evaluation?.version ? ' · Modelo '+esc(evaluation.version) : '';
  const fraud = evaluation?.fraud;
  const fraudNotice = blocked ? '<section class="card fraud-summary"><h2>Bloqueo preventivo por fraude</h2>'+
    '<p>La identidad coincidió con un patrón del registro académico. La solicitud quedó bloqueada antes del scoring y del desembolso.</p></section>' : '';
  shell(path,'<div class="p05"><div class="heading p05-heading"><div><h1>Evaluación crediticia</h1><p><a href="/analista/solicitudes" data-route>Solicitud '+tag(item.id)+'</a> · '+date.format(new Date(item.created))+'</p></div>'+pill(item.state)+'</div>'+fraudNotice+
    '<div class="p05-stats">'+stat('Score crediticio',evaluation?.score == null ? '—' : esc(evaluation.score)+' / 850',blocked ? 'Evaluación detenida' : risk+model,'p05-score')+
    stat('Monto solicitado',new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(item.cents/100),'USD · '+esc(labels[item.state] || item.state))+
    stat('Identidad recuperada',esc(item.identity),'Identidad de prueba','p05-identity')+'</div>'+
    '<div class="evaluation-grid p05-grid"><div><section class="card"><div class="heading"><h2>Explicabilidad del modelo</h2><small>SHAP · log-odds</small></div>'+
    (metrics?'<p class="p05-desc">Contribución de cada fuente a la elegibilidad</p>'+metrics+
      '<div class="p05-model"><span>Valor base: '+signed(evaluation.base)+'</span><strong>Salida del modelo: '+signed(evaluation.logOdds)+'</strong></div>'+
      (evaluation.benefit?.points?'<p class="p05-desc">Bonificación educativa: +'+evaluation.benefit.points+' puntos.</p>':''):
      '<p>'+(blocked?'No se calculó un score ni contribuciones SHAP.':'Scoring no disponible.')+'</p>')+
    '</section><section class="card p05-sources"><h2>Fuentes de información</h2>'+
    (rows?'<div class="table-scroll" tabindex="0" aria-label="Fuentes de información"><table><thead><tr><th scope="col">Fuente</th><th scope="col">Valor normalizado</th><th scope="col">Estado</th><th scope="col">Consulta</th></tr></thead><tbody>'+rows+'</tbody></table></div>':(blocked ? '<p>Las fuentes externas no se consultaron.</p>' : '<p>Sin evidencia de fuentes.</p>'))+
    '</section></div><div><section class="card"><h2>Evidencia de identidad</h2><div class="p05-document"><span aria-hidden="true">▤</span><div><strong>Documento de identidad</strong><small>Archivo de prueba</small></div></div>'+
    '<dl class="p05-document-data"><div><dt>Identidad</dt><dd>'+esc(item.identity)+'</dd></div><div><dt>País emisor</dt><dd>Bolivia (demo)</dd></div></dl>'+
    '<h3>Detección de fraude</h3><span class="p05-badge '+(fraud?(fraud.matched?'p05-danger':'p05-good'):'p05-pending')+'">'+
    (fraud?(fraud.matched?'Coincidencia detectada':'Sin coincidencia'):'Sin resultado registrado')+'</span>'+
    '<p class="p05-desc p05-fraud-note">'+(fraud?'Comparación local con retratos sintéticos del entorno académico.':'Este expediente no tiene evidencia de fraude registrada.')+'</p>'+
    (Number.isFinite(fraud?.distance) && Number.isFinite(fraud?.threshold) ? '<dl class="p05-document-data fraud-metrics">'+
      '<div><dt>Distancia del patrón</dt><dd>'+fraud.distance.toFixed(4)+'</dd></div>'+
      '<div><dt>Umbral de coincidencia</dt><dd>'+fraud.threshold.toFixed(4)+'</dd></div></dl>' : '')+
    '</section><section class="card"><h2>'+(manual?'Decisión manual':'Decisión registrada')+'</h2><p class="p05-desc">'+esc(item.reason || 'Evaluación en curso.')+'</p>'+
    (manual?'<form id="decision"><label for="reason">Motivo de la decisión</label><textarea id="reason" required minlength="3" maxlength="500" rows="2" placeholder="Escribe la justificación..."></textarea>'+
      '<p class="message" role="status"></p><div class="actions"><button class="secondary" value="RECHAZADO">Rechazar</button>'+
      '<button value="APROBADO">Aprobar</button></div></form>':'')+'</section></div></div></div>');
  const form = document.querySelector('#decision');
  if (form) form.onsubmit = async event => {
    event.preventDefault();
    const decision = event.submitter.value;
    const approve = decision === 'APROBADO';
    if (!await confirmAction(approve ? '¿Confirmas la aprobación?' : '¿Confirmas el rechazo?', approve ? 'Aprobar' : 'Rechazar') ||
        !form.isConnected) return;
    const buttons = [...form.querySelectorAll('button')];
    buttons.forEach(button => button.disabled = true);
    try { await api('/applications/'+item.id+'/decision',{decision,reason:form.querySelector('#reason').value}); render(); }
    catch (error) { message(form,error.message); }
    finally { buttons.forEach(button => button.disabled = false); }
  };
}
const views = createViews({ api, shell, esc, money, date, pill, tag, confirmAction });

async function render() {
  if (confirmationDialog.open) confirmationDialog.close('cancel');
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
