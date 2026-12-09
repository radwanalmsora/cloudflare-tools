import * as vscode from 'vscode';
import * as path from 'path';
import { State } from './state';
import { CloudTree, Node } from './tree';
import { confirm, pickZone, openText, snapshotDir } from './util';
import { openDns } from './panels/dns';
import { openSsl, openCache, openSecurity, purgeMulti, compareDns } from './panels/zone';
import { openDashboard } from './panels/dashboard';
import { openKv } from './panels/kv';
import { openD1 } from './panels/d1';
import { openPages } from './panels/pages';
import { openApiExplorer } from './panels/api';
import { backupZone, backupAll, restoreZone } from './backup';
import { analyzeProject } from './analyzer';
import { deployWorker, devWorker, tailWorker, deployPages } from './deploy';

const idOf = (a: any): string | undefined => (typeof a === 'string' ? a : a?.data?.id ?? a?.data?.name);

export function activate(ctx: vscode.ExtensionContext) {
  const st = new State(ctx);
  const tree = new CloudTree(st);
  ctx.subscriptions.push(vscode.window.registerTreeDataProvider('cloudflareTools.explorer', tree), st.out);

  // Wraps a command so API errors become readable messages and are recorded.
  const reg = (id: string, fn: (...a: any[]) => any) =>
    ctx.subscriptions.push(vscode.commands.registerCommand('cloudflareTools.' + id, async (...a: any[]) => {
      try { await fn(...a); } catch (e: any) {
        st.log(id, 'command', false, e.message);
        const pick = await vscode.window.showErrorMessage(`Cloudflare Tools: ${e.message}`, 'Show log');
        if (pick) st.out.show();
      }
    }));
  const needToken = async () => { if (!st.hasToken()) { vscode.commands.executeCommand('cloudflareTools.setToken'); throw new Error('Add an API token first.'); } };

  reg('setToken', async () => {
    const profile = await vscode.window.showInputBox({ prompt: 'Profile name', value: st.active() ?? 'default', ignoreFocusOut: true }); if (!profile) return;
    const token = await vscode.window.showInputBox({ prompt: 'Cloudflare API Token (stored in VS Code SecretStorage, never in settings)', password: true, ignoreFocusOut: true }); if (!token) return;
    const msg = await st.verifyToken(token.trim());
    await st.addProfile(profile.trim(), token.trim());
    st.log('token', profile, true, msg);
    vscode.window.showInformationMessage(`Cloudflare Tools: ${msg}.`);
  });
  reg('switchProfile', async () => {
    const p = st.profiles(); if (!p.length) return vscode.commands.executeCommand('cloudflareTools.setToken');
    const pick = await vscode.window.showQuickPick(p.map(x => ({ label: x, description: x === st.active() ? 'active' : '' })), { placeHolder: 'Switch profile' });
    if (pick) await st.switchProfile(pick.label);
  });
  reg('removeProfile', async () => {
    const pick = await vscode.window.showQuickPick(st.profiles(), { placeHolder: 'Remove which profile?' }); if (!pick) return;
    if (await confirm('Remove profile', `The stored token for "${pick}" will be deleted from this machine. (It is NOT revoked at Cloudflare — do that in the dashboard.)`, 'Remove')) await st.removeProfile(pick);
  });
  reg('switchAccount', async () => {
    await needToken(); const accs = await st.accounts();
    const pick = await vscode.window.showQuickPick(accs.map(a => ({ label: a.name, description: a.id, a })), { placeHolder: 'Select account' });
    if (pick) await st.setAccount(pick.a);
  });
  reg('refresh', () => tree.refresh());
  reg('openDashboard', async () => { await needToken(); await openDashboard(st); });

  const zonePanel = (id: string, fn: (st: State, z: any) => void) => reg(id, async (arg?: any) => { await needToken(); const z = await pickZone(st, arg); if (z) fn(st, z); });
  zonePanel('openDns', openDns); zonePanel('openSsl', openSsl); zonePanel('openCache', openCache); zonePanel('openSecurity', openSecurity);
  reg('purgeMulti', async () => { await needToken(); await purgeMulti(st); });
  reg('compareDns', async () => { await needToken(); await compareDns(st); });

  const pickFrom = async (arg: any, label: string, list: () => Promise<{ label: string; description?: string; id: string }[]>) => {
    const id = idOf(arg); if (id) return id;
    const items = await list(); const p = await vscode.window.showQuickPick(items, { placeHolder: label }); return p?.id;
  };
  reg('openKv', async (arg?: any) => { await needToken(); const a = await st.account(); const id = await pickFrom(arg, 'KV namespace', async () => (await st.api.list<any>(`/accounts/${a.id}/storage/kv/namespaces`, {}, 100)).map(n => ({ label: n.title, description: n.id, id: n.id }))); if (id) await openKv(st, id); });
  reg('openD1', async (arg?: any) => { await needToken(); const a = await st.account(); const id = await pickFrom(arg, 'D1 database', async () => (await st.api.list<any>(`/accounts/${a.id}/d1/database`, {}, 100)).map(d => ({ label: d.name, description: d.uuid, id: d.uuid }))); if (id) await openD1(st, id); });
  reg('openPages', async (arg?: any) => { await needToken(); const a = await st.account(); const id = await pickFrom(arg, 'Pages project', async () => (await st.api.list<any>(`/accounts/${a.id}/pages/projects`, {}, 10)).map(p => ({ label: p.name, id: p.name }))); if (id) await openPages(st, id); });
  reg('openApiExplorer', async () => { await needToken(); openApiExplorer(st); });

  // ---- Workers ----
  reg('showWorker', async (arg?: any) => {
    await needToken(); const a = await st.account();
    const name = await pickFrom(arg, 'Worker', async () => (await st.api.req<any[]>('GET', `/accounts/${a.id}/workers/scripts`)).map(w => ({ label: w.id, id: w.id })));
    if (!name) return;
    const base = `/accounts/${a.id}/workers/scripts/${encodeURIComponent(name)}`;
    const settled = await Promise.allSettled([st.api.req('GET', `${base}/settings`), st.api.req('GET', `${base}/deployments`), st.api.req('GET', `${base}/schedules`)]);
    const val = (r: PromiseSettledResult<any>) => (r.status === 'fulfilled' ? r.value : { error: String(r.reason?.message ?? r.reason) });
    let routes: any = 'n/a'; try { const zs = await st.zones(); routes = {}; for (const z of zs) { const r = (await st.api.req<any[]>('GET', `/zones/${z.id}/workers/routes`)).filter(x => x.script === name); if (r.length) routes[z.name] = r.map(x => x.pattern); } } catch (e: any) { routes = { error: e.message }; }
    await openText(JSON.stringify({ worker: name, settings: val(settled[0]), deployments: val(settled[1]), schedules: val(settled[2]), routes }, null, 2), 'json');
  });
  reg('deleteWorker', async (arg?: any) => {
    const name = idOf(arg); if (!name) return; const a = await st.account();
    if (!(await confirm('Delete Worker', `Permanently delete Worker "${name}" and its deployments, routes bindings and versions?\nThis cannot be undone.`, 'Delete'))) return;
    await st.api.req('DELETE', `/accounts/${a.id}/workers/scripts/${encodeURIComponent(name)}`, { query: { force: true } }); st.log('worker.delete', name); tree.refresh();
  });

  // ---- KV / D1 / R2 lifecycle ----
  reg('createKv', async () => { await needToken(); const a = await st.account(); const t = await vscode.window.showInputBox({ prompt: 'KV namespace title' }); if (!t) return; await st.api.req('POST', `/accounts/${a.id}/storage/kv/namespaces`, { body: { title: t } }); st.log('kv.create', t); tree.refresh(); });
  reg('deleteKv', async (arg?: any) => { const id = idOf(arg); if (!id) return; const a = await st.account(); const t = arg?.data?.title ?? id; if (!(await confirm('Delete KV namespace', `Delete "${t}" and ALL its keys permanently?`, 'Delete'))) return; await st.api.req('DELETE', `/accounts/${a.id}/storage/kv/namespaces/${id}`); st.log('kv.delete-ns', t); tree.refresh(); });
  reg('createD1', async () => { await needToken(); const a = await st.account(); const n = await vscode.window.showInputBox({ prompt: 'D1 database name' }); if (!n) return; await st.api.req('POST', `/accounts/${a.id}/d1/database`, { body: { name: n } }); st.log('d1.create', n); tree.refresh(); });
  reg('deleteD1', async (arg?: any) => {
    const id = idOf(arg); if (!id) return; const a = await st.account(); const n = arg?.data?.name ?? id;
    const typed = await vscode.window.showInputBox({ title: 'Delete D1 database', prompt: `Type "${n}" to permanently delete the database and all its data.`, ignoreFocusOut: true }); if (typed !== n) return;
    await st.api.req('DELETE', `/accounts/${a.id}/d1/database/${id}`); st.log('d1.delete', n); tree.refresh();
  });
  reg('createR2', async () => { await needToken(); const a = await st.account(); const n = await vscode.window.showInputBox({ prompt: 'R2 bucket name (3–63 chars: lowercase letters, digits, hyphens)' }); if (!n) return; await st.api.req('POST', `/accounts/${a.id}/r2/buckets`, { body: { name: n } }); st.log('r2.create', n); tree.refresh(); });
  reg('deleteR2', async (arg?: any) => {
    const n = idOf(arg); if (!n) return; const a = await st.account();
    const typed = await vscode.window.showInputBox({ title: 'Delete R2 bucket', prompt: `Type "${n}" to delete. The bucket must be empty or Cloudflare will refuse.`, ignoreFocusOut: true }); if (typed !== n) return;
    await st.api.req('DELETE', `/accounts/${a.id}/r2/buckets/${encodeURIComponent(n)}`); st.log('r2.delete', n); tree.refresh();
  });
  reg('showR2', async (arg?: any) => { const n = idOf(arg); if (!n) return; const a = await st.account(); await openText(JSON.stringify(await st.api.req('GET', `/accounts/${a.id}/r2/buckets/${encodeURIComponent(n)}`), null, 2), 'json'); });

  // ---- backup / restore ----
  reg('backupZone', async (arg?: any) => { await needToken(); await backupZone(st, arg); });
  reg('backupAllZones', async () => { await needToken(); await backupAll(st); });
  reg('restoreZone', async (arg?: any) => { await needToken(); await restoreZone(st, arg); });
  reg('openSnapshots', () => vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(snapshotDir(st))));

  // ---- project tools ----
  reg('analyzeProject', analyzeProject);
  reg('deployWorker', async () => { await needToken(); await deployWorker(st); });
  reg('devWorker', async () => { await needToken(); await devWorker(st); });
  reg('tailWorker', async (arg?: any) => { await needToken(); await tailWorker(st, arg); });
  reg('deployPages', async () => { await needToken(); await deployPages(st); });
  reg('showOperations', () => st.out.show());
}

export function deactivate() {}
