import * as vscode from 'vscode';
import { State } from '../state';
import { showPanel } from '../webview';
import { analyzeZone } from '../analyze';
import { pool } from '../util';

export async function openDashboard(st: State) {
  const acc = await st.account();
  const a = `/accounts/${acc.id}`;
  const cfg = vscode.workspace.getConfiguration('cloudflareTools');
  showPanel(st, 'dashboard', 'Cloudflare Dashboard', 'dashboard.js', { account: acc, refresh: cfg.get<number>('autoRefreshSeconds', 0) }, {
    accounts: async () => ({ current: acc, all: await st.accounts() }),
    zones: async () => (await st.zones(true)).map(z => ({ id: z.id, name: z.name, status: z.status, paused: z.paused, plan: z.plan?.name, ns: z.name_servers, type: z.type })),
    analyze: async ({ zoneId }: { zoneId: string }) => {
      const z = await st.zone(zoneId);
      const arr = await st.api.req<any[]>('GET', `/zones/${zoneId}/settings`);
      return analyzeZone(z, Object.fromEntries(arr.map(s => [s.id, s.value])));
    },
    analyzeAll: async () => {
      const zs = await st.zones();
      return pool(zs, 4, async z => {
        try { const arr = await st.api.req<any[]>('GET', `/zones/${z.id}/settings`); return { id: z.id, name: z.name, findings: analyzeZone(z, Object.fromEntries(arr.map(s => [s.id, s.value]))) }; }
        catch (e: any) { return { id: z.id, name: z.name, error: e.message, findings: [] }; }
      });
    },
    workers: async () => (await st.api.req<any[]>('GET', `${a}/workers/scripts`)).map(w => ({ name: w.id, modified: w.modified_on, created: w.created_on, usage: w.usage_model })),
    pages: async () => (await st.api.list<any>(`${a}/pages/projects`, {}, 10)).map(p => ({ name: p.name, domains: p.domains, latest: p.latest_deployment?.environment, status: p.latest_deployment?.latest_stage?.status, modified: p.latest_deployment?.modified_on })),
    kv: async () => (await st.api.list<any>(`${a}/storage/kv/namespaces`, {}, 100)).map(n => ({ id: n.id, title: n.title })),
    d1: async () => (await st.api.list<any>(`${a}/d1/database`, {}, 100)).map(d => ({ id: d.uuid, name: d.name, created: d.created_at, version: d.version })),
    r2: async () => (await st.api.req<any>('GET', `${a}/r2/buckets`)).buckets.map((b: any) => ({ name: b.name, created: b.creation_date, location: b.location })),
    ops: async () => st.ops().slice(0, 30),
    open: async ({ cmd, id }: { cmd: string; id: string }) => { await vscode.commands.executeCommand(cmd, id); },
  });
}
