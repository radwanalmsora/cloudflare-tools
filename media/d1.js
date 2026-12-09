let LAST = [];
$('#app').innerHTML = `<h1>D1 · ${esc(INIT.db.name)}</h1><p class="sub mono">${esc(INIT.db.id)} · ${INIT.db.tables ?? '?'} table(s) · ${fmtBytes(INIT.db.size)}</p>
<div style="display:grid;grid-template-columns:220px 1fr;gap:16px"><div><h2>Tables</h2><div id="tbls" class="dim">Loading…</div><h2 style="margin-top:16px">History</h2><div id="hist"></div></div>
<div><textarea id="sql" spellcheck="false" style="min-height:150px" placeholder="SELECT * FROM my_table LIMIT 50;"></textarea>
<div class="bar"><button data-act="run">Run (Ctrl/Cmd+Enter)</button><button class="secondary" data-act="fmt">Format</button><span class="grow"></span><button class="secondary" data-act="exp" data-f="csv">Export CSV</button><button class="secondary" data-act="exp" data-f="json">Export JSON</button></div>
<div id="res"></div></div></div>`;
let TBL = [];
function renderHist(h) { $('#hist').innerHTML = h.length ? h.slice(0, 12).map((q, i) => `<div><button class="link mono" data-act="hist" data-i="${i}" title="${esc(q)}">${esc(q.replace(/\s+/g, ' ').slice(0, 26))}${q.length > 26 ? '…' : ''}</button></div>`).join('') : '<span class="dim">Empty</span>'; window._h = h; }
renderHist(INIT.history);
async function tables() { try { TBL = await rpc('tables'); $('#tbls').innerHTML = TBL.length ? TBL.map(t => `<div><button class="link mono" data-act="tbl" data-n="${esc(t.name)}">${esc(t.name)}</button></div>`).join('') : 'No tables yet.'; } catch (e) { $('#tbls').innerHTML = `<span class="err">${esc(e.message)}</span>`; } }
A.tbl = el => { const t = TBL.find(x => x.name === el.dataset.n); $('#sql').value = `SELECT * FROM "${t.name}" LIMIT 100;`; $('#res').innerHTML = `<h2>Schema · ${esc(t.name)}</h2><pre>${esc(t.sql)}</pre>`; };
A.hist = el => { $('#sql').value = window._h[+el.dataset.i]; };
A.fmt = () => { $('#sql').value = $('#sql').value.replace(/\s+/g, ' ').replace(/\s*;\s*/g, ';\n').replace(/\b(FROM|WHERE|GROUP BY|ORDER BY|LIMIT|VALUES|SET|LEFT JOIN|INNER JOIN|JOIN|HAVING)\b/gi, '\n$1').trim(); };
A.run = async () => {
  $('#res').innerHTML = '<p class="dim">Running…</p>';
  let r; try { r = await rpc('query', { sql: $('#sql').value }); } catch (e) { $('#res').innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  if (r.cancelled) { $('#res').innerHTML = '<p class="dim">Cancelled.</p>'; return; }
  renderHist(r.history); LAST = r.results.length ? r.results[r.results.length - 1].rows : [];
  $('#res').innerHTML = r.results.map((x, i) => {
    const cols = x.rows.length ? Object.keys(x.rows[0]) : [];
    const meta = x.meta ? `${x.meta.rows_read ?? 0} read · ${x.meta.rows_written ?? 0} written · ${x.meta.duration ?? '?'} ms` : '';
    return `<h2>Result ${r.results.length > 1 ? i + 1 : ''} <span class="dim">${x.rows.length} row(s) · ${meta}</span></h2>` + (cols.length ? `<div class="scroll"><table><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr>${x.rows.slice(0, 1000).map(row => `<tr>${cols.map(c => `<td class="mono">${esc(row[c] === null ? 'NULL' : typeof row[c] === 'object' ? JSON.stringify(row[c]) : row[c])}</td>`).join('')}</tr>`).join('')}</table></div>${x.rows.length > 1000 ? '<p class="dim">Showing first 1000 rows (export for all).</p>' : ''}` : '<p class="dim">Statement executed.</p>');
  }).join('');
  tables();
};
A.exp = el => rpc('exportRows', { rows: LAST, format: el.dataset.f });
$('#sql').addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') A.run(); });
tables();
