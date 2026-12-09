let ZONES = [], HEALTH = null;
const sections = {
  zones: { title: 'Domains', cmd: 'zones' }, workers: { title: 'Workers', cmd: 'workers' }, pages: { title: 'Pages projects', cmd: 'pages' },
  kv: { title: 'KV namespaces', cmd: 'kv' }, d1: { title: 'D1 databases', cmd: 'd1' }, r2: { title: 'R2 buckets', cmd: 'r2' }, ops: { title: 'Recent operations (this machine)', cmd: 'ops' },
};
$('#app').innerHTML = `
<h1>Cloudflare Dashboard</h1><p class="sub">Account: <b id="acc">${esc(INIT.account.name)}</b> <span class="dim mono">${esc(INIT.account.id)}</span></p>
<div class="bar"><button class="secondary" data-act="refreshAll">Refresh all</button><span class="dim" id="auto"></span></div>
<section id="health"><header><h2>Account Health</h2><button class="secondary" data-act="health">Analyze all zones</button></header><div id="hbody" class="dim">Press “Analyze all zones” to read every zone's SSL/TLS and security settings.</div></section>
<div class="grid" id="stats"></div><br>
${Object.entries(sections).map(([k, s]) => `<section id="sec-${k}"><header><h2>${s.title}</h2><button class="secondary" data-act="refresh" data-k="${k}">Refresh</button></header><div class="body dim">Loading…</div></section>`).join('')}`;

const STAT = {};
function stat(k, label, n) { STAT[k] = [label, n]; $('#stats').innerHTML = Object.entries(STAT).map(([, [l, v]]) => `<div class="stat"><b>${v}</b><span>${esc(l)}</span></div>`).join(''); }
const tbl = (head, rows) => rows.length ? `<div class="scroll"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.join('')}</table></div>` : '<span class="dim">None found.</span>';
const R = {
  zones: d => { ZONES = d; const act = d.filter(z => z.status === 'active').length; stat('zones', 'Domains', d.length); stat('active', 'Active', act); stat('inactive', 'Pending / paused', d.filter(z => z.status !== 'active' || z.paused).length);
    return tbl(['Domain', 'Status', 'Plan', 'Nameservers', ''], d.map(z => `<tr><td><b>${esc(z.name)}</b></td><td>${statusTag(z.status)} ${z.paused ? '<span class="tag bad">paused</span>' : ''}</td><td>${esc(z.plan || '')}</td><td class="mono">${esc((z.ns || []).join(', '))}</td><td><button class="link" data-act="go" data-c="cloudflareTools.openDns" data-id="${z.id}">DNS</button><button class="link" data-act="go" data-c="cloudflareTools.openSsl" data-id="${z.id}">SSL/TLS</button><button class="link" data-act="go" data-c="cloudflareTools.openCache" data-id="${z.id}">Cache</button><button class="link" data-act="go" data-c="cloudflareTools.openSecurity" data-id="${z.id}">Security</button></td></tr>`)); },
  workers: d => { stat('workers', 'Workers', d.length); return tbl(['Name', 'Last modified', 'Created'], d.map(w => `<tr><td class="mono">${esc(w.name)}</td><td>${fmtDate(w.modified)}</td><td>${fmtDate(w.created)}</td></tr>`)); },
  pages: d => { stat('pages', 'Pages projects', d.length); return tbl(['Project', 'Domains', 'Latest deployment', ''], d.map(p => `<tr><td class="mono">${esc(p.name)}</td><td>${esc((p.domains || []).join(', '))}</td><td>${p.status ? statusTag(p.status) : '—'} ${esc(p.latest || '')} <span class="dim">${fmtDate(p.modified)}</span></td><td><button class="link" data-act="go" data-c="cloudflareTools.openPages" data-id="${esc(p.name)}">Open</button></td></tr>`)); },
  kv: d => { stat('kv', 'KV namespaces', d.length); return tbl(['Title', 'ID', ''], d.map(n => `<tr><td>${esc(n.title)}</td><td class="mono">${n.id}</td><td><button class="link" data-act="go" data-c="cloudflareTools.openKv" data-id="${n.id}">Browse</button></td></tr>`)); },
  d1: d => { stat('d1', 'D1 databases', d.length); return tbl(['Name', 'ID', 'Created', ''], d.map(x => `<tr><td>${esc(x.name)}</td><td class="mono">${x.id}</td><td>${fmtDate(x.created)}</td><td><button class="link" data-act="go" data-c="cloudflareTools.openD1" data-id="${x.id}">SQL editor</button></td></tr>`)); },
  r2: d => { stat('r2', 'R2 buckets', d.length); return tbl(['Bucket', 'Location', 'Created'], d.map(b => `<tr><td class="mono">${esc(b.name)}</td><td>${esc(b.location || '')}</td><td>${fmtDate(b.created)}</td></tr>`)); },
  ops: d => tbl(['Time', 'Action', 'Target', 'Result'], d.map(o => `<tr><td>${fmtDate(o.t)}</td><td>${esc(o.action)}</td><td class="mono">${esc(o.target)}</td><td>${o.ok ? '<span class="tag ok">ok</span>' : '<span class="tag bad">failed</span>'} <span class="dim">${esc(o.detail || '')}</span></td></tr>`)),
};
async function refresh(k) {
  const body = $(`#sec-${k} .body`); body.className = 'body dim'; 
  try { body.innerHTML = R[k](await rpc(sections[k].cmd)); body.className = 'body'; }
  catch (e) { body.innerHTML = `<span class="err">${esc(e.message)}</span><div class="dim">The token may lack permission for this product.</div>`; }
}
A.refresh = el => refresh(el.dataset.k);
A.refreshAll = () => Promise.all(Object.keys(sections).map(refresh));
A.go = el => rpc('open', { cmd: el.dataset.c, id: el.dataset.id });
A.health = async () => {
  $('#hbody').textContent = 'Analyzing…';
  const res = await rpc('analyzeAll');
  let issues = 0, recs = 0;
  res.forEach(r => r.findings.forEach(f => { if (f.level === 'issue') issues++; else if (f.level === 'recommendation') recs++; }));
  const score = Math.max(0, 100 - issues * 12 - recs * 3);
  $('#hbody').className = '';
  $('#hbody').innerHTML = `<div class="health"><div class="dial">${score}</div><div><b>${issues}</b> confirmed issue(s) · <b>${recs}</b> recommendation(s) across ${res.length} zone(s)<div class="dim">Score = 100 − 12 per confirmed issue − 3 per recommendation. A recommendation is not a vulnerability.</div></div></div><br>` +
    res.filter(r => r.error || r.findings.some(f => f.level !== 'ok')).map(r => `<div><b>${esc(r.name)}</b>${r.error ? `<div class="err">${esc(r.error)}</div>` : findingsHtml(r.findings.filter(f => f.level !== 'ok'))}</div><br>`).join('');
};
A.refreshAll();
if (INIT.refresh > 0) { $('#auto').textContent = `Auto-refresh every ${INIT.refresh}s`; setInterval(() => A.refreshAll(), INIT.refresh * 1000); }
