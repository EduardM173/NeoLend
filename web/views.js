export function createViews({ api, shell, esc, money, date, pill, tag }) {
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
      if (warning && !confirm(warning)) return;
      const button = event.submitter;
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

  function collections(path, loans) {
    const summaries = loans.reduce((result,loan)=>({
      balance:result.balance+loan.balance,overdue:result.overdue+loan.overdue
    }),{balance:0,overdue:0});
    const rows=loans.map(loan=>[tag(loan.id),esc(loan.identity),usd(loan.balance),loan.next?short(loan.next.due):'—',
      pill(loan.status),'<a href="/cobranza/prestamos/'+esc(loan.id)+'" data-route>Ver préstamo</a>']);
    shell(path,'<h1>Cartera de cobranza</h1><section class="card evaluation-head"><dl class="facts">'+
      cell('Saldo pendiente',usd(summaries.balance))+cell('Saldo vencido',usd(summaries.overdue))+cell('Préstamos',String(loans.length))+
      '</dl></section><section class="card table-card">'+table(['Préstamo','Solicitante','Saldo','Vencimiento','Estado','Detalle'],rows)+'</section>');
  }

  function loanDetail(path, loan) {
    const operations = [
      ['payment','Registrar pago',amount('amount','Importe (USD)')+field('date','Fecha','date',today())+field('reference','Referencia')],
      ['arrangement','Acuerdo de pago',amount('amount','Importe comprometido (USD)')+field('date','Fecha comprometida','date')],
      ['restructure','Reestructurar','<p class="muted">Se conserva el cronograma anterior. El nuevo plan incorpora capital pendiente e interés vencido.</p>'+
        '<label>Número de cuotas<input name="term" type="number" min="1" max="36" step="1" required></label>'],
      ['bureau','Reporte al buró','<p class="muted">Genera el reporte para el proveedor académico.</p>']
    ];
    const panels=operations.map(([id,label,fields])=>'<details class="operation"><summary>'+label+'</summary><form id="'+id+'">'+
      fields+status()+'<button>'+label+'</button></form></details>').join('');
    const payments=loan.payments.map(row=>[short(row.date),esc(row.reference),usd(row.cents)]);
    const agreements=loan.arrangements.map(row=>[short(row.date),usd(row.amount)]);
    const restructurings=loan.restructurings.map(row=>[date.format(new Date(row.created)),String(row.term),usd(row.principal)]);
    const notices=loan.notifications.map(row=>[esc(row.channel),short(row.reminder_day),row.status==='REGISTRADO_EN_SANDBOX'?'Registrado en sandbox':'Pendiente']);
    const reports=loan.bureauReports.map(row=>[esc(row.period),usd(row.overdue),esc(row.provider)]);
    shell(path,back('/cobranza/cartera','Cartera')+'<div class="heading"><h1>Préstamo '+tag(loan.id)+'</h1>'+pill(loan.status)+
      '</div><section class="card evaluation-head"><h2>'+esc(loan.identity)+'</h2>'+loanSummary(loan)+'</section>'+
      '<div class="evaluation-grid"><div><section class="card"><h2>Cronograma vigente</h2>'+installments(loan)+'</section>'+
      '<section class="card"><h2>Pagos</h2>'+table(['Fecha','Referencia','Importe'],payments)+'</section>'+
      '<section class="card"><h2>Historial de gestión</h2><h3>Acuerdos</h3>'+table(['Fecha','Importe'],agreements)+
      '<h3>Reestructuraciones</h3>'+table(['Fecha','Cuotas','Base del nuevo plan'],restructurings)+'</section></div>'+
      '<div><section class="card"><h2>Gestión del préstamo</h2>'+panels+'</section>'+
      '<section class="card"><h2>Recordatorios</h2>'+table(['Canal','Fecha','Estado'],notices)+'</section>'+
      '<section class="card"><h2>Reportes al buró</h2>'+table(['Período','Vencido','Proveedor'],reports)+'</section></div></div>');
    operations.forEach(([id,label])=>submit(document.querySelector('#'+id),async(data,key)=>{
      const updated=await api('/portfolio/collections/'+loan.id+'/'+id,data,key);
      loanDetail(path,updated);
      document.querySelector('#'+id).closest('details').open=true;
      const notice = document.querySelector('#'+id+' [role=status]');
      notice.classList.add('positive');
      notice.textContent='Operación registrada.';
    },'¿Confirmas '+label.toLowerCase()+' en el entorno académico?'));
  }

  function fundMarkup(info) {
    const max=Math.max(1,...info.projection.map(row=>row.amount));
    const chart=info.projection.map(row=>'<div class="cash-row"><span>'+short(row.date)+'</span><div class="cash-track"><span style="width:'+
      (100*row.amount/max).toFixed(2)+'%"></span></div><strong>'+usd(row.amount)+'</strong></div>').join('');
    const segments=info.segments.map(row=>[esc(row.risk),usd(row.balance),usd(row.overdue),
      row.balance?((100*row.overdue/row.balance).toFixed(1)+' %'):'N/D']);
    return '<p class="muted">'+esc(info.fund.name)+' · '+date.format(new Date(info.updated))+
      '</p><section class="card evaluation-head"><dl class="facts">'+cell('TIR anualizada',info.irr==null?'N/D':(100*info.irr).toFixed(2)+' %')+
      cell('Exposición total',usd(info.balance))+'</dl><p class="muted">TIR calculada con desembolsos y cobros registrados.</p></section>'+
      '<section class="card evaluation-head"><h2>Flujo de caja proyectado</h2>'+(chart||'<p>Sin cuotas pendientes.</p>')+
      '</section><section class="card"><h2>Morosidad y exposición por segmento de riesgo</h2>'+
      table(['Riesgo','Exposición','Saldo vencido','Morosidad'],segments)+'</section>';
  }

  function investor(path, info, guard) {
    shell(path,'<h1>Cartera de inversiones</h1><div id="fund-metrics">'+fundMarkup(info)+'</div>');
    const content = document.querySelector('#fund-metrics');
    async function refresh() {
      if (!guard()) return;
      try {
        const updated = await api('/portfolio/fund');
        if (guard()) content.innerHTML = fundMarkup(updated);
      } catch {
        // Keep the last verified figures visible while the service recovers.
      } finally {
        if (guard()) setTimeout(refresh,5000);
      }
    }
    setTimeout(refresh,5000);
  }

  function education(path, course) {
    const count=course.activities.filter(item=>item.completed).length;
    const selected=new URLSearchParams(location.search).get('actividad');
    const active=course.activities.find(item=>item.id===selected) || course.activities.find(item=>!item.completed) || course.activities[0];
    const links=course.activities.map(item=>'<a class="credit-row" href="/app/aprender?actividad='+esc(item.id)+'" data-route>'+
      esc(item.title)+'<span class="pill">'+(item.completed?'Completada':'Pendiente')+'</span></a>').join('');
    shell(path,'<h1>Aprender</h1><section class="card evaluation-head"><h2>'+esc(course.title)+'</h2><dl class="facts">'+
      cell('Progreso',count+' / '+course.activities.length)+cell('Puntos',String(course.benefit.points))+
      cell('Bonificación de tasa',course.benefit.discount?String(course.benefit.discount/100)+' p. p.':'—')+'</dl>'+
      '<progress max="'+course.activities.length+'" value="'+count+'" aria-label="Progreso del curso"></progress></section>'+
      '<div class="request-grid"><section class="card"><h2>Actividades</h2>'+links+'</section><section class="card"><h2>'+
      esc(active?.title)+'</h2><p>'+esc(active?.content)+'</p>'+(!course.linked?'<p>Vincula tu documento mediante una solicitud para guardar el progreso.</p>':'')+
      (course.linked&&!active?.completed?'<form id="complete-activity">'+status()+'<button>Completar actividad</button></form>':
      course.linked?'<p>Actividad completada.</p>':'')+'</section></div>');
    const form=document.querySelector('#complete-activity');
    if(form) submit(form,async()=>{
      education(path,await api('/education/activities/'+active.id+'/complete',{}));
    });
  }

  function audit(path, data, selected) {
    const rows=data.decisions.map(item=>[tag(item.aggregate),date.format(new Date(item.occurredAt)),esc(item.type),
      esc(item.version || '—'),pill(item.state),'<a href="/regulador/auditoria?id='+esc(item.aggregate)+'" data-route>Ver trazabilidad</a>']);
    const reports=data.reports.map(item=>[esc(item.period),item.provisional?'Avance del período':'Cerrado',String(item.total),
      item.verified?'Firma válida':'Firma inválida']);
    const bias=data.bias.flatMap(item=>item.groups.map(group=>[esc(item.period),esc(item.version),esc(group.group),String(group.count),
      (100*group.approvalRate).toFixed(1)+' %',(100*item.gap).toFixed(1)+' p. p.']));
    const events=selected?.events.map(event=>'<details class="operation"><summary>'+esc(event.type)+' · '+date.format(new Date(event.occurredAt))+
      '</summary><p>'+esc(event.actor)+'</p><p>SHA-256</p><code>'+esc(event.hash)+'</code><p>Firma Ed25519</p><code>'+
      esc(event.signature)+'</code><pre>'+esc(JSON.stringify(event.data,null,2))+'</pre></details>').join('');
    const detail=selected?
      '<section class="card evaluation-head"><div class="heading"><h2>Expediente '+tag(selected.id)+'</h2><button id="verify">Verificar firma</button></div>'+
      status()+events+'</section>':'';
    shell(path,'<h1>Auditoría regulatoria</h1>'+detail+'<section class="card evaluation-head"><h2>Decisiones</h2>'+
      table(['Expediente','Fecha','Evento','Modelo','Estado','Detalle'],rows)+'</section>'+
      '<section class="card evaluation-head"><h2>Reportes regulatorios</h2>'+table(['Período','Tipo','Decisiones','Firma'],reports)+
      '</section><section class="card"><h2>Auditoría mensual de sesgo</h2><p class="muted">Grupos y resultados de una muestra académica.</p>'+
      table(['Período','Modelo','Grupo','Muestra','Aprobación','Brecha'],bias)+'</section>');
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
