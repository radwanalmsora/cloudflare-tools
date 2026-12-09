let D;
$('#app').innerHTML = `<h1>Pages · ${esc(INIT.project)}</h1><div id="b"><p class="dim">Loading…</p></div>`;
async function load() {
  D = await rpc('load'); const i = D.info;
  const envT = (e) => `<table><tr><th>Name</th><th>Type</th><th>Value</th><th></th></tr>${D.env[e].map(v => `<tr><td class="mono">${esc(v.key)}</td><td>${esc(v.type)}</td><td class="mono">${esc(v.value ?? '')}</td><td><button class="link err" data-act="delenv" data-e="${e}" data-k="${esc(v.key)}">Delete</button></td></tr>`).join('') || '<tr><td colspan="4" class="dim">None.</td></tr>'}</table>`;
  $('#b').innerHTML = `<p class="sub">${esc(i.subdomain)} · branch <b>${esc(i.production_branch || '—')}</b> · ${esc(i.source)}</p>
  <section><header><h2>Deployments</h2><span><button data-act="deploy">New deployment</button> <button class="secondary" data-act="reload">Refresh</button></span></header>
  <div class="scroll"><table><tr><th>Environment</th><th>Status</th><th>Branch / commit</th><th>Created</th><th></th></tr>${D.deployments.map(d => `<tr><td>${esc(d.env)}</td><td>${statusTag(d.stage || 'n/a')} <span class="dim">${esc(d.status)}</span></td><td>${esc(d.branch || '')} <span class="dim">${esc((d.commit || '').slice(0, 60))}</span></td><td>${fmtDate(d.created)}</td><td><a href="${esc(d.url)}">open</a> <button class="link" data-act="logs" data-id="${d.id}">Logs</button><button class="link" data-act="retry" data-id="${d.id}">Retry</button>${d.env === 'production' ? `<button class="link" data-act="rollback" data-id="${d.id}">Roll back to this</button>` : ''}<button class="link err" data-act="rmdep" data-id="${d.id}">Delete</button></td></tr>`).join('')}</table></div><pre id="logs" hidden></pre></section>
  <section><header><h2>Custom domains</h2><button class="secondary" data-act="adddom">Add domain</button></header><table>${D.domains.map(x => `<tr><td class="mono">${esc(x.name)}</td><td>${statusTag(x.status)}</td><td><button class="link err" data-act="deldom" data-n="${esc(x.name)}">Remove</button></td></tr>`).join('') || '<tr><td class="dim">None.</td></tr>'}</table></section>
  <section><header><h2>Environment variables</h2><button class="secondary" data-act="addenv">Add / update</button></header><h3>Production</h3>${envT('production')}<h3 style="margin-top:14px">Preview</h3>${envT('preview')}</section>
  <section><header><h2>Build configuration</h2></header><pre>${esc(JSON.stringify(i.build, null, 2))}</pre></section>`;
}
const done = r => { if (r && r.ok) { toast('Done'); return load(); } };
A.reload = load;
A.deploy = async () => done(await rpc('newDeployment'));
A.retry = async el => done(await rpc('retry', { id: el.dataset.id }));
A.rollback = async el => done(await rpc('rollback', { id: el.dataset.id }));
A.rmdep = async el => done(await rpc('removeDeployment', { id: el.dataset.id }));
A.logs = async el => { const p = $('#logs'); p.hidden = false; p.textContent = 'Loading…'; p.textContent = await rpc('logs', { id: el.dataset.id }); };
A.adddom = async () => { const v = await form('Add custom domain', [{ name: 'name', label: 'Domain', type: 'text', required: true }], {}, 'Add'); if (v) done(await rpc('addDomain', v)); };
A.deldom = async el => done(await rpc('delDomain', { name: el.dataset.n }));
A.addenv = async () => { const v = await form('Environment variable', [{ name: 'env', label: 'Environment', type: 'select', options: ['production', 'preview'] }, { name: 'key', label: 'Name', type: 'text', required: true }, { name: 'value', label: 'Value', type: 'text', required: true }, { name: 'secret', label: 'Store as secret (value hidden afterwards)', type: 'checkbox' }], {}, 'Save'); if (v) done(await rpc('setEnv', v)); };
A.delenv = async el => done(await rpc('delEnv', { env: el.dataset.e, key: el.dataset.k }));
guard(load);
