let CUR = '', NEXT = '', PREFIX = '';
$('#app').innerHTML = `<h1>KV · ${esc(INIT.ns.title)}</h1><p class="sub mono">${esc(INIT.ns.id)}</p>
<div class="bar"><input id="px" placeholder="Key prefix…" style="min-width:220px"><button class="secondary" data-act="search">Search</button><span class="grow"></span><button data-act="add">Add key</button><button class="secondary" data-act="imp">Import JSON…</button><button class="secondary" data-act="exp">Export JSON…</button></div>
<div class="scroll"><table id="t"></table></div><div class="bar"><button class="secondary" data-act="more" id="more" hidden>Load more</button><span class="dim" id="n"></span></div>
<section id="view" hidden></section>`;
let KEYS = [];
function render() {
  $('#t').innerHTML = `<tr><th>Key</th><th>Expiration</th><th>Metadata</th><th></th></tr>` + KEYS.map(k => `<tr><td class="mono">${esc(k.name)}</td><td>${k.expiration ? fmtDate(k.expiration * 1000) : '—'}</td><td class="mono">${k.metadata ? esc(JSON.stringify(k.metadata)) : ''}</td><td><button class="link" data-act="view" data-k="${esc(k.name)}">View / edit</button><button class="link err" data-act="del" data-k="${esc(k.name)}">Delete</button></td></tr>`).join('');
  $('#n').textContent = `${KEYS.length} key(s) loaded`; $('#more').hidden = !NEXT;
}
async function load(reset) { if (reset) { KEYS = []; NEXT = ''; } const r = await rpc('keys', { prefix: PREFIX, cursor: NEXT }); KEYS.push(...r.keys); NEXT = r.cursor; render(); }
const FIELDS = [{ name: 'key', label: 'Key', type: 'text', required: true }, { name: 'value', label: 'Value', type: 'textarea' }, { name: 'ttl', label: 'Expiration TTL (seconds, optional, min 60)', type: 'number' }, { name: 'metadata', label: 'Metadata JSON (optional)', type: 'textarea' }];
A.search = () => { PREFIX = $('#px').value.trim(); return load(true); };
A.more = () => load(false);
A.add = async () => { const v = await form('Add key', FIELDS, {}, 'Save'); if (!v) return; await rpc('put', v); toast('Saved'); load(true); };
A.view = async el => { const k = el.dataset.k; const r = await rpc('get', { key: k }); const v = await form('Edit key', FIELDS, { key: k, value: r.value, metadata: r.metadata ? JSON.stringify(r.metadata) : '' }, 'Save'); if (!v) return; await rpc('put', v); toast('Saved'); load(true); };
A.del = async el => { const r = await rpc('remove', { key: el.dataset.k }); if (r.ok) { toast('Deleted'); load(true); } };
A.imp = async () => { const r = await rpc('importJson'); if (!r.cancelled) { toast(`Imported ${r.count} key(s)`); load(true); } };
A.exp = () => rpc('exportJson');
guard(() => load(true));
