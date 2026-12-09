// Pure project-scanning rules (unit-tested). Regex based — NOT a full TOML/JSONC parser.
export interface Hit { file: string; line: number; level: 'error' | 'warning' | 'info'; area: string; message: string }

const SECRET_PATTERNS: [RegExp, string][] = [
  [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, 'Private key committed in source'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key id'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, 'GitHub token'],
  [/\bsk_(?:live|test)_[A-Za-z0-9]{16,}\b/, 'Stripe secret key'],
  [/["'`]Bearer\s+[A-Za-z0-9._\-]{24,}["'`]/, 'Hard-coded Bearer token'],
  [/\b(?:api[_-]?key|api[_-]?token|secret|password|passwd|token)\b["']?\s*[:=]\s*["'][A-Za-z0-9_\-\/+=]{20,}["']/i, 'Possible hard-coded secret'],
];

export function scanSecrets(file: string, text: string): Hit[] {
  const hits: Hit[] = [];
  text.split(/\r?\n/).forEach((l, i) => {
    if (/process\.env|env\.[A-Z_]+/.test(l) && !/["'][A-Za-z0-9_\-\/+=]{20,}["']/.test(l)) return;
    for (const [re, msg] of SECRET_PATTERNS) if (re.test(l)) { hits.push({ file, line: i + 1, level: 'error', area: 'Security Scan', message: `${msg}. Use "wrangler secret put" or .dev.vars (git-ignored).` }); break; }
  });
  return hits;
}

export interface WranglerInfo { name?: string; main?: string; compat?: string; bindings: string[]; hasPages: boolean }

export function parseWranglerLoose(file: string, text: string): { info: WranglerInfo; hits: Hit[] } {
  const hits: Hit[] = []; const lines = text.split(/\r?\n/);
  const isToml = file.endsWith('.toml');
  const find = (re: RegExp) => { for (let i = 0; i < lines.length; i++) { const m = lines[i].match(re); if (m) return { v: m[1], line: i + 1 }; } };
  const name = find(isToml ? /^\s*name\s*=\s*["']([^"']+)["']/ : /"name"\s*:\s*"([^"]+)"/);
  const main = find(isToml ? /^\s*main\s*=\s*["']([^"']+)["']/ : /"main"\s*:\s*"([^"]+)"/);
  const compat = find(isToml ? /^\s*compatibility_date\s*=\s*["']([^"']+)["']/ : /"compatibility_date"\s*:\s*"([^"]+)"/);
  const hasPages = !!find(isToml ? /^\s*pages_build_output_dir\s*=/ : /"pages_build_output_dir"\s*:/);
  const bindings: string[] = [];
  lines.forEach((l, i) => {
    const b = l.match(isToml ? /^\s*binding\s*=\s*["']([^"']+)["']/ : /"binding"\s*:\s*"([^"]+)"/); if (b) bindings.push(b[1]);
    const v = isToml ? l.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*["'{\d]/) : null; if (v && !/^(NAME|MAIN)$/.test(v[1])) bindings.push(v[1]); // [vars] entries (approx.)
    const jv = !isToml ? l.match(/^\s*"([A-Z][A-Z0-9_]+)"\s*:\s*["{\d\[tf]/) : null; if (jv) bindings.push(jv[1]);
    const idm = l.match(isToml ? /^\s*(database_id|id|bucket_name)\s*=\s*["']([^"']*)["']/ : /"(database_id|id|bucket_name)"\s*:\s*"([^"]*)"/);
    if (idm && (/^(xxx|<|your|todo|placeholder|replace)/i.test(idm[2]) || idm[2] === '' || /x{6,}/i.test(idm[2]))) hits.push({ file, line: i + 1, level: 'error', area: 'Bindings', message: `"${idm[1]}" looks like a placeholder — replace it with the real ID (wrangler d1/kv create prints it).` });
  });
  if (!name && !hasPages) hits.push({ file, line: 1, level: 'error', area: 'Wrangler Setup', message: 'Missing "name".' });
  if (!main && !hasPages) hits.push({ file, line: 1, level: 'warning', area: 'Wrangler Setup', message: 'Missing "main" entry point (needed for Workers unless this is a Pages project).' });
  if (!compat) hits.push({ file, line: 1, level: 'warning', area: 'Configuration', message: 'Missing "compatibility_date" — runtime behaviour is pinned to an old default. Set it to a recent date.' });
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(compat.v)) hits.push({ file, line: compat.line, level: 'error', area: 'Configuration', message: `compatibility_date "${compat.v}" must be YYYY-MM-DD.` });
  else if (Date.now() - new Date(compat.v).getTime() > 400 * 86400000) hits.push({ file, line: compat.line, level: 'info', area: 'Configuration', message: `compatibility_date ${compat.v} is over a year old; review newer runtime behaviour.` });
  return { info: { name: name?.v, main: main?.v, compat: compat?.v, bindings, hasPages }, hits };
}

export function undeclaredEnvUsage(file: string, text: string, declared: Set<string>): Hit[] {
  const out: Hit[] = []; const seen = new Set<string>();
  text.split(/\r?\n/).forEach((l, i) => {
    for (const m of l.matchAll(/\benv\.([A-Z][A-Z0-9_]*)\b/g)) {
      if (declared.has(m[1]) || seen.has(m[1])) continue; seen.add(m[1]);
      out.push({ file, line: i + 1, level: 'warning', area: 'Environment Vars', message: `env.${m[1]} is not declared in the Wrangler config. Fine if it is a secret set with "wrangler secret put"; otherwise add the binding/var.` });
    }
  });
  return out;
}

export function summarize(hits: Hit[]) {
  const areas = ['Configuration', 'Wrangler Setup', 'Bindings', 'Environment Vars', 'Security Scan', 'Dependencies'];
  const rows = areas.map(a => { const h = hits.filter(x => x.area === a); return { area: a, status: h.some(x => x.level === 'error') ? 'FAILED' : h.some(x => x.level === 'warning') ? 'WARNING' : 'PASS', count: h.filter(x => x.level !== 'info').length }; });
  return { rows, total: hits.filter(h => h.level !== 'info').length };
}
