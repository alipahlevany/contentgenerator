(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let metrics = JSON.parse($('dashboard-data').textContent);
  let series = 'all', tokenMeasure = 'tokens', sampleIndex = 0, refreshing = false;
  const number = value => new Intl.NumberFormat('en-US').format(value || 0);
  const compact = value => new Intl.NumberFormat('en-US', {notation:'compact', maximumFractionDigits:1}).format(value || 0);
  const percent = value => value == null ? '—' : `${value}%`;
  const names = {standard:'Standard content', greeting:'Greetings', email_reply:'Email replies', other:'Other requests'};
  const icons = {standard:'file', greeting:'spark', email_reply:'mail'};
  const text = (id, value) => { $(id).textContent = value; };
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const icon = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const date = (value, options) => new Intl.DateTimeFormat('en-US', {timeZone:metrics.reporting_timezone || 'UTC', ...options}).format(new Date(value));
  const shortDate = value => date(`${value}T12:00:00Z`, {month:'short',day:'numeric',timeZone:'UTC'});
  const status = value => ['completed','running','pending','failed','stopped','paused'].includes(value) ? value : 'unknown';
  const ratio = (value, total) => total ? Math.max(0, Math.min(100, value * 100 / total)) : 0;
  const jobURL = id => `/admin/contents/generationjob/${Number(id)}/change/`;
  const contentURL = id => `/admin/contents/greeting/${Number(id)}/change/`;
  let accountRequest = null, accountSnapshot = null;

  function renderAccountUsage(data) {
    const totals = data.totals;
    const states = {ready:'Connected', stale:'Last saved update', loading:'Updating…', not_configured:'Connection required', access_denied:'Access unavailable', rate_limited:'Retrying later', unavailable:'Update unavailable'};
    text('account-usage-status', states[data.status] || 'Update unavailable');
    $('account-usage').classList.toggle('account-usage-warning', !['ready','loading'].includes(data.status));
    text('account-token-total', totals ? number(totals.tokens) : '—');
    ['input','output','cached','requests'].forEach(field => text(`account-${field}`, totals ? number(totals[field]) : '—'));
    text('account-today', totals ? `${number(data.today_tokens)} tokens today · UTC` : 'No account total available');
    const scope = data.scope === 'selected_projects' ? `${data.project_count} selected projects` : 'All projects in this organization';
    text('account-usage-period', `${shortDate(data.start_date)} – ${shortDate(data.end_date)} · ${data.period_days} days · UTC · ${scope}`);
    let note;
    if(data.status === 'not_configured') note = 'Connect an organization Admin API key on the server to display your OpenAI account usage here.';
    else if(data.status === 'access_denied') note = 'OpenAI could not authorize this connection. Check the organization Admin API key on the server.';
    else if(data.status === 'loading') note = 'Account usage is being updated. Your workspace is ready to use.';
    else if(!totals) note = 'OpenAI usage is temporarily unavailable. It will retry automatically; no account total is assumed.';
    else {
      const fetched = date(data.fetched_at, {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'UTC'});
      note = `${data.status === 'stale' ? 'Refresh unavailable; showing the last successful update. ' : ''}Fetched ${fetched} UTC from OpenAI · Responses and Chat Completions · Checked every 5 minutes. Recent usage may appear later.`;
    }
    text('account-usage-note', note);
  }

  async function refreshAccountUsage(days = metrics.period_days) {
    const panel = $('account-usage');
    if(!panel) return;
    if(accountRequest) accountRequest.abort();
    const controller = new AbortController(); accountRequest = controller;
    const samePeriod = accountSnapshot?.period_days === days && accountSnapshot?.end_date === new Date().toISOString().slice(0,10);
    if(!samePeriod) {
      accountSnapshot = null;
      ['token-total','input','output','cached','requests'].forEach(field => text(`account-${field}`, '—'));
      text('account-today', 'Checking reported usage…'); text('account-usage-status', 'Updating…');
      text('account-usage-period', `${days} days · UTC`);
      text('account-usage-note', 'Fetching your account usage from OpenAI.');
    }
    panel.setAttribute('aria-busy','true');
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(`${panel.dataset.url}?days=${days}`, {credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{Accept:'application/json'}});
      if(!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error('Account usage unavailable');
      const data = await response.json();
      if(data.period_days !== days || data.source !== 'OpenAI Usage API') throw new Error('Invalid account usage');
      if(accountRequest !== controller) return;
      accountSnapshot = data; renderAccountUsage(data);
    } catch(error) {
      if(accountRequest !== controller) return;
      if(accountSnapshot?.totals) renderAccountUsage({...accountSnapshot,status:'stale'});
      else {
        text('account-usage-status','Update unavailable');
        text('account-usage-note','Could not load OpenAI usage. Check your connection or sign in again; this card retries automatically.');
      }
    } finally {
      clearTimeout(timer);
      if(accountRequest === controller) { accountRequest = null; panel.setAttribute('aria-busy','false'); }
    }
  }

  function renderChart() {
    const counts = series === 'greetings' ? metrics.daily_greeting_counts : metrics.daily_counts;
    const labels = metrics.daily_labels;
    const total = counts.reduce((sum, count) => sum + count, 0);
    text('production-total', number(total));
    text('daily-average', number(Math.round(total / labels.length)));
    text('chart-series-label', series === 'greetings' ? 'Greetings' : 'All content');
    text('period-range', `· ${shortDate(labels[0])} – ${shortDate(labels[labels.length-1])}`);
    document.querySelectorAll('[data-series]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.series === series)));
    const maxValue = Math.max(1, ...counts);
    const power = Math.pow(10, Math.floor(Math.log10(maxValue)));
    const max = Math.ceil(maxValue / power / 2) * power * 2;
    const chartWidth = Math.max(280, $('chart-container').clientWidth);
    $('production-chart').setAttribute('viewBox', `0 0 ${chartWidth} 220`);
    const left = 38, right = chartWidth-14, top = 12, bottom = 188, step = (right-left)/labels.length;
    let svg = '';
    for (let tick = 0; tick <= 4; tick++) {
      const y = bottom - tick / 4 * (bottom-top);
      svg += `<line class="chart-grid" x1="${left}" y1="${y}" x2="${right}" y2="${y}"/><text class="chart-axis" x="${left-10}" y="${y+3}" text-anchor="end">${escape(compact(max*tick/4))}</text>`;
    }
    counts.forEach((count,index) => {
      const width = Math.min(48,step*.62), x = left + index*step + (step-width)/2;
      const height = count/max*(bottom-top);
      const label = `${shortDate(labels[index])}: ${number(count)} ${series === 'greetings' ? 'greetings' : 'outputs'}`;
      svg += `<rect class="chart-bar-secondary" x="${x}" y="${bottom-2}" width="${width}" height="2" rx="1"/><rect class="chart-bar" data-index="${index}" x="${x}" y="${bottom-Math.max(height,2)}" width="${width}" height="${Math.max(height,2)}" rx="3" tabindex="0" role="img" aria-label="${escape(label)}"><title>${escape(label)}</title></rect>`;
      if(labels.length <= 7 || index % 5 === 0 || index === labels.length-1) {
        svg += `<text class="chart-axis" x="${x+width/2}" y="210" text-anchor="middle">${escape(shortDate(labels[index]))}</text>`;
      }
    });
    $('production-chart').innerHTML = svg;
    $('production-chart').setAttribute('aria-label', `${series === 'greetings' ? 'Greetings' : 'All content'} saved over ${metrics.period_days} days. ${number(total)} total. Daily values are available below.`);
    $('chart-table').innerHTML = `<table><thead><tr><th>Date</th><th>All content</th><th>Greetings</th></tr></thead><tbody>${labels.map((day,index)=>`<tr><td>${escape(day)}</td><td>${number(metrics.daily_counts[index])}</td><td>${number(metrics.daily_greeting_counts[index])}</td></tr>`).join('')}</tbody></table>`;
    $('chart-tooltip').hidden = true;
  }

  function renderDailyTokens() {
    const labels = metrics.daily_labels;
    const streams = metrics.usage.daily_by_type;
    const kinds = ['greeting', 'standard'];
    const measurement = {tokens:'Input + output tokens', input:'Input tokens', output:'Output tokens'}[tokenMeasure];
    text('token-measure-label', measurement);
    kinds.forEach(kind => text(`daily-${kind}-total`, number(streams[kind].reduce((sum, day) => sum + day[tokenMeasure], 0))));
    document.querySelectorAll('[data-token-measure]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.tokenMeasure === tokenMeasure)));
    const chartWidth = Math.max(260, $('daily-token-container').clientWidth);
    const left = 44, right = chartWidth-14, top = 24, bottom = 205, step = (right-left)/labels.length;
    const highest = Math.max(1, ...kinds.flatMap(kind => streams[kind].map(day => day[tokenMeasure])));
    const power = Math.pow(10, Math.floor(Math.log10(highest)));
    const maximum = Math.ceil(highest/power/2)*power*2;
    let svg = '';
    for(let tick=0; tick<=4; tick++) {
      const y = bottom-tick/4*(bottom-top);
      svg += `<line class="chart-grid" x1="${left}" y1="${y}" x2="${right}" y2="${y}"/><text class="chart-axis" x="${left-9}" y="${y+3}" text-anchor="end">${escape(compact(maximum*tick/4))}</text>`;
    }
    labels.forEach((day, index) => {
      const center = left+(index+.5)*step, width = Math.min(27,step*.32), gap = Math.min(5,step*.08);
      const detail = kinds.map(kind => `${names[kind]}: ${streams[kind][index].requests ? number(streams[kind][index][tokenMeasure]) : 'no recorded requests'}`).join(' · ');
      const label = `${shortDate(day)} · ${measurement} · ${detail}`;
      svg += `<g class="token-day" tabindex="0" role="img" data-token-day="${index}" aria-label="${escape(label)}"><title>${escape(label)}</title>`;
      kinds.forEach((kind, side) => {
        const entry = streams[kind][index], x = center+(side ? gap/2 : -width-gap/2);
        const height = entry[tokenMeasure]/maximum*(bottom-top);
        if(entry.requests) svg += `<rect class="token-bar ${kind}" x="${x}" y="${bottom-height}" width="${width}" height="${height}" rx="${Math.min(3,width/3)}"/>`;
      });
      if(!kinds.some(kind => streams[kind][index].requests)) svg += `<line class="token-missing" x1="${center-2}" x2="${center+2}" y1="${bottom}" y2="${bottom}"/>`;
      svg += `<rect class="token-day-hit" x="${left+index*step}" y="${top}" width="${step}" height="${bottom-top+6}"/></g>`;
      if(labels.length<=7 || index%5===0 || index===labels.length-1) svg += `<text class="chart-axis" x="${center}" y="230" text-anchor="middle">${escape(shortDate(day))}</text>`;
    });
    $('daily-token-chart').setAttribute('viewBox', `0 0 ${chartWidth} 240`);
    $('daily-token-chart').setAttribute('aria-label', `${measurement} by day for greetings and standard content over ${metrics.period_days} days. Focus or select a day for exact values; the daily table includes input and output.`);
    $('daily-token-chart').innerHTML = svg;
    $('daily-token-tooltip').hidden = true;
    const hasRecords = kinds.some(kind => streams[kind].some(day => day.requests));
    text('daily-token-note', `${hasRecords ? 'Recorded requests only, including skipped attempts.' : 'No recorded greeting or standard-content requests in this period.'} Days without records are marked with a dash. Email replies and other requests are excluded. Dates use ${metrics.reporting_timezone}.`);
    const cell = (entry, field) => entry.requests ? number(entry[field]) : '—';
    $('daily-token-table').innerHTML = `<table><caption>Recorded tokens · input includes cached tokens · — means no recorded requests</caption><thead><tr><th rowspan="2" scope="col">Date</th><th colspan="3" scope="colgroup">Greetings</th><th colspan="3" scope="colgroup">Standard content</th></tr><tr><th scope="col">Input</th><th scope="col">Output</th><th scope="col">Total</th><th scope="col">Input</th><th scope="col">Output</th><th scope="col">Total</th></tr></thead><tbody>${labels.map((day,index)=>`<tr><th scope="row">${escape(day)}</th>${kinds.map(kind=>['input','output','tokens'].map(field=>`<td>${cell(streams[kind][index],field)}</td>`).join('')).join('')}</tr>`).join('')}</tbody></table>`;
  }

  function renderReplyExports() {
    const rows = metrics.reply_exports_by_language || [];
    const total = metrics.reply_exports_total || 0;
    text('reply-export-total', number(total));
    text('reply-export-period', `${metrics.period_days} days`);
    $('reply-export-languages').innerHTML = rows.length ? rows.map((row,index) =>
      `<div class="reply-language-row" role="listitem" style="--share:${ratio(row.count,total)}%;animation-delay:${Math.min(index,10)*35}ms"><span><strong>${escape(row.language)}</strong><small>${escape(row.code || '')}</small></span><b>${number(row.count)}</b></div>`
    ).join('') : '<div class="empty-state">No successful reply exports in this period.</div>';
  }

  function renderSample() {
    const samples = metrics.greeting_samples;
    if(!samples.length) {
      text('sample-text','Your saved greetings will appear here.'); text('sample-language','No samples yet'); text('sample-position','');
      $('sample-link').removeAttribute('href'); text('sample-link','Saved greeting');
      $('next-sample').disabled = true; $('copy-sample').disabled = true; return;
    }
    sampleIndex %= samples.length;
    const sample = samples[sampleIndex];
    text('sample-text',sample.generated_content);
    $('sample-text').lang = sample.language__code || '';
    text('sample-language',sample.language__name || 'Greeting');
    text('sample-position', `${sampleIndex+1} / ${samples.length}`);
    text('sample-link', `Greeting #${sample.id} · ${date(sample.created_at,{month:'short',day:'numeric'})}`);
    $('sample-link').href = contentURL(sample.id);
    $('next-sample').disabled = samples.length < 2; $('copy-sample').disabled = false;
  }

  function render() {
    const m = metrics, u = m.usage;
    document.querySelectorAll('[data-days]').forEach(button=>button.setAttribute('aria-pressed',String(Number(button.dataset.days) === m.period_days)));
    document.querySelectorAll('.period-caption').forEach(item=>item.textContent = `over ${m.period_days} days`);
    text('timezone',m.reporting_timezone);
    text('workspace-today',number(m.content_today));
    text('workspace-library',number(m.content_total));
    text('greeting-today',number(m.greeting_today));
    text('daily-goal-caption', m.greeting_target ? `of ${number(m.greeting_target)} daily target` : 'No daily target set');
    $('goal-mini').style.width = `${m.greeting_target_progress}%`;
    text('acceptance',percent(m.greeting_success_rate));
    $('acceptance').title = 'Saved greetings / (saved + skipped) for runs created in the selected period.';
    text('skip-count',`${number(m.greeting_skipped)} skipped`);
    text('duplicate-count',number(m.greeting_duplicates)); text('invalid-count',number(m.greeting_invalid));
    $('skip-count').title = `${number(m.greeting_duplicates)} duplicates · ${number(m.greeting_invalid)} failed attempts. Details are in the generation logs.`;
    text('token-total',compact(u.tokens)); $('token-total').title = `${number(u.tokens)} tokens`;
    text('request-count',`${number(u.requests)} requests`);
    text('estimated-cost', u.estimated_cost == null ? '—' : new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',minimumFractionDigits:4,maximumFractionDigits:4}).format(u.estimated_cost));
    $('estimated-cost').title = u.unpriced_requests ? 'Estimate unavailable: some recorded models have no configured price.' : 'Estimated from recorded input, cached input and output tokens at Standard pricing. Excludes unrecorded usage and account adjustments.';
    text('library-total',number(m.content_total));
    text('goal-percent',m.greeting_target ? `${m.greeting_target_progress}%` : '—');
    $('goal-progress').style.width = `${m.greeting_target_progress}%`;
    text('goal-numbers',m.greeting_target ? `${number(m.greeting_today)} / ${number(m.greeting_target)} greetings` : `${number(m.greeting_today)} greetings today`);
    text('schedule-badge',m.greeting_schedule_enabled ? 'Daily schedule on' : 'Schedule off');
    const latest = m.latest_greeting;
    $('latest-link').hidden = !latest;
    $('latest-status').className = `status-pill ${status(latest?.status)}`;
    text('latest-status',latest ? latest.status : 'No runs');
    text('latest-result',latest ? `${number(latest.generated_count)} saved · ${number(latest.skipped_count)} skipped · ${percent(latest.acceptance)} accepted` : 'Create a job to start your first run.');
    if(latest) $('latest-link').href = jobURL(latest.id);
    text('active-jobs',`${m.running_jobs} active`);
    text('queue-status',`${number(m.pending_jobs)} pending · ${number(m.total_jobs)} runs all time`);
    $('jobs-body').innerHTML = m.recent_jobs.length ? m.recent_jobs.map(job=>`<tr><td><a class="run-cell" href="${jobURL(job.id)}"><span class="run-icon">${icon(icons[job.generation_type] || 'jobs')}</span><span><strong>${escape(names[job.generation_type] || job.generation_type)}</strong><small>RUN #${Number(job.id)}</small></span></a></td><td><span class="status-pill ${status(job.status)}">${escape(job.status)}</span></td><td>${number(job.generated_count)} <span style="color:var(--muted)">/ ${number(job.count)}</span><div class="mini-progress"><span style="width:${ratio(job.generated_count,job.count)}%"></span></div></td><td class="${job.skipped_count ? 'skip-warning' : ''}">${number(job.skipped_count)}</td><td>${escape(date(job.created_at,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}))}</td></tr>`).join('') : '<tr><td colspan="5" class="empty-state">No generation runs yet. Create a job to get started.</td></tr>';
    text('usage-total',compact(u.tokens)); text('input-tokens',compact(u.input)); text('output-tokens',compact(u.output));
    $('token-split').innerHTML = `<span style="width:${ratio(u.input,u.tokens)}%"></span><span style="width:${ratio(u.output,u.tokens)}%"></span>`;
    $('usage-types').innerHTML = u.by_type.length ? [...u.by_type].sort((a,b)=>b.tokens-a.tokens).map(item=>`<div class="usage-type"><div><span>${escape(names[item.type] || item.type)} <small>${number(item.requests)} calls</small></span><b>${compact(item.tokens)}</b></div><div class="usage-type-track"><span style="width:${ratio(item.tokens,u.tokens)}%"></span></div></div>`).join('') : '<div class="empty-state">No recorded usage in this period.</div>';
    let usageNote = u.first_seen ? `Records shown from ${date(u.first_seen,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})} (${m.reporting_timezone}). ` : 'Usage appears after generation. ';
    usageNote += u.unpriced_requests ? 'Cost unavailable for some models. ' : 'Estimate uses Standard pricing. ';
    usageNote += 'Not your account invoice.';
    if(u.cached) usageNote += ` ${number(u.cached)} cached input tokens included.`;
    text('usage-note',usageNote);
    text('attention-count',`${m.attention_total} issues`);
    text('delivery-success',percent(m.delivery_success_rate)); text('delivery-pending',number(m.delivery_pending)); text('greeting-clients',number(m.recipient_counts.greeting));
    const alerts = [...m.recent_failed_jobs.map(job=>`<div class="alert-item"><span>Failed ${escape(names[job.generation_type] || 'generation')} #${Number(job.id)}</span><a href="${jobURL(job.id)}">Review ↗</a></div>`), ...m.recent_failed_deliveries.map(item=>`<div class="alert-item"><span>Delivery #${Number(item.id)} · ${escape(item.client__name)}</span><a href="/admin/contents/contentdelivery/${Number(item.id)}/change/">Review ↗</a></div>`)];
    $('alerts').innerHTML = alerts.length ? alerts.join('') : `<div class="alerts-clear">${icon('check')}<span>No failed jobs or deliveries in this period.</span></div>`;
    text('model-name',m.model_name);
    text('updated-time',`Snapshot ${date(m.updated_at,{hour:'2-digit',minute:'2-digit',hour12:false})} ${m.reporting_timezone} · Refreshes every minute`);
    renderChart(); renderDailyTokens(); renderReplyExports(); renderSample();
  }

  async function refresh(days = metrics.period_days) {
    if(refreshing) return;
    refreshing = true;
    // Independent request: a provider outage cannot delay local production metrics.
    refreshAccountUsage(days);
    $('refresh').disabled = true;
    $('refresh').setAttribute('aria-busy','true'); text('refresh-label','Refreshing');
    document.querySelectorAll('[data-days]').forEach(button=>button.disabled = true);
    text('sync-text','Refreshing…');
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),10000);
    try {
      const response = await fetch(`${document.body.dataset.metricsUrl}?days=${days}`,{credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{Accept:'application/json'}});
      if(!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error('Session or network unavailable');
      const fresh = await response.json();
      if(!Array.isArray(fresh.daily_counts) || !fresh.usage) throw new Error('Invalid metrics');
      metrics = fresh; render();
      $('refresh-error').hidden = true; $('sync-status').classList.remove('stale'); text('sync-text','Snapshot updated');
      const url = new URL(window.location.href); url.searchParams.set('days',String(metrics.period_days)); history.replaceState(null,'',url);
    } catch(error) {
      text('sync-text','Update unavailable'); $('sync-status').classList.add('stale');
      text('refresh-error','Could not refresh. The last successful snapshot is still shown. Check your connection or sign in again, then refresh.'); $('refresh-error').hidden = false;
      if(days !== metrics.period_days) refreshAccountUsage(metrics.period_days);
    } finally {
      clearTimeout(timer); refreshing = false; $('refresh').disabled = false;
      $('refresh').setAttribute('aria-busy','false'); text('refresh-label','Refresh');
      document.querySelectorAll('[data-days]').forEach(button=>button.disabled = false);
    }
  }

  $('refresh').addEventListener('click',()=>refresh());
  document.querySelectorAll('[data-days]').forEach(button=>button.addEventListener('click',()=>refresh(Number(button.dataset.days))));
  document.querySelectorAll('[data-series]').forEach(button=>button.addEventListener('click',()=>{series=button.dataset.series;renderChart();}));
  document.querySelectorAll('[data-token-measure]').forEach(button=>button.addEventListener('click',()=>{tokenMeasure=button.dataset.tokenMeasure;renderDailyTokens();}));
  $('next-sample').addEventListener('click',()=>{sampleIndex++;renderSample();});
  $('copy-sample').addEventListener('click',async()=>{
    try {await navigator.clipboard.writeText(metrics.greeting_samples[sampleIndex].generated_content);text('copy-status','Greeting copied.');$('copy-sample').innerHTML=icon('check')+'<span>Copied</span>';setTimeout(()=>$('copy-sample').innerHTML=icon('copy')+'<span>Copy</span>',1600);}
    catch(error){text('copy-status','Copy unavailable. Select the greeting text to copy it manually.');text('sample-position','Select text to copy');}
  });
  const showTip = target => {
    const bar = target.closest('[data-index]'); if(!bar) return;
    text('chart-tooltip',bar.getAttribute('aria-label')); $('chart-tooltip').hidden=false;
  };
  $('production-chart').addEventListener('pointerover',event=>showTip(event.target));
  $('production-chart').addEventListener('focusin',event=>showTip(event.target));
  $('production-chart').addEventListener('pointerleave',()=>$('chart-tooltip').hidden=true);
  $('production-chart').addEventListener('focusout',()=>$('chart-tooltip').hidden=true);
  const showTokenTip = target => {
    const day = target.closest('[data-token-day]'); if(!day) return;
    $('daily-token-chart').querySelectorAll('.selected').forEach(item=>item.classList.remove('selected'));
    day.classList.add('selected'); text('daily-token-tooltip',day.getAttribute('aria-label')); $('daily-token-tooltip').hidden=false;
  };
  ['pointerover','focusin','click'].forEach(event=>$('daily-token-chart').addEventListener(event,e=>showTokenTip(e.target)));
  const hideTokenTip = () => { $('daily-token-tooltip').hidden=true; $('daily-token-chart').querySelectorAll('.selected').forEach(item=>item.classList.remove('selected')); };
  ['pointerleave','focusout'].forEach(event=>$('daily-token-chart').addEventListener(event,hideTokenTip));
  document.addEventListener('keydown',event=>{if(event.key==='Escape') hideTokenTip();});
  $('theme-select').value=document.documentElement.dataset.theme || 'auto';
  $('theme-select').addEventListener('change',event=>{document.documentElement.dataset.theme=event.target.value;try{localStorage.setItem('theme',event.target.value);}catch(error){/* Theme still applies for this page. */}});
  new MutationObserver(()=>$('theme-select').value=document.documentElement.dataset.theme || 'auto').observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  const mobile = window.matchMedia('(max-width:820px)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  document.querySelectorAll('details').forEach(details => details.addEventListener('toggle', () => {
    if (!details.open || reducedMotion.matches || !Element.prototype.animate) return;
    [...details.children].filter(child => child.tagName !== 'SUMMARY').forEach((content, index) => {
      content.animate(
        [{opacity:0,transform:'translateY(12px) scale(.99)'},{opacity:1,transform:'translateY(0) scale(1)'}],
        {duration:340,delay:index*28,easing:'cubic-bezier(.16,1,.3,1)',fill:'both'}
      );
    });
  }));
  function syncMenu(){ $('sidebar').inert = mobile.matches && !$('sidebar').classList.contains('open'); }
  function closeMenu(){ $('sidebar').classList.remove('open');$('nav-overlay').hidden=true;$('menu-toggle').setAttribute('aria-expanded','false');syncMenu(); }
  mobile.addEventListener('change',closeMenu);syncMenu();
  $('menu-toggle').addEventListener('click',()=>{const open=$('sidebar').classList.toggle('open');$('nav-overlay').hidden=!open;$('menu-toggle').setAttribute('aria-expanded',String(open));syncMenu();if(open&&!reducedMotion.matches&&Element.prototype.animate)$('sidebar').querySelectorAll('.nav-link').forEach((link,index)=>link.animate([{opacity:0,transform:'translateX(-10px)'},{opacity:1,transform:'translateX(0)'}],{duration:260,delay:Math.min(index*22,220),easing:'cubic-bezier(.16,1,.3,1)'}));});
  $('nav-overlay').addEventListener('click',closeMenu);
  document.addEventListener('keydown',event=>{if(event.key==='Escape'){closeMenu();$('chart-tooltip').hidden=true;}});
  setInterval(()=>{if(!document.hidden) refresh();},60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden && Date.now()-new Date(metrics.updated_at).getTime()>60000) refresh();});
  let chartWidth = 0;
  new ResizeObserver(entries=>{const width = entries[0].contentRect.width;if(width !== chartWidth){chartWidth=width;renderChart();}}).observe($('chart-container'));
  let tokenChartWidth = 0;
  new ResizeObserver(entries=>{const width=entries[0].contentRect.width;if(width!==tokenChartWidth){tokenChartWidth=width;renderDailyTokens();}}).observe($('daily-token-container'));
  render();
  refreshAccountUsage();
})();

(() => {
  'use strict';
  const body = document.getElementById('live-runs-body');
  if (!body) return;
  const state = document.getElementById('live-runs-status');
  const count = document.getElementById('live-runs-count');
  const names = {greeting:'Greetings', email_reply:'Email replies', standard:'Standard content', warmup_template:'Email templates'};
  let timer, busy = false, failures = 0, stopped = false, previous = '';
  const node = (tag, value, className) => {
    const element = document.createElement(tag);
    if (value !== undefined) element.textContent = value;
    if (className) element.className = className;
    return element;
  };
  const number = value => new Intl.NumberFormat('en-US').format(value);
  async function poll() {
    clearTimeout(timer);
    if (busy || stopped || document.hidden) return;
    busy = true;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(document.body.dataset.liveJobsUrl, {credentials:'same-origin', cache:'no-store', signal:controller.signal});
      if (response.redirected || response.status === 403 || response.status === 401) { stopped = true; throw new Error('session'); }
      if (!response.ok) throw new Error('network');
      const data = await response.json();
      const signature = JSON.stringify(data);
      if (signature !== previous) {
        const fragment = document.createDocumentFragment();
        for (const job of data.jobs) {
          let card = body.querySelector(`[data-run-id="${Number(job.id)}"]`);
          if (card) {
            card.querySelector('.live-count strong').textContent = number(job.generated_count);
            card.querySelector('.live-count small').textContent = `of ${number(job.count)} saved`;
            card.querySelector('.badge').textContent = job.status === 'running' ? 'Running' : 'Pending';
            const bar = card.querySelector('progress');
            bar.max = Math.max(1, job.count); bar.value = job.generated_count;
            card.querySelector('p').textContent = `${number(Math.max(0,job.count-job.generated_count))} remaining · ${number(job.skipped_count)} skipped`;
            continue;
          }
          card = node('article', undefined, 'live-run');
          card.dataset.runId = String(job.id);
          const header = node('header');
          const link = node('a', `${names[job.generation_type] || 'Generation'} #${job.id}`);
          link.href = `/admin/contents/generationjob/${Number(job.id)}/change/`;
          header.append(link, node('span', job.status === 'running' ? 'Running' : 'Pending', 'badge neutral'));
          const summary = node('div', undefined, 'live-count');
          summary.append(node('strong', number(job.generated_count)), node('small', `of ${number(job.count)} saved`));
          const progress = node('progress');
          progress.max = Math.max(1, job.count); progress.value = job.generated_count;
          progress.setAttribute('aria-label', `Run ${job.id} saved outputs`);
          card.append(header, summary, progress, node('p', `${number(Math.max(0,job.count-job.generated_count))} remaining · ${number(job.skipped_count)} skipped`));
          fragment.append(card);
        }
        if (!data.jobs.length) fragment.append(node('p', 'No active runs. Start a generation above when you’re ready.', 'empty-state'));
        const keep = new Set(data.jobs.map(job => String(job.id)));
        body.querySelectorAll('.live-run').forEach(card => { if (!keep.has(card.dataset.runId)) card.remove(); });
        body.querySelectorAll('.empty-state').forEach(element => element.remove());
        body.append(fragment);
        previous = signature;
      }
      count.textContent = `${data.total} active or pending · Showing ${data.jobs.length} · Updates every 5 seconds`;
      state.textContent = 'Live · ' + new Date().toLocaleTimeString();
      failures = 0;
    } catch (_) {
      failures++;
      state.textContent = stopped ? 'Sign in to reconnect' : 'Reconnecting…';
      count.textContent = 'Updates paused. Last received progress is shown.';
    } finally {
      clearTimeout(deadline); busy = false;
      if (!document.hidden && !stopped) timer = setTimeout(poll, Math.min(30000,5000 * 2 ** Math.min(failures,3)));
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(timer); else poll(); });
  window.addEventListener('pagehide', () => { stopped = true; clearTimeout(timer); });
  window.addEventListener('pageshow', event => { if (event.persisted) { stopped = false; poll(); } });
  poll();
})();

// Keyboard-first navigation, using the links already available in this workspace.
(() => {
  'use strict';
  const dialog = document.getElementById('command-dialog');
  const input = document.getElementById('command-search');
  const results = document.getElementById('command-results');
  if (!dialog || !input || !results) return;
  const seen = new Set();
  const links = [...document.querySelectorAll('.nav-link, .studio-launcher a')].filter(link => {
    if (seen.has(link.href)) return false;
    seen.add(link.href); return true;
  }).map(link => ({href:link.href, label:(link.href.includes('/add/?') ? 'Create · ' : '') + (link.querySelector('strong') || link).textContent.replace('STUDIO','').trim()}));
  const render = () => {
    const query = input.value.trim().toLowerCase();
    const matching = links.filter(link => link.label.toLowerCase().includes(query));
    results.replaceChildren(...matching.map(link => {
      const a = document.createElement('a'); a.href = link.href; a.textContent = link.label;
      return a;
    }));
    document.getElementById('command-empty').hidden = matching.length !== 0;
  };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let closing = false;
  const close = async () => {
    if (closing || !dialog.open) return;
    closing = true;
    if (!reducedMotion.matches && dialog.animate) {
      try { await dialog.animate([{opacity:1,transform:'translateY(0) scale(1)'},{opacity:0,transform:'translateY(8px) scale(.98)'}], {duration:140,easing:'ease-in'}).finished; } catch (_) {}
    }
    dialog.close(); closing = false;
  };
  const open = () => {
    if (dialog.open) return;
    input.value = ''; render(); dialog.showModal(); input.focus();
    if (!reducedMotion.matches && dialog.animate) dialog.animate([{opacity:0,transform:'translateY(16px) scale(.97)'},{opacity:1,transform:'translateY(0) scale(1)'}],{duration:260,easing:'cubic-bezier(.16,1,.3,1)'});
  };
  dialog.addEventListener('cancel',event=>{ event.preventDefault(); close(); });
  document.getElementById('command-open').addEventListener('click',open);
  document.getElementById('command-close').addEventListener('click',close);
  input.addEventListener('input',render);
  input.addEventListener('keydown',event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); results.querySelector('a')?.focus(); }
    if (event.key === 'Enter' && results.children.length === 1) results.firstElementChild.click();
  });
  dialog.addEventListener('click',event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
  });
  document.addEventListener('keydown',event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); open(); }
  });
  document.querySelector('.command-trigger kbd').textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
})();

// Animate presentation only: counters always display their actual latest value.
(() => {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const animations = new Set();
  const animate = (element, frames, options) => {
    if (reduced.matches || document.hidden || !element.animate) return;
    const animation = element.animate(frames, options);
    animations.add(animation);
    animation.finished.catch(()=>{}).finally(()=>animations.delete(animation));
  };
  reduced.addEventListener('change',()=>{ if (reduced.matches) animations.forEach(animation=>animation.cancel()); });
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) animations.forEach(animation=>animation.cancel()); });
  const observer = new IntersectionObserver(entries => {
    let stagger = 0;
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      observer.unobserve(entry.target);
      animate(entry.target, [{opacity:0,transform:'translateY(14px)'},{opacity:1,transform:'translateY(0)'}],{duration:520,delay:Math.min(stagger++ * 45,180),easing:'cubic-bezier(.16,1,.3,1)',fill:'backwards'});
    });
  }, {threshold:0.08});
  document.querySelectorAll('.studio-launcher a,.metric,.panel,.greeting-panel').forEach(element=>observer.observe(element));
  document.querySelectorAll('.metric-number').forEach(element=>{
    let previous = element.textContent;
    new MutationObserver(()=>{
      if (previous === element.textContent) return;
      previous = element.textContent;
      animate(element,[{opacity:.45,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],{duration:300,easing:'ease-out'});
    }).observe(element,{childList:true,characterData:true,subtree:true});
  });
  const live = document.getElementById('live-runs-body');
  if (live) new MutationObserver(()=>{
    live.querySelectorAll('.live-count strong').forEach(element=>animate(element,[{opacity:.5},{opacity:1}],{duration:350}));
  }).observe(live,{childList:true});
})();
