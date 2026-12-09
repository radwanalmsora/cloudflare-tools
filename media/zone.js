const Z = INIT.zone, K = INIT.kind;
const TITLES = { ssl: 'SSL/TLS', cache: 'Cache & Performance', security: 'Security' };
$('#app').innerHTML = `<h1>${TITLES[K]} · ${esc(Z.name)}</h1><p class="sub">Changes are sent to Cloudflare immediately when you pick a value.</p><div id="body"><p class="dim">Loading…</p></div>`;
const sec = (id, title, inner = '') => `<section id="${id}"><header><h2>${title}</h2></header>${inner}</section>`;

async function load() {
  const d = await rpc('load'); const b = $('#body');
  if (K === 'ssl') {
    const h = d.settings.security_header?.strict_transport_security || {};
    b.innerHTML = sec('s-set', 'Settings') + sec('s-diag', 'SSL/TLS Security Report', `<div class="mono">Domain: ${esc(Z.name)}<br>Encryption Mode: ${esc(d.settings.ssl ?? 'n/a')}<br>HTTPS Redirect: ${d.settings.always_use_https === 'on' ? 'Enabled' : 'Disabled'}<br>HSTS: ${h.enabled ? 'Enabled' : 'Disabled'}</div><br>${findingsHtml(d.findings)}`)
      + sec('s-hsts', 'HSTS', `<div class="fields"><label><input type="checkbox" id="h-en" ${h.enabled ? 'checked' : ''}> Enable HSTS</label>
        <label>Max-Age (seconds)</label><input type="number" id="h-age" value="${h.max_age ?? 15552000}">
        <label><input type="checkbox" id="h-sub" ${h.include_subdomains ? 'checked' : ''}> Include subdomains</label>
        <label><input type="checkbox" id="h-pre" ${h.preload ? 'checked' : ''}> Preload</label>
        <label><input type="checkbox" id="h-ns" ${h.nosniff ? 'checked' : ''}> No-Sniff header</label></div><div class="row end"><button data-act="hsts">Review & apply</button></div>`)
      + sec('s-certs', 'Edge certificates', certsHtml(d.packs, d.packsError))
      + sec('s-probe', 'Live TLS probe', `<p class="dim">Connects to port 443 from this machine and reads the certificate that is actually served.</p><div class="bar"><input id="host" value="${esc(Z.name)}" style="min-width:260px"><button data-act="probe">Probe</button></div><div id="probe"></div>`);
    settingsTable($('#s-set'), INIT.defs, d.settings, 'setSetting');
    $('#s-set').insertAdjacentHTML('afterbegin', '<header><h2>Settings</h2></header>');
  } else if (K === 'cache') {
    b.innerHTML = sec('c-purge', 'Purge cache', `<div class="bar"><select id="pm"><option value="everything">Purge everything</option><option value="urls">By URL</option><option value="hosts">By hostname</option><option value="prefixes">By prefix</option><option value="tags">By cache tag</option></select><button class="danger" data-act="purge">Purge…</button></div><textarea id="pv" placeholder="One value per line (URLs: https://example.com/a.css). Not needed for “everything”."></textarea><p class="dim">Purge by hostname / prefix / tag availability depends on your plan; Cloudflare returns an error if unsupported.</p>`)
      + sec('c-set', 'Settings') + sec('c-insp', 'Cache Inspector', `<div class="bar"><input id="iu" value="https://${esc(Z.name)}" style="min-width:320px"><button data-act="inspect">Inspect</button></div><div id="ires"></div>`);
    settingsTable($('#c-set'), INIT.defs, d.settings, 'setSetting');
    $('#c-set').insertAdjacentHTML('afterbegin', '<header><h2>Settings</h2></header>');
  } else {
    b.innerHTML = sec('x-an', 'Security Analyzer', `<p class="dim">“Confirmed issue” = a factual misconfiguration. “Recommendation” = a setting worth reviewing, not necessarily a vulnerability.</p>${findingsHtml(d.findings)}`)
      + sec('x-set', 'Settings') + sec('x-bot', 'Bot Fight Mode', d.botError ? `<p class="dim">Not available: ${esc(d.botError)}</p>` : `<label><input type="checkbox" data-chg="bot" ${d.bot?.fight_mode ? 'checked' : ''}> Bot Fight Mode enabled</label>`)
      + sec('x-ip', 'IP Access Rules', ipHtml(d));
    settingsTable($('#x-set'), INIT.defs, d.settings, 'setSetting');
    $('#x-set').insertAdjacentHTML('afterbegin', '<header><h2>Settings</h2></header>');
  }
}
function certsHtml(packs, err) {
  if (err) return `<p class="dim">Not available: ${esc(err)}</p>`;
  if (!packs.length) return '<p class="dim">No certificate packs returned.</p>';
  return `<table><tr><th>Type</th><th>Hosts</th><th>Status</th><th>CA</th><th>Expires</th></tr>${packs.map(p => { const exp = (p.certificates || []).map(c => c.expires_on).filter(Boolean).sort()[0]; return `<tr><td>${esc(p.type)}</td><td class="mono">${esc((p.hosts || []).join(', '))}</td><td>${statusTag(p.status)}</td><td>${esc(p.certificate_authority || '')}</td><td>${exp ? fmtDate(exp) : '<span class="dim">not reported</span>'}</td></tr>`; }).join('')}</table>`;
}
function ipHtml(d) {
  if (d.ipError) return `<p class="dim">Not available: ${esc(d.ipError)}</p>`;
  return `<div class="bar"><button data-act="ipadd">Add rule</button><button class="secondary" data-act="ipimp">Import list…</button><button class="secondary" data-act="ipexp">Export JSON</button></div>
  <table><tr><th>Action</th><th>Target</th><th>Value</th><th>Notes</th><th></th></tr>${d.ip.map(r => `<tr><td><span class="tag">${esc(r.mode)}</span></td><td>${esc(r.configuration.target)}</td><td class="mono">${esc(r.configuration.value)}</td><td>${esc(r.notes || '')}</td><td><button class="link err" data-act="iprm" data-id="${r.id}" data-l="${esc(r.configuration.value)}">Remove</button></td></tr>`).join('') || '<tr><td colspan="5" class="dim">No rules.</td></tr>'}</table>`;
}
A.hsts = async () => { const r = await rpc('setHsts', { enabled: $('#h-en').checked, max_age: Number($('#h-age').value), include_subdomains: $('#h-sub').checked, preload: $('#h-pre').checked, nosniff: $('#h-ns').checked }); if (r.ok) { toast('HSTS updated'); load(); } };
A.probe = async () => { $('#probe').textContent = 'Connecting…'; try { const p = await rpc('probe', { host: $('#host').value }); $('#probe').innerHTML = `<pre>Host:      ${esc(p.host)}\nProtocol:  ${esc(p.protocol)}\nTrusted:   ${p.authorized ? 'yes' : 'NO — ' + esc(p.authError)}\nSubject:   ${esc(p.subject)}\nIssuer:    ${esc(p.issuer)}\nValid:     ${esc(p.validFrom)}  →  ${esc(p.validTo)}\nExpires in: ${p.daysLeft} day(s)${p.daysLeft < 15 ? '   ← renew soon' : ''}</pre>`; } catch (e) { $('#probe').innerHTML = `<p class="err">${esc(e.message)}</p>`; } };
A.purge = async () => { const mode = $('#pm').value; const values = $('#pv').value.split(/\r?\n/).map(s => s.trim()).filter(Boolean); const r = await rpc('purge', { mode, values }); if (r.ok) toast('Purge requested'); };
A.inspect = async () => { $('#ires').textContent = 'Requesting…'; try { const r = await rpc('inspect', { url: $('#iu').value }); $('#ires').innerHTML = `<pre>URL: ${esc(r.url)}\n\nHTTP Status: ${r.status}   (${r.ms} ms)\nCache Status: ${esc(r.cacheStatus ?? 'n/a (header absent)')}\nContent-Type: ${esc(r.contentType ?? '')}\nServer: ${esc(r.server ?? '')}\nAge: ${esc(r.age ?? '')}\nCache-Control: ${esc(r.cacheControl ?? '')}\nCF-Ray: ${esc(r.cfRay ?? '')}\n\nPerformance:\n  Served by Cloudflare: ${r.viaCloudflare ? 'yes' : 'no'}\n  HTTPS: ${r.https ? 'active' : 'not used'}\n  Cache: ${r.cacheStatus === 'HIT' ? 'HIT' : r.cacheStatus ?? 'unknown'}</pre><p class="dim">Read from the live HTTP response headers, not from the Cloudflare API.</p>`; } catch (e) { $('#ires').innerHTML = `<p class="err">${esc(e.message)}</p>`; } };
A.bot = async el => { await rpc('setBot', { fight_mode: el.checked }); toast('Bot Fight Mode ' + (el.checked ? 'on' : 'off')); };
A.ipadd = async () => { const v = await form('Add IP access rule', [{ name: 'mode', label: 'Action', type: 'select', options: ['block', 'challenge', 'managed_challenge', 'js_challenge', 'whitelist'] }, { name: 'target', label: 'Target type', type: 'select', options: ['ip', 'ip_range', 'asn', 'country'] }, { name: 'value', label: 'Value', type: 'text', required: true, hint: 'e.g. 203.0.113.7 · 203.0.113.0/24 · AS13335 · US' }, { name: 'notes', label: 'Notes', type: 'text' }], {}, 'Review…'); if (!v) return; const r = await rpc('addIp', v); if (r.ok) { toast('Rule added'); load(); } };
A.iprm = async el => { const r = await rpc('removeIp', { id: el.dataset.id, label: el.dataset.l }); if (r.ok) { toast('Rule removed'); load(); } };
A.ipexp = () => rpc('exportIps');
A.ipimp = async () => { const v = await form('Import IP list', [{ name: 'mode', label: 'Default action for entries without one', type: 'select', options: ['block', 'challenge', 'managed_challenge', 'whitelist'] }], {}, 'Choose file…'); if (!v) return; const r = await rpc('importIps', v); if (r.cancelled) return; toast(`Added ${r.added}` + (r.failed.length ? `, ${r.failed.length} failed: ${r.failed[0]}` : ''), r.failed.length > 0); load(); };
guard(load);
