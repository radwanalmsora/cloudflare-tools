import { State } from '../state';
import { showPanel } from '../webview';
import { confirm, saveText } from '../util';

export function openApiExplorer(st: State) {
  showPanel(st, 'api', 'Cloudflare API Explorer', 'api.js', {}, {
    run: async ({ method, path, query, body }: { method: string; path: string; query: string; body: string }) => {
      if (!path.startsWith('/')) throw new Error('Path must start with "/" (e.g. /zones). The base URL is https://api.cloudflare.com/client/v4');
      let json: any; if (body && body.trim()) { try { json = JSON.parse(body); } catch { throw new Error('Request body is not valid JSON.'); } }
      const q: Record<string, string> = {}; for (const [k, v] of new URLSearchParams(query || '')) q[k] = v;
      if (method !== 'GET') {
        const danger = method === 'DELETE' ? 'DELETE can permanently remove data.' : `${method} changes your Cloudflare configuration.`;
        if (!(await confirm(`${method} ${path}`, `${danger}\n\n${json ? JSON.stringify(json, null, 2).slice(0, 800) : '(no body)'}`, `Send ${method}`))) return { cancelled: true };
      }
      const t0 = Date.now();
      const r = await st.api.send(method, path, { query: q, body: json });
      st.log('api.' + method.toLowerCase(), path, r.ok, `HTTP ${r.status}`);
      let pretty = r.text; try { pretty = JSON.stringify(JSON.parse(r.text), null, 2); } catch { /* keep raw */ }
      return { status: r.status, ok: r.ok, ms: Date.now() - t0, headers: (() => { const h: Record<string, string> = {}; r.headers.forEach((v, k) => { h[k] = v; }); return h; })(), body: pretty, url: r.url.replace(/\?.*$/, '') };
    },
    save: async ({ text, name }: { text: string; name: string }) => { await saveText(name, text, { JSON: ['json'] }); },
  });
}
