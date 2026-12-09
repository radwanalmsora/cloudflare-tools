// Thin, dependency-free Cloudflare REST client (uses the global fetch of VS Code's Node 18+ runtime).

export class CfError extends Error {
  constructor(message: string, public status: number, public errors: any[] = []) { super(message); }
}

export interface ReqOpts {
  query?: Record<string, string | number | boolean | undefined>;
  body?: any;          // JSON body
  form?: FormData;     // multipart body
  text?: string;       // raw text body
  headers?: Record<string, string>;
  token?: string;      // explicit token (used when verifying a token before saving it)
}

const BASE = 'https://api.cloudflare.com/client/v4';

export class CfApi {
  constructor(private tokenProvider: () => Promise<string | undefined>) {}

  async send(method: string, path: string, o: ReqOpts = {}) {
    const token = o.token ?? (await this.tokenProvider());
    if (!token) throw new CfError('No API token configured. Run "Cloudflare: Add / Update API Token".', 0);
    let url = path.startsWith('http') ? path : BASE + path;
    if (o.query) {
      const q = new URLSearchParams();
      for (const [k, v] of Object.entries(o.query)) if (v !== undefined && v !== '') q.set(k, String(v));
      const s = q.toString();
      if (s) url += (url.includes('?') ? '&' : '?') + s;
    }
    const headers: Record<string, string> = { Authorization: `Bearer ${token}`, 'User-Agent': 'cloudflare-tools-vscode', ...(o.headers || {}) };
    let body: any;
    if (o.form) body = o.form;
    else if (o.text !== undefined) body = o.text;
    else if (o.body !== undefined) { body = JSON.stringify(o.body); headers['Content-Type'] = 'application/json'; }
    const res = await fetch(url, { method, headers, body });
    const text = await res.text();
    return { status: res.status, ok: res.ok, headers: res.headers, text, url };
  }

  /** Returns the full parsed JSON envelope ({success, result, result_info, ...}). */
  async json(method: string, path: string, o: ReqOpts = {}): Promise<any> {
    const r = await this.send(method, path, o);
    let j: any;
    try { j = JSON.parse(r.text); } catch { j = undefined; }
    if (!r.ok || (j && j.success === false)) {
      const errs = j?.errors ?? [];
      const msg = errs.length ? errs.map((e: any) => `${e.message}${e.code ? ` (code ${e.code})` : ''}`).join('; ') : `HTTP ${r.status}`;
      throw new CfError(msg, r.status, errs);
    }
    if (j === undefined) throw new CfError('Unexpected non-JSON response from Cloudflare', r.status);
    return j;
  }

  async req<T = any>(method: string, path: string, o: ReqOpts = {}): Promise<T> {
    const j = await this.json(method, path, o);
    return (j.result !== undefined ? j.result : j) as T;
  }

  /** For endpoints that answer with plain text (KV values, DNS export, ...). */
  async text(method: string, path: string, o: ReqOpts = {}): Promise<string> {
    const r = await this.send(method, path, o);
    if (!r.ok) {
      let msg = `HTTP ${r.status}`;
      try { const j = JSON.parse(r.text); if (j.errors?.length) msg = j.errors.map((e: any) => e.message).join('; '); } catch { /* ignore */ }
      throw new CfError(msg, r.status);
    }
    return r.text;
  }

  /** Follows page/per_page pagination using result_info. */
  async list<T = any>(path: string, query: Record<string, any> = {}, perPage = 50, maxPages = 100): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; ; page++) {
      const j = await this.json('GET', path, { query: { ...query, page, per_page: perPage } });
      const r = j.result;
      if (Array.isArray(r)) out.push(...r);
      const ri = j.result_info;
      if (!ri || !ri.total_pages || page >= ri.total_pages || page >= maxPages) break;
    }
    return out;
  }
}
