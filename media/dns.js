const Z = INIT.zone; let RECS = [];
const FIELDS = [
  { name: 'type', label: 'Type', type: 'select', options: INIT.types },
  { name: 'name', label: 'Name', type: 'text', required: true, hint: '@ for the root, or a subdomain label / full hostname' },
  { name: 'content', label: 'Content', type: 'text', hint: 'IPv4/IPv6, target hostname, TXT value… (leave empty for SRV/CAA and use Data)' },
  { name: 'ttl', label: 'TTL (seconds, 1 = Auto)', type: 'number', value: 1 },
  { name: 'proxied', label: 'Proxied through Cloudflare (A / AAAA / CNAME only)', type: 'checkbox' },
  { name: 'priority', label: 'Priority (MX)', type: 'number' },
  { name: 'data', label: 'Data JSON (SRV / CAA only)', type: 'textarea', placeholder: '{"priority":10,"weight":5,"port":443,"target":"host.example.com"}' },
  { name: 'comment', label: 'Comment', type: 'text' },
];
$('#app').innerHTML = `
<h1>DNS · ${esc(Z.name)}</h1><p class="sub">Every change is previewed before it is sent to Cloudflare.</p>
<div class="bar">
  <input id="q" type="search" placeholder="Search name or content…" style="min-width:240px">
  <select id="tf"><option value="">All types</option>${INIT.types.map(t => `<option>${t}</option>`).join('')}</select>
  <span class="grow"></span>
  <button data-act="add">Add record</button>
  <button class="secondary" data-act="validate">Validate</button>
  <button class="secondary" data-act="import">Import…</button>
  <button class="secondary" data-act="export" data-f="csv">Export CSV</button>
  <button class="secondary" data-act="export" data-f="json">Export JSON</button>
  <button class="secondary" data-act="export" data-f="bind">Export BIND</button>
  <button class="secondary" data-act="reload">Refresh</button>
</div>
<section id="issues" hidden></section>
<div class="scroll"><table id="t"></table></div><p class="dim" id="count"></p>`;

function render() {
  const q = $('#q').value.toLowerCase(), tf = $('#tf').value;
  const rows = RECS.filter(r => (!tf || r.type === tf) && (!q || (r.name + ' ' + r.content + ' ' + (r.comment || '')).toLowerCase().includes(q)));
  $('#t').innerHTML = `<tr><th>Type</th><th>Name</th><th>Content</th><th>TTL</th><th>Proxy</th><th></th></tr>` + rows.map(r => `
    <tr><td><span class="tag">${esc(r.type)}</span></td><td class="mono">${esc(r.name)}</td>
    <td class="mono">${r.priority !== undefined && r.priority !== null && r.type === 'MX' ? esc(r.priority) + ' ' : ''}${esc(r.content || JSON.stringify(r.data))}${r.comment ? `<div class="dim">${esc(r.comment)}</div>` : ''}</td>
    <td>${r.ttl === 1 ? 'Auto' : r.ttl}</td>
    <td>${['A', 'AAAA', 'CNAME'].includes(r.type) ? `<input type="checkbox" data-chg="proxy" data-id="${r.id}" ${r.proxied ? 'checked' : ''} title="Proxy through Cloudflare"> ${r.proxied ? '<span class="proxy">Proxied</span>' : '<span class="dim">DNS only</span>'}` : '<span class="dim">—</span>'}</td>
    <td><button class="link" data-act="edit" data-id="${r.id}">Edit</button><button class="link" data-act="dup" data-id="${r.id}">Duplicate</button><button class="link err" data-act="del" data-id="${r.id}">Delete</button></td></tr>`).join('');
  $('#count').textContent = `${rows.length} of ${RECS.length} records`;
}
async function reload() { RECS = await rpc('list'); render(); }
$('#q').addEventListener('input', render); $('#tf').addEventListener('change', render);
const find = id => RECS.find(r => r.id === id);
function toRecord(v) {
  const r = { type: v.type, name: v.name.trim(), content: (v.content || '').trim(), ttl: v.ttl || 1 };
  if (['A', 'AAAA', 'CNAME'].includes(v.type)) r.proxied = !!v.proxied;
  if (v.priority !== undefined) r.priority = v.priority;
  if (v.comment) r.comment = v.comment;
  if (v.data && v.data.trim()) { try { r.data = JSON.parse(v.data); } catch { throw new Error('Data must be valid JSON'); } }
  return r;
}
A.reload = reload;
A.add = async () => { const v = await form('Add DNS record', FIELDS, {}, 'Review…'); if (!v) return; const r = await rpc('save', { record: toRecord(v) }); if (r.changed) { toast('Record created'); reload(); } };
A.edit = async el => {
  const r = find(el.dataset.id); const v = await form('Edit DNS record', FIELDS, { ...r, data: r.data ? JSON.stringify(r.data) : '' }, 'Review…'); if (!v) return;
  const x = await rpc('save', { id: r.id, record: toRecord(v) }); if (x.changed) { toast('Record updated'); reload(); } else if (!x.cancelled) toast('No changes');
};
A.dup = async el => { const r = find(el.dataset.id); const v = await form('Duplicate record', FIELDS, { ...r, data: r.data ? JSON.stringify(r.data) : '' }, 'Review…'); if (!v) return; const x = await rpc('save', { record: toRecord(v) }); if (x.changed) { toast('Record created'); reload(); } };
A.del = async el => { const x = await rpc('remove', { id: el.dataset.id }); if (x.deleted) { toast('Record deleted'); reload(); } };
A.proxy = async el => { await rpc('toggleProxy', { id: el.dataset.id, proxied: el.checked }); toast(el.checked ? 'Proxy enabled' : 'Proxy disabled'); reload(); };
A.export = el => rpc('exportAs', { format: el.dataset.f });
A.import = async () => { const x = await rpc('importFile'); if (x.cancelled) return; toast(`Imported ${x.created ?? 0} record(s)` + (x.skipped ? `, ${x.skipped} duplicate(s) skipped` : '')); reload(); };
A.validate = async () => { const l = await rpc('validate'); const s = $('#issues'); s.hidden = false; s.innerHTML = `<header><h2>Validation</h2></header>` + (l.length ? l.map(f => `<div class="find"><span class="k ${f.level}">${f.level === 'issue' ? 'Confirmed issue' : 'Recommendation'}</span>${esc(f.text)}</div>`).join('') : '<div class="find"><span class="k ok">OK</span>No problems found in ' + RECS.length + ' records.</div>'); };
guard(reload);
