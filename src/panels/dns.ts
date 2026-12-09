import * as vscode from 'vscode';
import * as fs from 'fs';
import { State, Zone } from '../state';
import { showPanel } from '../webview';
import { confirm, saveText } from '../util';
import { DnsRecord, csvToRecords, normalizeImport, recordPayload, recordsToCsv, assessDelete, diffRecord, validateRecords, DNS_TYPES } from '../dnsLogic';
import { snapshotZone } from '../backup';

export function openDns(st: State, zone: Zone) {
  const base = `/zones/${zone.id}/dns_records`;
  const load = () => st.api.list<DnsRecord>(base, {}, 500);
  showPanel(st, 'dns:' + zone.id, `DNS · ${zone.name}`, 'dns.js', { zone: { id: zone.id, name: zone.name }, types: DNS_TYPES }, {
    list: load,
    validate: async () => validateRecords(await load()),

    save: async ({ id, record }: { id?: string; record: DnsRecord }) => {
      const payload = recordPayload(record);
      if (id) {
        const cur = await st.api.req<any>('GET', `${base}/${id}`);
        const diff = diffRecord(cur, { ...cur, ...payload });
        if (!diff.length) return { changed: false };
        if (!(await confirm('DNS Change Preview', `${cur.type} ${cur.name}\n\n${diff.join('\n')}`, 'Apply change'))) return { cancelled: true };
        await st.api.req('PATCH', `${base}/${id}`, { body: payload });
        st.log('dns.update', `${cur.type} ${cur.name}`, true, diff.join('; '));
      } else {
        if (!(await confirm('DNS Change Preview', `Create ${payload.type} ${payload.name}\n→ ${payload.content ?? JSON.stringify(payload.data)}\nTTL: ${payload.ttl === 1 ? 'Auto' : payload.ttl}${payload.proxied ? '  (proxied)' : ''}`, 'Create'))) return { cancelled: true };
        await st.api.req('POST', base, { body: payload });
        st.log('dns.create', `${payload.type} ${payload.name}`);
      }
      return { changed: true };
    },

    toggleProxy: async ({ id, proxied }: { id: string; proxied: boolean }) => {
      await st.api.req('PATCH', `${base}/${id}`, { body: { proxied } });
      st.log('dns.proxy', id, true, String(proxied));
    },

    remove: async ({ id }: { id: string }) => {
      const all = await load();
      const rec = all.find(r => r.id === id); if (!rec) throw new Error('Record no longer exists.');
      let routes: string[] = [];
      try { routes = (await st.api.req<any[]>('GET', `/zones/${zone.id}/workers/routes`)).map(r => r.pattern); } catch { /* token may lack Workers permission */ }
      const imp = assessDelete(rec, all, zone.name, routes);
      const detail = `Operation: Delete DNS Record\nTarget: ${rec.type} ${rec.name} → ${rec.content}\nRisk level: ${imp.risk}\n\nDetected:\n${imp.detected.map(d => '• ' + d).join('\n')}\n\nRecommended action: ${imp.recommendation}`;
      const wantSnap = vscode.workspace.getConfiguration('cloudflareTools').get('snapshotBeforeDestructive', true);
      const buttons = wantSnap ? ['Snapshot & Delete', 'Delete without snapshot'] : ['Delete'];
      const choice = await vscode.window.showWarningMessage(`CHANGE INTELLIGENCE — risk ${imp.risk}`, { modal: true, detail }, ...buttons);
      if (!choice) return { cancelled: true };
      if (choice === 'Snapshot & Delete') await snapshotZone(st, zone, `before-delete ${rec.name}`);
      await st.api.req('DELETE', `${base}/${id}`);
      st.log('dns.delete', `${rec.type} ${rec.name}`, true, `risk ${imp.risk}`);
      return { deleted: true };
    },

    exportAs: async ({ format }: { format: 'csv' | 'json' | 'bind' }) => {
      if (format === 'bind') { const t = await st.api.text('GET', `${base}/export`); await saveText(`${zone.name}.zone`, t); return; }
      const recs = await load();
      if (format === 'csv') await saveText(`${zone.name}-dns.csv`, recordsToCsv(recs), { CSV: ['csv'] });
      else await saveText(`${zone.name}-dns.json`, JSON.stringify(recs.map(r => ({ type: r.type, name: r.name, content: r.content, ttl: r.ttl, proxied: r.proxied, priority: r.priority, comment: r.comment, data: r.data })), null, 2), { JSON: ['json'] });
      st.log('dns.export', zone.name, true, format);
    },

    importFile: async () => {
      const u = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { 'DNS files': ['csv', 'json', 'txt', 'zone', 'bind'] } });
      if (!u) return { cancelled: true };
      const text = fs.readFileSync(u[0].fsPath, 'utf8');
      const ext = u[0].fsPath.split('.').pop()!.toLowerCase();
      if (ext === 'csv' || ext === 'json') {
        const recs = ext === 'csv' ? csvToRecords(text) : normalizeImport(JSON.parse(text));
        if (!recs.length) throw new Error('No records found in the file.');
        const existing = await load();
        const k = (r: DnsRecord) => [r.type, r.name.toLowerCase(), r.content].join('|');
        const have = new Set(existing.map(k));
        const fresh = recs.filter(r => !have.has(k(r)));
        const skipped = recs.length - fresh.length;
        if (!fresh.length) return { created: 0, skipped };
        const detail = `${fresh.length} record(s) will be created, ${skipped} duplicate(s) skipped.\n\n` + fresh.slice(0, 15).map(r => `+ ${r.type} ${r.name} → ${r.content || JSON.stringify(r.data)}`).join('\n') + (fresh.length > 15 ? `\n… and ${fresh.length - 15} more` : '');
        if (!(await confirm('Import preview', detail, 'Import'))) return { cancelled: true };
        for (let i = 0; i < fresh.length; i += 100) await st.api.req('POST', `${base}/batch`, { body: { posts: fresh.slice(i, i + 100).map(recordPayload) } });
        st.log('dns.import', zone.name, true, `${fresh.length} created`);
        return { created: fresh.length, skipped };
      }
      // BIND zone file → Cloudflare's own importer
      if (!(await confirm('Import BIND zone file', `The file will be parsed by Cloudflare and its records added to ${zone.name}. Existing records are kept.`, 'Import'))) return { cancelled: true };
      const form = new FormData();
      form.append('file', new Blob([text], { type: 'text/plain' }), 'zone.txt');
      form.append('proxied', 'false');
      const r = await st.api.req<any>('POST', `${base}/import`, { form });
      st.log('dns.import', zone.name, true, 'BIND');
      return { created: r.recs_added, parsed: r.total_records_parsed };
    },
  });
}
