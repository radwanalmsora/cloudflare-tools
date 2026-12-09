// Pure DNS helpers: CSV mapping, validation checks and Change Intelligence (unit-tested, no VS Code imports).
import { isIPv4, isIPv6 } from 'net';
import { csvToObjects, toCsv } from './csv';

export interface DnsRecord {
  id?: string; type: string; name: string; content: string; ttl: number; proxied?: boolean;
  priority?: number; comment?: string; data?: any; proxiable?: boolean;
}

export const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SRV', 'CAA', 'PTR'];
export const CSV_HEAD = ['type', 'name', 'content', 'ttl', 'proxied', 'priority', 'comment', 'data'];

export function recordsToCsv(recs: DnsRecord[]): string {
  return toCsv([CSV_HEAD, ...recs.map(r => [r.type, r.name, r.content, r.ttl, r.proxied ?? false, r.priority ?? '', r.comment ?? '', r.data ? JSON.stringify(r.data) : ''])]);
}

export function csvToRecords(text: string): DnsRecord[] {
  return csvToObjects(text).filter(o => o.type && o.name).map(o => {
    const r: DnsRecord = { type: o.type.toUpperCase(), name: o.name, content: o.content ?? '', ttl: o.ttl ? Number(o.ttl) : 1 };
    if (o.proxied !== undefined && o.proxied !== '') r.proxied = /^(true|1|yes)$/i.test(o.proxied);
    if (o.priority) r.priority = Number(o.priority);
    if (o.comment) r.comment = o.comment;
    if (o.data) { try { r.data = JSON.parse(o.data); } catch { throw new Error(`Invalid JSON in "data" column for ${o.name}`); } }
    return r;
  });
}

export function normalizeImport(input: any): DnsRecord[] {
  const arr = Array.isArray(input) ? input : input?.records ?? input?.dns_records ?? input?.result;
  if (!Array.isArray(arr)) throw new Error('JSON must be an array of DNS records.');
  return arr.map((o: any) => {
    if (!o.type || !o.name) throw new Error('Every record needs "type" and "name".');
    const r: DnsRecord = { type: String(o.type).toUpperCase(), name: o.name, content: o.content ?? '', ttl: o.ttl ?? 1 };
    for (const k of ['proxied', 'priority', 'comment', 'data'] as const) if (o[k] !== undefined && o[k] !== null && o[k] !== '') (r as any)[k] = o[k];
    return r;
  });
}

/** Fields we send to the API for a record. */
export function recordPayload(r: DnsRecord): any {
  const p: any = { type: r.type, name: r.name, ttl: r.ttl || 1 };
  if (r.data && (r.type === 'SRV' || r.type === 'CAA')) p.data = r.data; else p.content = r.content;
  if (r.proxied !== undefined && ['A', 'AAAA', 'CNAME'].includes(r.type)) p.proxied = r.proxied;
  if (r.priority !== undefined && ['MX', 'URI'].includes(r.type)) p.priority = r.priority;
  if (r.comment) p.comment = r.comment;
  return p;
}

export function relName(name: string, zone: string): string {
  if (name === zone) return '@';
  return name.endsWith('.' + zone) ? name.slice(0, -zone.length - 1) : name;
}

export interface Issue { level: 'issue' | 'recommendation'; id?: string; text: string }

function isPrivateV4(ip: string) {
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a >= 224;
}

/** Confirmed problems vs. recommendations — never labels a missing optional setting as a vulnerability. */
export function validateRecords(recs: DnsRecord[]): Issue[] {
  const out: Issue[] = [];
  const seen = new Map<string, DnsRecord>();
  const byName = new Map<string, DnsRecord[]>();
  for (const r of recs) {
    const key = [r.type, r.name.toLowerCase(), r.content].join('|');
    if (seen.has(key)) out.push({ level: 'issue', id: r.id, text: `Duplicate record: ${r.type} ${r.name} → ${r.content}` });
    seen.set(key, r);
    (byName.get(r.name.toLowerCase()) ?? byName.set(r.name.toLowerCase(), []).get(r.name.toLowerCase())!).push(r);
    if (r.type === 'A') {
      if (!isIPv4(r.content)) out.push({ level: 'issue', id: r.id, text: `${r.name}: "${r.content}" is not a valid IPv4 address` });
      else if (isPrivateV4(r.content)) out.push({ level: 'recommendation', id: r.id, text: `${r.name}: ${r.content} is a private/reserved address and is not reachable from the Internet` });
    }
    if (r.type === 'AAAA' && !isIPv6(r.content)) out.push({ level: 'issue', id: r.id, text: `${r.name}: "${r.content}" is not a valid IPv6 address` });
    if (r.type === 'CNAME' && (isIPv4(r.content) || isIPv6(r.content))) out.push({ level: 'issue', id: r.id, text: `${r.name}: CNAME target must be a hostname, not an IP` });
    if (r.type === 'MX' && r.priority === undefined) out.push({ level: 'issue', id: r.id, text: `${r.name}: MX record has no priority` });
    if (r.proxied && r.ttl !== 1) out.push({ level: 'recommendation', id: r.id, text: `${r.name}: TTL is ignored on proxied records (always Auto)` });
  }
  for (const [name, list] of byName) {
    const cn = list.filter(x => x.type === 'CNAME');
    if (cn.length && list.length > cn.length)
      out.push({ level: 'issue', text: `${name}: a CNAME cannot coexist with other record types at the same name (${list.map(x => x.type).join(', ')})` });
    if (cn.length > 1) out.push({ level: 'issue', text: `${name}: multiple CNAME records at the same name` });
  }
  return out;
}

export interface Impact { risk: 'LOW' | 'MEDIUM' | 'HIGH'; detected: string[]; recommendation: string }

/** Change Intelligence for deleting one record. `routes` = Worker route patterns of the zone. */
export function assessDelete(rec: DnsRecord, all: DnsRecord[], zone: string, routes: string[] = []): Impact {
  const detected: string[] = [];
  let score = 0;
  const lname = rec.name.toLowerCase();
  if (rec.proxied) { detected.push('Record is currently proxied through Cloudflare (traffic, WAF and cache depend on it).'); score += 1; }
  if (lname === zone.toLowerCase()) { detected.push('This is the zone apex (root domain).'); score += 2; }
  if (lname === 'www.' + zone.toLowerCase()) { detected.push('This is the "www" host.'); score += 1; }
  if (['MX', 'NS'].includes(rec.type)) { detected.push(`${rec.type} record: removing it can interrupt ${rec.type === 'MX' ? 'email delivery' : 'delegation'}.`); score += 2; }
  if (rec.type === 'TXT' && /v=spf1|v=dkim1|v=dmarc1/i.test(rec.content)) { detected.push('TXT record carries SPF/DKIM/DMARC data used for email authentication.'); score += 2; }
  if (rec.type === 'CAA') { detected.push('CAA record controls which CAs may issue certificates.'); score += 1; }
  const dependants = all.filter(x => x.id !== rec.id && x.type === 'CNAME' && x.content.toLowerCase().replace(/\.$/, '') === lname);
  if (dependants.length) { detected.push(`Referenced by ${dependants.length} CNAME record(s): ${dependants.slice(0, 5).map(d => d.name).join(', ')}.`); score += 2; }
  const sameName = all.filter(x => x.id !== rec.id && x.name.toLowerCase() === lname && x.type === rec.type);
  if (sameName.length) detected.push(`${sameName.length} other ${rec.type} record(s) exist at this name (traffic would continue to those).`);
  else if (['A', 'AAAA', 'CNAME'].includes(rec.type)) { detected.push('No other address record exists for this name — the hostname will stop resolving.'); score += 1; }
  const hit = routes.filter(p => { const base = p.replace(/\/\*$/, '').replace(/^\*\./, ''); return p.toLowerCase().startsWith(lname) || (p.startsWith('*.') && lname.endsWith(base.toLowerCase())); });
  if (hit.length) { detected.push(`Worker route(s) use this hostname: ${hit.slice(0, 3).join(', ')}.`); score += 2; }
  const risk = score >= 4 ? 'HIGH' : score >= 2 ? 'MEDIUM' : 'LOW';
  return { risk, detected: detected.length ? detected : ['No dependent configuration was detected.'], recommendation: risk === 'LOW' ? 'Review and apply.' : 'Create a configuration snapshot before applying this change.' };
}

export function diffRecord(oldR: any, newR: any): string[] {
  const keys = ['type', 'name', 'content', 'ttl', 'proxied', 'priority', 'comment'];
  const lines: string[] = [];
  for (const k of keys) if ((oldR?.[k] ?? '') !== (newR?.[k] ?? '') && newR?.[k] !== undefined) lines.push(`${k}: ${oldR?.[k] ?? '—'}  →  ${newR[k]}`);
  return lines;
}
