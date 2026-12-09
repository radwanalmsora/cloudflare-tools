import * as vscode from 'vscode';
import * as fs from 'fs';
import { State } from '../state';
import { showPanel } from '../webview';
import { confirm, saveText, pool, withProgress } from '../util';

export async function openKv(st: State, nsId: string) {
  const acc = await st.account();
  const base = `/accounts/${acc.id}/storage/kv/namespaces/${nsId}`;
  let title = nsId;
  try { title = (await st.api.req<any>('GET', base)).title ?? nsId; } catch { /* ignore */ }
  const enc = encodeURIComponent;
  showPanel(st, 'kv:' + nsId, `KV · ${title}`, 'kv.js', { ns: { id: nsId, title } }, {
    keys: async ({ prefix, cursor }: { prefix?: string; cursor?: string }) => {
      const j = await st.api.json('GET', `${base}/keys`, { query: { limit: 100, prefix, cursor } });
      return { keys: j.result, cursor: j.result_info?.cursor || '' };
    },
    get: async ({ key }: { key: string }) => {
      const value = await st.api.text('GET', `${base}/values/${enc(key)}`);
      let metadata = null; try { metadata = await st.api.req('GET', `${base}/metadata/${enc(key)}`); } catch { /* none */ }
      return { value, metadata };
    },
    put: async ({ key, value, ttl, expiration, metadata }: any) => {
      const q: any = {};
      if (ttl) q.expiration_ttl = ttl; if (expiration) q.expiration = expiration;
      if (metadata && metadata.trim()) {
        JSON.parse(metadata);
        const f = new FormData(); f.append('value', value); f.append('metadata', metadata);
        await st.api.req('PUT', `${base}/values/${enc(key)}`, { form: f, query: q });
      } else await st.api.req('PUT', `${base}/values/${enc(key)}`, { text: value, query: q, headers: { 'Content-Type': 'text/plain' } });
      st.log('kv.put', `${title}/${key}`);
    },
    remove: async ({ key }: { key: string }) => {
      if (!(await confirm('Delete KV key', `Delete "${key}" from ${title}? This cannot be undone.`, 'Delete'))) return { cancelled: true };
      await st.api.req('DELETE', `${base}/values/${enc(key)}`); st.log('kv.delete', `${title}/${key}`); return { ok: true };
    },
    importJson: async () => {
      const u = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { JSON: ['json'] } }); if (!u) return { cancelled: true };
      const raw = JSON.parse(fs.readFileSync(u[0].fsPath, 'utf8'));
      const items: any[] = Array.isArray(raw) ? raw : Object.entries(raw).map(([key, value]) => ({ key, value: typeof value === 'string' ? value : JSON.stringify(value) }));
      if (!items.length || !items.every(i => typeof i.key === 'string' && typeof i.value === 'string')) throw new Error('Expected {"key":"value"} object or an array of {key, value[, expiration_ttl, metadata]} with string values.');
      if (!(await confirm('Import into KV', `${items.length} key(s) will be written to ${title}. Existing keys with the same name are overwritten.`, 'Import'))) return { cancelled: true };
      for (let i = 0; i < items.length; i += 1000) await st.api.req('PUT', `${base}/bulk`, { body: items.slice(i, i + 1000) });
      st.log('kv.import', title, true, `${items.length} keys`);
      return { count: items.length };
    },
    exportJson: async () => {
      const out: Record<string, string> = {}; let n = 0;
      await withProgress(`Exporting ${title}`, async rep => {
        const names: string[] = []; let cursor = '';
        do { const j = await st.api.json('GET', `${base}/keys`, { query: { limit: 1000, cursor } }); names.push(...j.result.map((k: any) => k.name)); cursor = j.result_info?.cursor || ''; } while (cursor);
        await pool(names, 8, async k => { out[k] = await st.api.text('GET', `${base}/values/${enc(k)}`); rep(`${++n}/${names.length}`); });
      });
      await saveText(`${title}-kv.json`, JSON.stringify(out, null, 2), { JSON: ['json'] });
      st.log('kv.export', title, true, `${n} keys`);
    },
  });
}
