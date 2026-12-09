import * as vscode from 'vscode';
import * as fs from 'fs';
import * as tls from 'tls';
import { State, Zone } from '../state';
import { showPanel, Handlers } from '../webview';
import { confirm, saveText, pool, openText } from '../util';
import { analyzeZone } from '../analyze';
import { relName, DnsRecord } from '../dnsLogic';

const onoff = ['on', 'off'];
export const SSL_DEFS = [
  { id: 'ssl', label: 'Encryption mode', help: 'off · flexible · full · strict (Full strict)', type: 'select', options: ['off', 'flexible', 'full', 'strict'] },
  { id: 'always_use_https', label: 'Always Use HTTPS', help: 'Redirect all HTTP requests to HTTPS', type: 'select', options: onoff },
  { id: 'automatic_https_rewrites', label: 'Automatic HTTPS Rewrites', help: 'Fix mixed content automatically', type: 'select', options: onoff },
  { id: 'min_tls_version', label: 'Minimum TLS version', help: 'Oldest TLS version accepted from visitors', type: 'select', options: ['1.0', '1.1', '1.2', '1.3'] },
  { id: 'tls_1_3', label: 'TLS 1.3', help: 'on · off · zrt (0-RTT)', type: 'select', options: ['on', 'off', 'zrt'] },
  { id: 'opportunistic_encryption', label: 'Opportunistic Encryption', help: 'HTTP/2 over TLS for http:// URLs', type: 'select', options: onoff },
];
export const CACHE_DEFS = [
  { id: 'development_mode', label: 'Development Mode', help: 'Bypass cache for 3 hours (auto-reverts)', type: 'select', options: onoff },
  { id: 'cache_level', label: 'Caching level', help: 'aggressive · basic · simplified', type: 'select', options: ['aggressive', 'basic', 'simplified'] },
  { id: 'browser_cache_ttl', label: 'Browser Cache TTL (s)', help: '0 = respect origin headers', type: 'number' },
  { id: 'brotli', label: 'Brotli', help: 'Brotli compression', type: 'select', options: onoff },
  { id: 'early_hints', label: 'Early Hints', help: '103 Early Hints', type: 'select', options: onoff },
  { id: 'http3', label: 'HTTP/3 (QUIC)', help: '', type: 'select', options: onoff },
  { id: 'rocket_loader', label: 'Rocket Loader', help: 'Defer JavaScript loading', type: 'select', options: onoff },
  { id: 'always_online', label: 'Always Online', help: '', type: 'select', options: onoff },
];
export const SEC_DEFS = [
  { id: 'security_level', label: 'Security level', help: 'Challenge threshold for suspicious visitors', type: 'select', options: ['off', 'essentially_off', 'low', 'medium', 'high', 'under_attack'] },
  { id: 'browser_check', label: 'Browser Integrity Check', help: '', type: 'select', options: onoff },
  { id: 'challenge_ttl', label: 'Challenge passage (s)', help: 'How long a solved challenge is valid', type: 'number' },
  { id: 'email_obfuscation', label: 'Email Address Obfuscation', help: '', type: 'select', options: onoff },
  { id: 'hotlink_protection', label: 'Hotlink Protection', help: '', type: 'select', options: onoff },
];

async function getSettings(st: State, zoneId: string): Promise<Record<string, any>> {
  const arr = await st.api.req<any[]>('GET', `/zones/${zoneId}/settings`);
  return Object.fromEntries(arr.map(s => [s.id, s.value]));
}
const setSetting = (st: State, zone: Zone) => async ({ id, value }: { id: string; value: any }) => {
  await st.api.req('PATCH', `/zones/${zone.id}/settings/${id}`, { body: { value } });
  st.log('setting', `${zone.name}/${id}`, true, JSON.stringify(value));
};

export function openSsl(st: State, zone: Zone) {
  showPanel(st, 'ssl:' + zone.id, `SSL/TLS · ${zone.name}`, 'zone.js', { kind: 'ssl', zone: { id: zone.id, name: zone.name }, defs: SSL_DEFS }, {
    load: async () => {
      const s = await getSettings(st, zone.id);
      let packs: any[] = []; let packsError = '';
      try { packs = await st.api.req<any[]>('GET', `/zones/${zone.id}/ssl/certificate_packs`, { query: { status: 'all' } }); } catch (e: any) { packsError = e.message; }
      const findings = analyzeZone({}, s).filter(f => /SSL|HTTPS|TLS|HSTS/i.test(f.text));
      return { settings: s, packs, packsError, findings };
    },
    setSetting: setSetting(st, zone),
    setHsts: async (h: any) => {
      const detail = h.enabled
        ? `HSTS tells browsers to use HTTPS only for ${h.max_age}s${h.include_subdomains ? ', including ALL subdomains' : ''}${h.preload ? ', and marks the site for browser preload lists' : ''}.\nIf any subdomain does not serve valid HTTPS, it becomes unreachable and this is hard to undo.`
        : 'HSTS will be disabled. Browsers that cached the policy keep enforcing it until max-age expires.';
      if (!(await confirm('Change HSTS', detail, 'Apply'))) return { cancelled: true };
      await st.api.req('PATCH', `/zones/${zone.id}/settings/security_header`, { body: { value: { strict_transport_security: { enabled: !!h.enabled, max_age: h.max_age, include_subdomains: !!h.include_subdomains, preload: !!h.preload, nosniff: !!h.nosniff } } } });
      st.log('hsts', zone.name, true, JSON.stringify(h));
      return { ok: true };
    },
    probe: ({ host }: { host: string }) => new Promise((resolve, reject) => {
      const h = (host || zone.name).trim();
      const sock = tls.connect({ host: h, port: 443, servername: h, timeout: 8000 }, () => {
        const c: any = sock.getPeerCertificate();
        const out = { host: h, protocol: sock.getProtocol(), authorized: sock.authorized, authError: sock.authorizationError ? String(sock.authorizationError) : null, subject: c.subject?.CN, issuer: c.issuer?.O || c.issuer?.CN, validFrom: c.valid_from, validTo: c.valid_to, daysLeft: c.valid_to ? Math.floor((new Date(c.valid_to).getTime() - Date.now()) / 86400000) : null, san: c.subjectaltname };
        sock.end(); resolve(out);
      });
      sock.on('timeout', () => { sock.destroy(); reject(new Error('TLS connection timed out')); });
      sock.on('error', e => reject(e));
    }),
  });
}

export function openCache(st: State, zone: Zone) {
  showPanel(st, 'cache:' + zone.id, `Cache · ${zone.name}`, 'zone.js', { kind: 'cache', zone: { id: zone.id, name: zone.name }, defs: CACHE_DEFS }, {
    load: async () => ({ settings: await getSettings(st, zone.id) }),
    setSetting: setSetting(st, zone),
    purge: async ({ mode, values }: { mode: string; values: string[] }) => {
      const body: any = {}; let desc = '';
      if (mode === 'everything') { body.purge_everything = true; desc = 'EVERYTHING in the cache for ' + zone.name; }
      else {
        const key = { urls: 'files', hosts: 'hosts', prefixes: 'prefixes', tags: 'tags' }[mode]!;
        if (!values.length) throw new Error('Enter at least one value.');
        body[key] = values; desc = `${values.length} ${mode}:\n${values.slice(0, 10).join('\n')}${values.length > 10 ? '\n…' : ''}`;
      }
      if (!(await confirm('Purge cache', `This will purge ${desc}.\nVisitors will hit your origin until the cache refills.`, 'Purge'))) return { cancelled: true };
      if (mode === 'urls') for (let i = 0; i < values.length; i += 30) await st.api.req('POST', `/zones/${zone.id}/purge_cache`, { body: { files: values.slice(i, i + 30) } });
      else await st.api.req('POST', `/zones/${zone.id}/purge_cache`, { body });
      st.log('cache.purge', zone.name, true, mode);
      return { ok: true };
    },
    inspect: async ({ url }: { url: string }) => {
      const u = /^https?:\/\//i.test(url) ? url : 'https://' + url;
      const t0 = Date.now();
      const res = await fetch(u, { method: 'GET', redirect: 'follow', headers: { 'User-Agent': 'cloudflare-tools-vscode/cache-inspector' } });
      await res.arrayBuffer();
      const g = (k: string) => res.headers.get(k);
      return { url: res.url, status: res.status, ms: Date.now() - t0, cacheStatus: g('cf-cache-status'), contentType: g('content-type'), server: g('server'), age: g('age'), cacheControl: g('cache-control'), cfRay: g('cf-ray'), https: res.url.startsWith('https://'), viaCloudflare: (g('server') || '').toLowerCase() === 'cloudflare' };
    },
  });
}

export function openSecurity(st: State, zone: Zone) {
  const rules = `/zones/${zone.id}/firewall/access_rules/rules`;
  const h: Handlers = {
    load: async () => {
      const s = await getSettings(st, zone.id);
      let bot: any = null, botError = '', ip: any[] = [], ipError = '';
      try { bot = await st.api.req('GET', `/zones/${zone.id}/bot_management`); } catch (e: any) { botError = e.message; }
      try { ip = await st.api.list(rules, {}, 100); } catch (e: any) { ipError = e.message; }
      const dns = await st.api.list<DnsRecord>(`/zones/${zone.id}/dns_records`, {}, 500).catch(() => [] as DnsRecord[]);
      const findings = analyzeZone(zone, s);
      const exposed = dns.filter(r => ['A', 'AAAA', 'CNAME'].includes(r.type) && !r.proxied);
      if (exposed.length) findings.push({ level: 'recommendation', text: `${exposed.length} address record(s) are DNS-only (not proxied), so origin IPs are visible and not protected by Cloudflare: ${exposed.slice(0, 5).map(r => relName(r.name, zone.name)).join(', ')}${exposed.length > 5 ? '…' : ''}. This is normal for mail/FTP hosts.` });
      return { settings: s, bot, botError, ip, ipError, findings };
    },
    setSetting: setSetting(st, zone),
    setBot: async ({ fight_mode }: { fight_mode: boolean }) => { await st.api.req('PUT', `/zones/${zone.id}/bot_management`, { body: { fight_mode } }); st.log('bot.fight_mode', zone.name, true, String(fight_mode)); },
    addIp: async ({ target, value, mode, notes }: any) => {
      if (!(await confirm('Add IP access rule', `${mode.toUpperCase()}  ${target}: ${value}\nZone: ${zone.name}`, 'Add'))) return { cancelled: true };
      await st.api.req('POST', rules, { body: { mode, configuration: { target, value }, notes: notes || 'Added by Cloudflare Tools' } });
      st.log('ip.add', zone.name, true, `${mode} ${value}`);
      return { ok: true };
    },
    removeIp: async ({ id, label }: any) => {
      if (!(await confirm('Remove IP access rule', `Remove rule for ${label}?`, 'Remove'))) return { cancelled: true };
      await st.api.req('DELETE', `${rules}/${id}`); st.log('ip.remove', zone.name, true, label); return { ok: true };
    },
    exportIps: async () => {
      const l = await st.api.list(rules, {}, 100);
      await saveText(`${zone.name}-ip-rules.json`, JSON.stringify(l.map((r: any) => ({ mode: r.mode, target: r.configuration.target, value: r.configuration.value, notes: r.notes })), null, 2), { JSON: ['json'] });
    },
    importIps: async ({ mode }: { mode: string }) => {
      const u = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { 'IP lists': ['txt', 'csv', 'json'] } });
      if (!u) return { cancelled: true };
      const t = fs.readFileSync(u[0].fsPath, 'utf8');
      let items: { target: string; value: string; mode: string }[];
      if (u[0].fsPath.endsWith('.json')) items = JSON.parse(t).map((x: any) => ({ target: x.target || 'ip', value: x.value, mode: x.mode || mode }));
      else items = t.split(/\r?\n/).map(x => x.split(',')[0].trim()).filter(x => x && !x.startsWith('#')).map(v => ({ target: v.includes('/') ? 'ip_range' : 'ip', value: v, mode }));
      if (!items.length) throw new Error('No entries found.');
      if (!(await confirm('Import IP rules', `${items.length} rule(s) will be added (${mode}).\n${items.slice(0, 12).map(i => i.value).join('\n')}${items.length > 12 ? '\n…' : ''}`, 'Import'))) return { cancelled: true };
      let ok = 0; const fails: string[] = [];
      await pool(items, 4, async i => { try { await st.api.req('POST', rules, { body: { mode: i.mode, configuration: { target: i.target, value: i.value }, notes: 'Imported by Cloudflare Tools' } }); ok++; } catch (e: any) { fails.push(`${i.value}: ${e.message}`); } });
      st.log('ip.import', zone.name, fails.length === 0, `${ok} added`);
      return { added: ok, failed: fails };
    },
  };
  showPanel(st, 'sec:' + zone.id, `Security · ${zone.name}`, 'zone.js', { kind: 'security', zone: { id: zone.id, name: zone.name }, defs: SEC_DEFS }, h);
}

export async function purgeMulti(st: State) {
  const zs = await st.zones();
  const picks = await vscode.window.showQuickPick(zs.map(z => ({ label: z.name, description: z.status, z })), { canPickMany: true, placeHolder: 'Select zones to purge (everything)' });
  if (!picks?.length) return;
  if (!(await confirm(`Purge ALL cache on ${picks.length} zone(s)?`, picks.map(p => p.label).join('\n'), 'Purge all'))) return;
  const res = await pool(picks, 3, async p => { try { await st.api.req('POST', `/zones/${p.z.id}/purge_cache`, { body: { purge_everything: true } }); st.log('cache.purge', p.label, true, 'bulk'); return null; } catch (e: any) { st.log('cache.purge', p.label, false, e.message); return `${p.label}: ${e.message}`; } });
  const fails = res.filter(Boolean);
  vscode.window.showInformationMessage(`Purged ${picks.length - fails.length}/${picks.length} zones.` + (fails.length ? ' Failed: ' + fails.join(' | ') : ''));
}

export async function compareDns(st: State) {
  const zs = await st.zones();
  const a = await vscode.window.showQuickPick(zs.map(z => ({ label: z.name, z })), { placeHolder: 'First zone' }); if (!a) return;
  const b = await vscode.window.showQuickPick(zs.filter(z => z.id !== a.z.id).map(z => ({ label: z.name, z })), { placeHolder: 'Second zone' }); if (!b) return;
  const [ra, rb] = await Promise.all([a.z, b.z].map(z => st.api.list<DnsRecord>(`/zones/${z.id}/dns_records`, {}, 500)));
  const key = (r: DnsRecord, z: Zone) => `${r.type} ${relName(r.name, z.name)}`;
  const ma = new Map<string, string[]>(), mb = new Map<string, string[]>();
  ra.forEach(r => (ma.get(key(r, a.z)) ?? ma.set(key(r, a.z), []).get(key(r, a.z))!).push(r.content));
  rb.forEach(r => (mb.get(key(r, b.z)) ?? mb.set(key(r, b.z), []).get(key(r, b.z))!).push(r.content));
  const only = (x: Map<string, string[]>, y: Map<string, string[]>) => [...x].filter(([k]) => !y.has(k));
  const diff = [...ma].filter(([k, v]) => mb.has(k) && [...v].sort().join('|') !== [...mb.get(k)!].sort().join('|'));
  const md = [`# DNS comparison: ${a.z.name} ↔ ${b.z.name}`, '', `Records compared by type + relative name ("@" = zone root).`, '',
    `## Only in ${a.z.name} (${only(ma, mb).length})`, ...only(ma, mb).map(([k, v]) => `- ${k} → ${v.join(', ')}`), '',
    `## Only in ${b.z.name} (${only(mb, ma).length})`, ...only(mb, ma).map(([k, v]) => `- ${k} → ${v.join(', ')}`), '',
    `## Same name, different content (${diff.length})`, ...diff.map(([k, v]) => `- ${k}\n    ${a.z.name}: ${v.join(', ')}\n    ${b.z.name}: ${mb.get(k)!.join(', ')}`)].join('\n');
  await openText(md);
}
