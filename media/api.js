const PRESETS = ['/user/tokens/verify', '/accounts', '/zones', '/zones/{zone_id}/dns_records', '/zones/{zone_id}/settings', '/accounts/{account_id}/workers/scripts', '/accounts/{account_id}/pages/projects', '/accounts/{account_id}/d1/database', '/accounts/{account_id}/r2/buckets', '/accounts/{account_id}/storage/kv/namespaces'];
let LAST = '';
$('#app').innerHTML = `<h1>API Explorer</h1><p class="sub">Calls <span class="mono">https://api.cloudflare.com/client/v4</span> with your stored token. Anything other than GET asks for confirmation first.</p>
<div class="bar"><select id="m"><option>GET</option><option>POST</option><option>PUT</option><option>PATCH</option><option>DELETE</option></select><input id="p" list="pre" value="/zones" style="flex:1;min-width:300px" class="mono"><datalist id="pre">${PRESETS.map(p => `<option value="${p}">`).join('')}</datalist><button data-act="send">Send</button></div>
<div class="bar"><input id="q" placeholder="Query string, e.g. per_page=5&status=active" style="flex:1" class="mono"></div>
<textarea id="b" spellcheck="false" placeholder='JSON request body (for POST / PUT / PATCH)'></textarea>
<div class="bar"><button class="secondary" data-act="curl">Copy as cURL</button><button class="secondary" data-act="save">Save response as JSON</button></div><div id="out"></div>`;
A.send = async () => {
  $('#out').innerHTML = '<p class="dim">Sending…</p>';
  const r = await rpc('run', { method: $('#m').value, path: $('#p').value.trim(), query: $('#q').value, body: $('#b').value });
  if (r.cancelled) { $('#out').innerHTML = '<p class="dim">Cancelled.</p>'; return; }
  LAST = r.body;
  $('#out').innerHTML = `<h2><span class="tag ${r.ok ? 'ok' : 'bad'}">${r.status}</span> <span class="dim">${r.ms} ms · ${esc(r.url)}</span></h2><h3>Body</h3><pre>${esc(r.body)}</pre><details><summary>Headers</summary><pre>${esc(Object.entries(r.headers).map(([k, v]) => k + ': ' + v).join('\n'))}</pre></details>`;
};
A.curl = async () => {
  const q = $('#q').value.trim(); const b = $('#b').value.trim();
  const cmd = `curl -X ${$('#m').value} "https://api.cloudflare.com/client/v4${$('#p').value.trim()}${q ? '?' + q : ''}" \\\n  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \\\n  -H "Content-Type: application/json"` + (b ? ` \\\n  --data '${b.replace(/'/g, "'\\''")}'` : '');
  try { await navigator.clipboard.writeText(cmd); toast('Copied (token not included)'); } catch { $('#out').innerHTML = `<pre>${esc(cmd)}</pre>`; }
};
A.save = () => LAST ? rpc('save', { text: LAST, name: 'cloudflare-response.json' }) : toast('Nothing to save yet', true);
