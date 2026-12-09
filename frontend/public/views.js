export function createViews({ api, shell, esc, money, date, pill, tag, confirmAction }) {
  const usd = cents => money.format(cents / 100);
  const short = value => new Intl.DateTimeFormat('es-BO',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value));
  const status = value => '<span role="status" class="message">'+esc(value || '')+'</span>';
  const back = (url,label) => '<a class="back" href="'+url+'" data-route>← '+label+'</a>';
  const table = (headers, rows, empty='Sin registros.') => rows.length ?
    '<div class="table-scroll" tabindex="0"><table><thead><tr>'+headers.map(text=>'<th scope="col">'+text+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>' :
    '<p class="muted">'+empty+'</p>';
  const amount = (name, label) => '<label>'+label+'<input name="'+name+'" type="number" inputmode="decimal" min="0.01" step="0.01" required></label>';
  const field = (name, label, type='text', value='') => '<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" required></label>';
  const cell = (label,value) => '<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
  const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/La_Paz',dateStyle:'short'}).format(new Date());

  function submit(form, run, warning, pending) {
    let key = crypto.randomUUID();
    form.addEventListener('input', () => { key = crypto.randomUUID(); });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = event.submitter;
      if (warning && (!await confirmAction(warning, button.textContent.trim()) || !form.isConnected)) return;
      const notice = form.querySelector('[role=status]');
      const label = button.textContent;
      button.disabled = true;
      if (pending) button.textContent = pending;
      notice.textContent = '';
      try {
        await run(Object.fromEntries(new FormData(form)),key);
      } catch (error) {
        notice.textContent = error.message;
      } finally {
        button.disabled = false;
        if (pending) button.textContent = label;
      }
    });
  }

  function installments(loan) {
    const rows = loan.installments.map(row => {
      const total = row.principalCents+row.interestCents;
      const paid = row.paidPrincipal+row.paidInterest;
      return [String(row.position), short(row.due), usd(total), usd(paid), usd(total-paid)];
    });
    return table(['Cuota','Vence','Importe','Abonado','Saldo'], rows);
  }

  function loanSummary(loan) {
    return '<dl class="facts">'+cell('Saldo pendiente',usd(loan.balance))+cell('Saldo vencido',usd(loan.overdue))+
      cell(loan.overdue?'Primera cuota vencida':'Próximo vencimiento',loan.next ? short(loan.next.due) : '—')+'</dl>';
  }

  function showLoan(item) {
    if (!item?.loanId) return;
    const container = document.querySelector('#loan-summary');
    api('/portfolio/loans/'+item.loanId).then(loan => {
      if (!container?.isConnected) return;
      container.innerHTML = '<h2>Préstamo '+tag(loan.id)+'</h2>'+pill(loan.status)+loanSummary(loan)+installments(loan);
    }).catch(error => { if (container?.isConnected) container.textContent = error.message; });
  }

  function withdrawal(path, data) {
    const { approved, transfer } = data;
    const endpoint = '/portfolio/disbursements/'+approved.id;
    const detailUrl = '/app/creditos?id='+approved.id;
    const confirmed = transfer?.status === 'CONFIRMADO';
    const cash = transfer?.status === 'ESPERA_ENTREGA';
    const head = back(detailUrl,'Mis créditos')+
      '<header class="disbursement-head"><div class="disbursement-title">'+
      '<p class="eyebrow">Solicitud '+tag(approved.id)+'</p><h1>Desembolso</h1>'+
      '<p class="lead">Elige el canal para recibir el monto aprobado.</p></div>'+
      '<div class="amount-card"><span class="amount-label">Monto aprobado</span>'+
      '<strong class="amount">'+usd(approved.cents)+'</strong>'+
      '<span class="amount-meta">Solicitud '+tag(approved.id)+'</span></div></header>';
    const sandbox = '<aside class="sandbox-note" role="note" aria-label="Entorno de prueba">'+
      '<span class="sandbox-badge">Demo</span><div><strong>Entorno de prueba</strong>'+
      '<p>Los fondos y destinos son simulados. No se realiza ninguna transferencia real.</p></div></aside>';
    const channelLabels = { billetera:'Billetera digital', banco:'Cuenta bancaria', corresponsal:'Corresponsal bancario' };
    if (confirmed) {
      shell(path,head+'<section class="card result-card"><span class="result-icon success" aria-hidden="true">✓</span>'+
        '<h2>Desembolso confirmado</h2><p>'+esc(transfer.provider)+' · '+esc(channelLabels[transfer.channel] || transfer.channel)+
        '</p><p class="muted">El préstamo quedó activo y ya aparece en tus créditos.</p>'+
        '<a class="button" data-route href="'+detailUrl+'">Ver préstamo</a></section>'+sandbox);
      return;
    }
    if (cash) {
      shell(path,head+'<section class="card result-card"><span class="result-icon pending" aria-hidden="true">!</span>'+
        '<h2>Efectivo pendiente de entrega</h2><p>Código académico <strong class="ticket">'+esc(transfer.ticket)+
        '</strong></p><p class="muted">El préstamo se activa al confirmar la entrega del dinero de prueba.</p>'+
        '<form id="handover" class="inline-form">'+
        field('ticket','Código de entrega')+status()+'<button>Confirmar entrega de prueba</button></form></section>'+sandbox);
      submit(document.querySelector('#handover'),async(data,key)=>{
        const result=await api(endpoint+'/handover',data,key);
        withdrawal(path,{approved,transfer:result});
      },'¿Confirmas que el corresponsal entregó el efectivo de prueba?','Confirmando entrega…');
      return;
    }
    const channelIcons = {
      billetera:'<svg viewBox="0 0 24 24" focusable="false" aria-hidden="true"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17a2 2 0 0 1 2 2v1"/><path d="M4 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1H4z"/><circle cx="16" cy="13.5" r="1.2"/></svg>',
      banco:'<svg viewBox="0 0 24 24" focusable="false" aria-hidden="true"><path d="M3 9.5 12 4l9 5.5"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8"/><path d="M3 20h18"/></svg>',
      corresponsal:'<svg viewBox="0 0 24 24" focusable="false" aria-hidden="true"><path d="M4 10 5.5 5h13L20 10"/><path d="M4 10a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0"/><path d="M5.5 12.5V20h13v-7.5"/><path d="M10 20v-4h4v4"/></svg>'
    };
    const destinationField = (name,label,hint,placeholder) => {
      const id = 'withdraw-'+name;
      return '<label for="'+id+'">'+label+'<input id="'+id+'" name="'+name+'" type="text" placeholder="'+esc(placeholder)+'" required aria-describedby="'+id+'-hint">'+
        '<small class="field-hint" id="'+id+'-hint">'+esc(hint)+'</small></label>';
    };
    shell(path,head+'<section class="card"><form id="withdraw" class="disbursement-form">'+
      '<fieldset><legend>Canal de desembolso</legend><p class="helper">Selecciona cómo quieres recibir los fondos.</p>'+
      '<div class="channel-grid">'+
      [['billetera','Billetera digital','Recibe en tu billetera móvil de prueba.'],
        ['banco','Cuenta bancaria','Transfiere a una cuenta bancaria de prueba.'],
        ['corresponsal','Corresponsal bancario','Retira en efectivo en un punto autorizado.']]
        .map(([value,label,description],index)=>'<label class="channel-card"><input type="radio" name="channel" value="'+value+'"'+
          (index===0?' checked':'')+'><span class="channel-icon" aria-hidden="true">'+channelIcons[value]+'</span>'+
          '<span class="channel-copy"><strong>'+label+'</strong><small>'+description+'</small></span>'+
          '<span class="channel-check" aria-hidden="true"></span></label>').join('')+
      '</div></fieldset><div id="destination" class="destination"></div>'+
      '<div class="retry-note" id="retry-note"'+(transfer?.error?'':' hidden')+'>'+
      '<strong>El intento anterior no se completó.</strong>'+
      '<p>No se generó ningún préstamo. Corrige el destino y confirma de nuevo: la confirmación evita envíos duplicados.</p></div>'+
      status(transfer?.error)+
      '<div class="confirm-bar"><button type="submit" id="confirm-disbursement">Confirmar desembolso</button>'+
      '<small class="confirm-hint">Protegido contra envíos duplicados.</small></div></form></section>'+sandbox);
    const form=document.querySelector('#withdraw');
    const target=form.querySelector('#destination');
    const methods = {
      billetera:'<h3 class="destination-title">Datos de la billetera</h3>'+
        destinationField('wallet','Identificador de billetera','Usa un identificador ficticio de la demo, por ejemplo 7712 3456.','7712 3456'),
      banco:'<h3 class="destination-title">Datos de la cuenta</h3>'+
        destinationField('bank','Banco','Nombre del banco de prueba.','Banco de prueba')+
        destinationField('bankAccount','Número de cuenta','Cuenta ficticia de 8 a 12 dígitos.','000123456789'),
      corresponsal:'<h3 class="destination-title">Punto de retiro</h3>'+
        '<label for="withdraw-branch">Punto de retiro<select id="withdraw-branch" name="branch" required aria-describedby="withdraw-branch-hint">'+
        '<option value="">Selecciona un punto</option><option>Centro</option><option>Zona Sur</option></select>'+
        '<small class="field-hint" id="withdraw-branch-hint">Al confirmar recibirás un código para validar la entrega del efectivo de prueba.</small></label>'
    };
    if (transfer?.channel) form.elements.channel.value=transfer.channel;
    const paint=()=>{
      form.querySelectorAll('.channel-card').forEach(card=>{
        const input=card.querySelector('input');
        card.classList.toggle('is-selected',input.checked);
      });
      target.innerHTML=methods[form.elements.channel.value];
    };
    form.querySelectorAll('[name=channel]').forEach(input=>input.addEventListener('change',paint));
    paint();
    submit(form,async(data,key)=>{
      const updated=await api(endpoint,data,key);
      if (updated.status==='FALLIDO') {
        form.querySelector('[role=status]').textContent=updated.error;
        form.querySelector('#retry-note')?.removeAttribute('hidden');
        return;
      }
      withdrawal(path,{approved,transfer:updated});
    },'¿Confirmas el desembolso con el destino de prueba indicado?','Enviando desembolso…');
  }

  const collectionMoney = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
  const dollars = value => collectionMoney.format(value/100);
  const collectionBadge = (label,tone) => '<span class="p05-badge p05-'+tone+'">● '+label+'</span>';
  const loanStatus = status => status==='MOROSO' ? collectionBadge('Moroso','danger') :
    collectionBadge(status==='PAGADO'?'Pagado':'Activo','good');
  const collectionStat = (label,value,note,tone='') => '<section class="card p05-stat"><span>'+label+'</span><strong class="'+tone+'">'+value+'</strong><small>'+note+'</small></section>';
  function collections(path, loans) {
    const balance = loans.reduce((sum,loan)=>sum+loan.balance,0);
    const overdue = loans.reduce((sum,loan)=>sum+loan.overdue,0);
    const late = loans.filter(loan=>loan.status==='MOROSO').length;
    const rows = loans.map(loan=>[esc(loan.identity),dollars(loan.balance),
      loan.next?dollars(loan.next.principalCents+loan.next.interestCents):'—',
      loan.next?short(loan.next.due):'—',loanStatus(loan.status),
      '<a href="/cobranza/prestamos/'+esc(loan.id)+'" data-route>Ver préstamo <span aria-hidden="true">→</span></a>']);
    shell(path,'<div class="p05 collection-view"><div class="heading p05-heading"><div><h1>Cartera y cobranza</h1><p>Seguimiento de préstamos y obligaciones de pago.</p></div></div>'+
      '<div class="p05-stats">'+collectionStat('Saldo pendiente',dollars(balance),loans.length+' préstamos · USD')+
      collectionStat('Saldo vencido',dollars(overdue),late+' préstamos en mora','p05-negative')+
      collectionStat('Morosidad',balance?(100*overdue/balance).toFixed(2)+' %':'N/D','Saldo vencido / saldo pendiente','collection-rate')+
      '</div><section class="card p05-sources"><h2>Préstamos</h2>'+
      table(['Solicitante','Saldo pendiente','Cuota','Vencimiento','Estado','Acción'],rows)+'</section></div>');
  }

  function loanDetail(path, loan) {
    const operations = [
      ['payment','Registrar pago',amount('amount','Importe (USD)')+field('date','Fecha','date',today())+field('reference','Referencia')],
      ['arrangement','Acuerdo de pago',amount('amount','Importe comprometido (USD)')+field('date','Fecha comprometida','date')],
      ['restructure','Reestructurar','<p class="muted">Se conserva el cronograma anterior. El nuevo plan incorpora capital pendiente e interés vencido.</p>'+
        '<label>Número de cuotas<input name="term" type="number" min="1" max="36" step="1" required></label>'],
      ['bureau','Generar reporte','<p class="muted">Genera el reporte para el proveedor académico.</p>']
    ];
    const panel = ([id,label,fields])=>'<details class="collection-operation '+id+'"><summary>'+label+'</summary><form id="'+id+'">'+
      fields+status()+'<button>'+label+'</button></form></details>';
    const payments = loan.payments.map(row=>'<li><div><strong>'+short(row.date)+'</strong><small>Referencia '+esc(row.reference)+'</small></div><strong>'+dollars(row.cents)+'</strong></li>').join('');
    const agreements = loan.arrangements.map(row=>[short(row.date),usd(row.amount)]);
    const restructurings = loan.restructurings.map(row=>[date.format(new Date(row.created)),String(row.term),usd(row.principal)]);
    const notices = loan.notifications.map(row=>'<li><div><strong>'+esc(row.channel)+'</strong><small>'+short(row.reminder_day)+' · Proveedor de prueba</small></div>'+
      (row.status==='REGISTRADO_EN_SANDBOX'?collectionBadge('Registrado','good'):collectionBadge('Pendiente','pending'))+'</li>').join('');
    const reports=loan.bureauReports.map(row=>[esc(row.period),usd(row.overdue),esc(row.provider)]);
    const now=today();
    const schedule=loan.installments.map(row=>{
      const total=row.principalCents+row.interestCents;
      const paid=row.paidPrincipal+row.paidInterest;
      const label=paid>=total?collectionBadge('Pagada','good'):row.due<now?collectionBadge('Vencida','danger'):collectionBadge('Pendiente','pending');
      return [String(row.position),short(row.due),dollars(total),dollars(paid),label];
    });
    const unpaid = row => row.principalCents+row.interestCents>row.paidPrincipal+row.paidInterest;
    const upcoming=loan.installments.find(row=>row.due>=now&&unpaid(row));
    const overdue=loan.installments.find(row=>row.due<now&&unpaid(row));
    shell(path,'<div class="p05 collection-view"><div class="heading p05-heading"><div><h1>Detalle del préstamo</h1><p><a href="/cobranza/cartera" data-route>Cartera</a> / '+esc(loan.identity)+'</p></div>'+loanStatus(loan.status)+'</div>'+
      '<div class="p05-stats">'+collectionStat('Saldo pendiente',dollars(loan.balance),'USD · Obligaciones pendientes')+
      collectionStat('Saldo vencido',dollars(loan.overdue),overdue?'Cuota vencida · '+short(overdue.due):'Sin cuotas vencidas','p05-negative')+
      collectionStat('Próximo vencimiento',upcoming?short(upcoming.due):'—',upcoming?'Cuota programada':'Sin cuotas programadas')+'</div>'+
      '<div class="evaluation-grid p05-grid"><div><section class="card p05-sources"><h2>Cronograma y pagos</h2>'+table(['Cuota','Vencimiento','Importe','Pagado','Estado'],schedule)+'</section>'+
      '<section class="card"><h2>Historial de pagos</h2>'+(payments?'<ul class="collection-log">'+payments+'</ul>':'<p class="muted">Sin pagos registrados.</p>')+'</section>'+
      (agreements.length||restructurings.length?'<section class="card"><h2>Historial de gestión</h2>'+
        (agreements.length?'<h3>Acuerdos</h3>'+table(['Fecha','Importe'],agreements):'')+
        (restructurings.length?'<h3>Reestructuraciones</h3>'+table(['Fecha','Cuotas','Base del nuevo plan'],restructurings):'')+'</section>':'')+'</div>'+
      '<div><section class="card"><h2>Gestión de cobranza</h2>'+operations.slice(0,3).map(panel).join('')+'</section>'+
      '<section class="card"><h2>Recordatorios automáticos</h2>'+(notices?'<ul class="collection-log">'+notices+'</ul>':'<p class="muted">Sin recordatorios registrados.</p>')+
      '<div class="collection-report"><h3>Reporte al buró</h3>'+(reports.length?table(['Período','Vencido','Proveedor'],reports):'')+panel(operations[3])+'</div></section></div></div></div>');
    operations.forEach(([id,label])=>submit(document.querySelector('#'+id),async(data,key)=>{
      const updated=await api('/portfolio/collections/'+loan.id+'/'+id,data,key);
      loanDetail(path,updated);
      document.querySelector('#'+id).closest('details').open=true;
      const notice=document.querySelector('#'+id+' [role=status]');
      notice.classList.add('positive');
      notice.textContent='Operación registrada.';
    },'¿Confirmas '+label.toLowerCase()+' en el entorno académico?'));
  }

  function fundChart(projection, overdue) {
    const month = new Intl.DateTimeFormat('es-BO',{month:'short',year:'numeric',timeZone:'UTC'});
    const periods = new Map();
    if (overdue) periods.set('Vencido',overdue);
    for (const row of projection) {
      const value = row.amount - (row.date===today()?overdue:0);
      const label = month.format(new Date(row.date));
      if (value > 0) periods.set(label,(periods.get(label)||0)+value);
    }
    if (!periods.size) return '<p class="muted">Sin cuotas pendientes.</p>';
    const points = [...periods];
    const width = Math.max(960, points.length*95+100);
    const maximum = Math.max(...periods.values());
    const unit = 10 ** Math.floor(Math.log10(maximum/3));
    const step = Math.ceil(maximum/(3*unit))*unit;
    const top = step*3;
    const marks = points.map(([label,value],i)=>{
      const x = 94+i*(width-136)/Math.max(1,points.length-1);
      return {label,value,x,y:148-122*value/top};
    });
    const line = marks.map(p=>p.x+','+p.y).join(' ');
    const grid = [0,1,2,3].map(i=>{
      const y=148-i*122/3;
      return '<path d="M72 '+y+' H'+(width-15)+'" class="fund-gridline"/><text x="7" y="'+(y+4)+'">'+dollars(i*step).replace(/\.00$/,'')+'</text>';
    }).join('');
    const labels = marks.map(p=>'<circle cx="'+p.x+'" cy="'+p.y+'" r="3.5" class="fund-point"><title>'+esc(p.label)+': '+dollars(p.value)+
      '</title></circle><text text-anchor="middle" x="'+p.x+'" y="'+(p.y-10)+'" class="fund-value">'+dollars(p.value).replace(/\.00$/,'')+
      '</text><text text-anchor="middle" x="'+p.x+'" y="169">'+esc(p.label)+'</text>').join('');
    const alternative = marks.map(p=>p.label+': '+dollars(p.value)).join('; ');
    return '<div class="fund-plot" tabindex="0" aria-label="Flujo de caja proyectado"><svg viewBox="0 0 '+width+' 180" role="img" aria-label="'+esc(alternative)+'">'+grid+
      '<polygon class="fund-area" points="'+marks[0].x+',148 '+line+' '+marks.at(-1).x+',148"/>'+
      '<polyline class="fund-line" points="'+line+'"/>'+labels+'</svg></div>';
  }

  function fundMarkup(info) {
    const overdue = info.segments.reduce((sum,row)=>sum+row.overdue,0);
    const percentage=(part,total)=>total?100*part/total:0;
    const rate=(part,total)=>percentage(part,total).toFixed(2)+' %';
    const segments = [['Bajo','low'],['Medio','medium'],['Alto','high']].map(([name,tone])=>{
      const data=info.segments.find(row=>row.risk===name);
      return {name,tone,balance:data?.balance||0,overdue:data?.overdue||0};
    });
    const arrears=segments.map(row=>'<li><div><strong>Riesgo '+row.name.toLowerCase()+'</strong><span>'+
      (row.balance?rate(row.overdue,row.balance):'N/D')+' · '+dollars(row.overdue)+' / '+dollars(row.balance)+
      '</span></div><div class="fund-track"><i class="'+row.tone+'" style="width:'+percentage(row.overdue,row.balance)+'%"></i></div></li>').join('');
    const stack=segments.map(row=>'<i class="'+row.tone+'" style="width:'+percentage(row.balance,info.balance)+'%"></i>').join('');
    const exposure=segments.map(row=>'<li><div><span><i class="'+row.tone+'"></i>'+row.name+'</span><strong>'+dollars(row.balance)+
      ' · '+rate(row.balance,info.balance)+'</strong></div></li>').join('');
    return '<div class="p05 fund-view"><div class="heading p05-heading"><div><h1>Cartera del fondo</h1><p>'+esc(info.fund.name)+' · Datos de prueba</p></div><small class="fund-demo" id="fund-status"></small></div><div class="p05-stats">'+
      collectionStat('TIR anualizada',info.irr==null?'N/D':(100*info.irr).toFixed(2)+' %',info.irr==null?'Sin una TIR válida para los flujos históricos':'Calculada con flujos registrados')+
      collectionStat('Exposición total',dollars(info.balance),'Saldo pendiente · USD','p05-score')+
      collectionStat('Morosidad total',info.balance?rate(overdue,info.balance):'N/D',dollars(overdue)+' de saldo vencido','collection-rate')+
      '</div><section class="card fund-chart"><div class="heading"><h2>Flujo de caja proyectado</h2><small>Cuotas pendientes · USD</small></div>'+
      fundChart(info.projection,overdue)+'</section><div class="fund-lower"><section class="card"><h2>Morosidad por segmento</h2><ul class="fund-list">'+
      arrears+'</ul></section><section class="card"><h2>Exposición al riesgo</h2><div class="fund-track fund-stack" aria-hidden="true">'+stack+
      '</div><ul class="fund-list fund-legend">'+exposure+'</ul></section></div></div>';
  }

  function investor(path, info, guard) {
    shell(path,'<div id="fund-metrics">'+fundMarkup(info)+'</div>');
    const content = document.querySelector('#fund-metrics');
    const values = ({updated, ...metrics}) => JSON.stringify(metrics);
    let lastValues = values(info);
    let latest = info.updated;
    function showStatus(stale = false) {
      const label = content.querySelector('#fund-status');
      label.classList.toggle('fund-stale', stale);
      label.textContent = (stale ? 'Sin conexión · Última consulta: ' : 'Actualización automática · Última consulta: ')+
        date.format(new Date(latest));
    }
    showStatus();
    async function refresh() {
      if (!guard()) return;
      try {
        const updated = await api('/portfolio/fund');
        if (!guard()) return;
        const nextValues = values(updated);
        if (lastValues !== nextValues) content.innerHTML = fundMarkup(updated);
        lastValues = nextValues;
        latest = updated.updated;
        showStatus();
      } catch {
        if (guard()) showStatus(true);
      } finally {
        if (guard()) setTimeout(refresh,5000);
      }
    }
    setTimeout(refresh,5000);
  }

  function education(path, course) {
    const count=course.activities.filter(item=>item.completed).length;
    const total=course.activities.length;
    const selected=new URLSearchParams(location.search).get('actividad');
    const active=course.activities.find(item=>item.id===selected) || course.activities.find(item=>!item.completed) || course.activities[0];
    const links=course.activities.map(item=>'<li><a href="/app/aprender?actividad='+esc(item.id)+'" data-route'+
      (item.id===active?.id?' aria-current="true"':'')+'><span class="edu-icon '+(item.completed?'edu-done':'')+
      '" aria-hidden="true">'+(item.completed?'✓':'▤')+'</span><span><strong>'+esc(item.title)+'</strong><small>'+
      (item.completed?'Completada':'Pendiente')+'</small></span></a></li>').join('');
    const earned=course.benefit.points>0;
    const remaining=total-count;
    const progressNote = earned ? 'Curso completado · Recompensa desbloqueada' :
      remaining === 1 ? 'Falta 1 actividad para desbloquear la recompensa.' :
      'Faltan '+remaining+' actividades para desbloquear la recompensa.';
    const lesson=active?'<div class="edu-lesson"><h3 tabindex="-1">'+esc(active.title)+'</h3><p>'+esc(active.content)+'</p>'+
      (!course.linked?'<p>Vincula tu documento para guardar tu progreso.</p>'+back('/app/solicitar','Ir a solicitud de crédito'):
      active.completed?'<p class="edu-done">Actividad completada.</p>':'<form id="complete-activity">'+status()+'<button>Completar actividad</button></form>')+'</div>':'';
    shell(path,'<div class="education-view"><header class="edu-heading"><h1>Educación financiera</h1><p>Aprende y mejora tu perfil crediticio.</p></header>'+
      '<div class="edu-content"><section class="card edu-progress"><div class="edu-progress-top"><div><span>Tu progreso</span><strong>'+
      count+' de '+total+'</strong></div><span class="edu-emblem" aria-hidden="true">☆</span></div>'+
      '<progress max="'+Math.max(1,total)+'" value="'+count+'" aria-label="Progreso del curso"></progress>'+
      '<small>'+progressNote+'</small></section>'+
      '<section class="card edu-course"><p class="edu-kicker">Curso seleccionado</p><h2>'+esc(course.title)+'</h2><ul class="edu-activities">'+
      links+'</ul>'+lesson+'</section><section class="card edu-reward"><h2 tabindex="-1"><span aria-hidden="true">☆</span> '+
      (earned?'Recompensa obtenida':'Recompensa al completar')+'</h2><div><strong>+'+(earned?course.benefit.points:20)+' puntos de score</strong><strong>−'+
      (earned?course.benefit.discount/100:1)+' pp en tasa</strong></div><small>En el próximo crédito · Beneficio de prueba</small></section></div></div>');
    const form=document.querySelector('#complete-activity');
    if(form) submit(form,async()=>{
      const updated = await api('/education/activities/'+active.id+'/complete',{});
      if (!form.isConnected) return;
      const next = updated.activities.find(item=>!item.completed);
      if (next) history.replaceState(null,'',path+'?actividad='+encodeURIComponent(next.id));
      education(path,updated);
      document.querySelector(next ? '.edu-lesson h3' : '.edu-reward h2')?.focus();
    });
  }

  const auditLabels = {
    CreditRequested:'Solicitud registrada', FraudChecked:'Fraude comprobado', ScoringCompleted:'Scoring completado',
    ManualReviewRequested:'Enviada a revisión manual', CreditApproved:'Crédito aprobado', CreditRejected:'Crédito rechazado',
    CreditBlocked:'Bloqueo por fraude', CreditPendingData:'Datos pendientes', DisbursementConfirmed:'Desembolso confirmado'
  };
  const auditTime = new Intl.DateTimeFormat('es-BO', {
    hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23', timeZone:'America/La_Paz'
  });
  const auditEvent = type => auditLabels[type] || 'Evento registrado';
  const auditNumber = (value, signed = false) => Number.isFinite(value)
    ? (signed && value > 0 ? '+' : '') + value.toFixed(2) : '—';

  const auditActors = {
    solicitante:'Solicitante', analista:'Analista de riesgo', gestor:'Gestor de cobranza',
    inversionista:'Inversionista', regulador:'Regulador', sistema:'Sistema automático', cartera:'Servicio de cartera'
  };
  const auditActor = event => auditActors[event.actorRole] || auditActors[event.actor] || 'Actor registrado';

  function auditDetail(selected, decision) {
    const item = decision.data;
    const model = item.evaluation;
    const sources = (model?.sources || []).map(source=>[
      esc(source.name), auditNumber(source.feature), auditNumber(source.weight), auditNumber(source.contribution,true)
    ]);
    const evaluated = table(['Fuente','Entrada','Peso','SHAP'],sources,'Sin variables de scoring para esta decisión.');
    const modelSummary = model ? '<p class="audit-meta">Modelo '+esc(model.version || '—')+
      ' · Base '+auditNumber(model.base)+' · Salida '+auditNumber(model.logOdds,true)+' · SHAP en log-odds</p>' : '';
    const timeline = selected.events.map(event=>{
      const context = event.type === 'FraudChecked' ? (event.data.matched ? 'Coincidencia detectada' : 'Sin coincidencia') :
        event.type === 'ScoringCompleted' && event.data.version ? 'Modelo '+event.data.version : auditActor(event);
      return '<li><strong>'+esc(auditEvent(event.type))+'</strong><span>'+auditTime.format(new Date(event.occurredAt))+
        ' · '+esc(context)+'</span></li>';
    }).join('');
    return {
      summary:'<section class="card audit-decision" id="audit-detail"><div class="heading"><h2>Decisión '+tag(selected.id)+
        '</h2>'+pill(item.state)+'</div><div class="audit-decision-meta"><span>Actor · '+esc(auditActor(decision))+
        '</span><strong>'+ (Number.isFinite(item.cents) ? usd(item.cents) : '—')+
        (Number.isFinite(model?.score) ? ' · Score '+model.score : '')+'</strong></div>'+
        (item.reason ? '<p class="audit-meta">Motivo · '+esc(item.reason)+'</p>' : '')+
        (item.state === 'BLOQUEADO_FRAUDE'
          ? '<div class="fraud-summary"><strong>Bloqueo anterior al scoring</strong>'+
            '<p>La coincidencia en el registro académico impidió consultar fuentes y calcular el score.</p></div>'
          : '<div class="audit-section"><h3>Variables, pesos y SHAP</h3>'+evaluated+modelSummary+'</div>')+
        '<div class="audit-section"><h3>Integridad de la decisión</h3><div class="audit-integrity">'+
        '<details><summary>Huella SHA-256 y firma Ed25519</summary><dl>'+
        cell('SHA-256','<code>'+esc(decision.hash)+'</code>')+cell('Ed25519','<code>'+esc(decision.signature)+'</code>')+
        '</dl></details><button type="button" id="verify">Verificar firma</button></div>'+status()+'</div></section>',
      timeline:'<section class="card"><h2>Trazabilidad de eventos</h2><ol class="audit-timeline">'+timeline+'</ol></section>'
    };
  }

  function audit(path, data, selected) {
    const requested = new URLSearchParams(location.search).get('decision');
    const decisions = data.decisions.filter(item=>item.aggregate===selected?.id);
    const entry = decisions.find(item=>item.id===requested) || decisions[0];
    const event = selected?.events.find(item=>item.id===entry?.id) || selected?.events.at(-1);
    const detail = event ? auditDetail(selected,event) : null;
    const rows=data.decisions.map(item=>[
      '<a href="/regulador/auditoria?id='+esc(item.aggregate)+'&amp;decision='+esc(item.id)+'" data-route'+
      (item.id===entry?.id ? ' aria-current="true"' : '')+' aria-label="Ver trazabilidad de '+tag(item.aggregate)+
      ', '+esc(auditEvent(item.type))+'">'+tag(item.aggregate)+'</a>',
      date.format(new Date(item.occurredAt)),esc(auditEvent(item.type)),esc(item.version || 'N/D'),pill(item.state)]);
    const reports=data.reports.map(item=>[esc(item.period),item.provisional?'Avance del período':'Cerrado',String(item.total),
      '<span class="p05-badge '+(item.verified?'p05-good':'p05-danger')+'">'+(item.verified?'Firma válida':'Firma inválida')+'</span>']);
    const bias=data.bias.flatMap(item=>item.groups.map(group=>[esc(item.period),esc(item.version),esc(group.group),String(group.count),
      (100*group.approvalRate).toFixed(1)+' %',(100*item.gap).toFixed(1)+' p. p.']));
    const reportsPanel = '<section class="card audit-reports"><h2>Reportes regulatorios</h2>'+
      table(['Período','Tipo','Decisiones','Firma'],reports,'Sin reportes generados.')+
      '<div class="audit-section"><h3>Auditoría mensual de sesgo</h3>'+
      table(['Período','Modelo','Grupo','Muestra','Aprobación','Brecha'],bias,'Sin resultados disponibles.')+'</div></section>';
    shell(path,'<div class="p05 audit-view"><header class="heading p05-heading"><div><h1>Auditoría regulatoria</h1>'+
      '<p>Consulta de decisiones y verificación de integridad · Entorno de prueba</p></div></header>'+
      '<section class="card p05-sources audit-decisions"><h2>Decisiones de crédito</h2>'+
      table(['Expediente','Fecha','Tipo','Versión del modelo','Estado'],rows)+'</section>'+
      (detail ? '<div class="audit-grid">'+detail.summary+'<aside>'+detail.timeline+reportsPanel+'</aside></div>' : reportsPanel)+'</div>');
    if (requested) document.querySelector('#audit-detail')?.scrollIntoView({ block:'start' });
    const button=document.querySelector('#verify');
    if(button) button.onclick=async()=>{
      const notice=button.closest('section').querySelector('[role=status]');
      button.disabled=true;
      try {
        const result=await api('/audit/'+selected.id+'/verify',{});
        notice.classList.toggle('positive',result.verified);
        notice.textContent=result.verified?'Cadena y firmas Ed25519 válidas.':'Se detectó una alteración de la evidencia.';
      } catch(error) {notice.classList.remove('positive');notice.textContent=error.message;}
      finally {button.disabled=false;}
    };
  }

  async function load(path, guard) {
    const id=path.split('/').at(-1);
    if(path.startsWith('/app/desembolso/')) {
      const data=await api('/portfolio/disbursements/'+id);
      if(guard()) withdrawal(path,data);
    } else if(path==='/cobranza/cartera') {
      const data=await api('/portfolio/collections');
      if(guard()) collections(path,data);
    } else if(path.startsWith('/cobranza/prestamos/')) {
      const data=await api('/portfolio/collections/'+id);
      if(guard()) loanDetail(path,data);
    } else if(path==='/inversionistas/cartera') {
      const data=await api('/portfolio/fund');
      if(guard()) investor(path,data,guard);
    } else if(path==='/app/aprender') {
      const data=await api('/education/course');
      if(guard()) education(path,data);
    } else {
      const id=new URLSearchParams(location.search).get('id');
      const [data, selected]=await Promise.all([api('/audit'),id?api('/audit/'+id):null]);
      if(guard()) audit(path,data,selected);
    }
  }
  return { load, showLoan };
}
