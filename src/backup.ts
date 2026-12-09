import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { State, Zone } from './state';
import { snapshotDir, pickZone, confirm, withProgress } from './util';
import { DnsRecord, recordPayload } from './dnsLogic';

const RESTORABLE_SETTINGS = ['ssl', 'always_use_https', 'automatic_https_rewrites', 'min_tls_version', 'tls_1_3', 'opportunistic_encryption', 'security_level', 'browser_check', 'browser_cache_ttl', 'cache_level', 'development_mode', 'brotli', 'early_hints', 'http3', 'rocket_loader'];

export async function snapshotZone(st: State, zone: Zone, reason = 'manual'): Promise<string> {
  const [dns, settingsArr] = await Promise.all([
    st.api.list<DnsRecord>(`/zones/${zone.id}/dns_records`, {}, 500),
    st.api.req<any[]>('GET', `/zones/${zone.id}/settings`),
  ]);
  const extras: any = {};
  try { extras.ipAccessRules = await st.api.list(`/zones/${zone.id}/firewall/access_rules/rules`); } catch { /* optional */ }
  try { extras.workerRoutes = await st.api.req('GET', `/zones/${zone.id}/workers/routes`); } catch { /* optional */ }
  const settings = Object.fromEntries(settingsArr.map((s: any) => [s.id, s.value]));
  const snap = { format: 'cloudflare-tools-snapshot', version: 1, createdAt: new Date().toISOString(), reason, zone: { id: zone.id, name: zone.name }, dns, settings, ...extras };
  const file = path.join(snapshotDir(st, zone.name), snap.createdAt.replace(/[:.]/g, '-') + '.json');
  fs.writeFileSync(file, JSON.stringify(snap, null, 2));
  st.log('snapshot', zone.name, true, `${dns.length} DNS records`);
  return file;
}

export async function backupZone(st: State, arg?: any) {
  const z = await pickZone(st, arg, 'Zone to back up'); if (!z) return;
  const f = await withProgress(`Backing up ${z.name}`, () => snapshotZone(st, z));
  const a = await vscode.window.showInformationMessage(`Snapshot saved: ${path.basename(f)}`, 'Open file');
  if (a) vscode.window.showTextDocument(vscode.Uri.file(f));
}

export async function backupAll(st: State) {
  const zs = await st.zones(true);
  if (!(await confirm(`Back up ${zs.length} zone(s)?`, zs.map(z => z.name).join('\n'), 'Back up'))) return;
  const res = await withProgress('Backing up zones', async rep => {
    let ok = 0; const fails: string[] = [];
    for (const z of zs) { rep(z.name); try { await snapshotZone(st, z, 'bulk'); ok++; } catch (e: any) { fails.push(`${z.name}: ${e.message}`); } }
    return { ok, fails };
  });
  vscode.window.showInformationMessage(`Backed up ${res.ok}/${zs.length} zones.` + (res.fails.length ? ` Failures: ${res.fails.join(' | ')}` : ''));
}

export async function restoreZone(st: State, arg?: any) {
  const z = await pickZone(st, arg, 'Zone to restore into'); if (!z) return;
  const dir = snapshotDir(st);
  const files: { label: string; description: string; file: string }[] = [];
  for (const d of fs.readdirSync(dir)) {
    const sub = path.join(dir, d);
    if (!fs.statSync(sub).isDirectory()) continue;
    for (const f of fs.readdirSync(sub).filter(x => x.endsWith('.json'))) files.push({ label: `${d}  ${f.replace('.json', '')}`, description: d === z.name ? 'same zone' : '', file: path.join(sub, f) });
  }
  files.sort((a, b) => b.label.localeCompare(a.label));
  const pick = await vscode.window.showQuickPick([...files, { label: '$(folder) Browse for a snapshot file…', description: '', file: '' }], { placeHolder: 'Select a snapshot' });
  if (!pick) return;
  let file = pick.file;
  if (!file) { const u = await vscode.window.showOpenDialog({ filters: { JSON: ['json'] }, canSelectMany: false }); if (!u) return; file = u[0].fsPath; }
  const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (snap.format !== 'cloudflare-tools-snapshot') throw new Error('Not a Cloudflare Tools snapshot.');

  const current = await st.api.list<DnsRecord>(`/zones/${z.id}/dns_records`, {}, 500);
  const key = (r: DnsRecord) => [r.type, r.name.toLowerCase(), r.content].join('|');
  const have = new Set(current.map(key));
  const missing: DnsRecord[] = snap.dns.filter((r: DnsRecord) => !have.has(key(r)));
  const curSettings = Object.fromEntries((await st.api.req<any[]>('GET', `/zones/${z.id}/settings`)).map((s: any) => [s.id, s.value]));
  const changedSettings = RESTORABLE_SETTINGS.filter(k => snap.settings?.[k] !== undefined && curSettings[k] !== undefined && JSON.stringify(snap.settings[k]) !== JSON.stringify(curSettings[k]));

  const detail = [
    `Snapshot: ${snap.zone.name} @ ${snap.createdAt}`,
    `DNS records missing from the zone (will be CREATED): ${missing.length}`,
    ...missing.slice(0, 12).map(r => `  + ${r.type} ${r.name} → ${r.content}`),
    missing.length > 12 ? `  … and ${missing.length - 12} more` : '',
    `Existing records are never modified or deleted by restore.`,
    `Settings that differ (${changedSettings.length}): ${changedSettings.map(k => `${k}: ${JSON.stringify(curSettings[k])} → ${JSON.stringify(snap.settings[k])}`).join('; ') || 'none'}`,
    `Not restorable from a snapshot: certificates, WAF/ruleset rules, Workers code, Zero Trust config.`,
  ].filter(Boolean).join('\n');
  if (!missing.length && !changedSettings.length) { vscode.window.showInformationMessage('Nothing to restore: zone already matches the snapshot (for the supported items).'); return; }
  const choice = await vscode.window.showWarningMessage('Restore from snapshot', { modal: true, detail }, 'Restore DNS + settings', 'Restore DNS only');
  if (!choice) return;
  await withProgress('Restoring…', async rep => {
    for (let i = 0; i < missing.length; i += 100) { rep(`DNS ${i}/${missing.length}`); await st.api.req('POST', `/zones/${z.id}/dns_records/batch`, { body: { posts: missing.slice(i, i + 100).map(recordPayload) } }); }
    if (choice === 'Restore DNS + settings') for (const k of changedSettings) { rep(k); await st.api.req('PATCH', `/zones/${z.id}/settings/${k}`, { body: { value: snap.settings[k] } }); }
  });
  st.log('restore', z.name, true, `${missing.length} DNS, ${choice === 'Restore DNS only' ? 0 : changedSettings.length} settings`);
  vscode.window.showInformationMessage(`Restore finished: ${missing.length} DNS record(s) created.`);
}
