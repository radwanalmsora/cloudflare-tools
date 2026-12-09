import * as vscode from 'vscode';
import { State } from '../state';
import { showPanel } from '../webview';
import { confirm, saveText } from '../util';
import { toCsv } from '../csv';
import { dangerOf } from '../sqlGuard';

export async function openD1(st: State, dbId: string) {
  const acc = await st.account();
  const base = `/accounts/${acc.id}/d1/database/${dbId}`;
  const info = await st.api.req<any>('GET', base);
  const name: string = info.name;
  const hk = 'cf.d1history';
  showPanel(st, 'd1:' + dbId, `D1 · ${name}`, 'd1.js', { db: { id: dbId, name, size: info.file_size, tables: info.num_tables, version: info.version }, history: st.ctx.globalState.get<string[]>(hk, []) }, {
    tables: async () => (await st.api.req<any[]>('POST', `${base}/query`, { body: { sql: "SELECT name, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name" } }))[0].results,
    query: async ({ sql }: { sql: string }) => {
      if (!sql.trim()) throw new Error('Enter a SQL statement.');
      const d = dangerOf(sql);
      if (d.drop || d.deleteAll) {
        const typed = await vscode.window.showInputBox({ title: `Destructive SQL on "${name}"`, prompt: `${d.drop ? 'DROP/TRUNCATE' : 'DELETE without WHERE'} detected. Type the database name (${name}) to run it.`, ignoreFocusOut: true });
        if (typed !== name) return { cancelled: true };
      } else if (d.write && /^\s*(delete|update|alter)\b/im.test(sql)) {
        if (!(await confirm('Run write query', sql.slice(0, 600), 'Run'))) return { cancelled: true };
      }
      const t0 = Date.now();
      const res = await st.api.req<any[]>('POST', `${base}/query`, { body: { sql } });
      const hist = [sql.trim(), ...st.ctx.globalState.get<string[]>(hk, []).filter(x => x !== sql.trim())].slice(0, 50);
      await st.ctx.globalState.update(hk, hist);
      st.log('d1.query', name, true, sql.replace(/\s+/g, ' ').slice(0, 120));
      return { ms: Date.now() - t0, results: res.map(r => ({ rows: r.results ?? [], meta: r.meta })), history: hist };
    },
    exportRows: async ({ rows, format }: { rows: any[]; format: 'csv' | 'json' }) => {
      if (!rows.length) throw new Error('No rows to export.');
      if (format === 'json') await saveText(`${name}-result.json`, JSON.stringify(rows, null, 2), { JSON: ['json'] });
      else { const cols = Object.keys(rows[0]); await saveText(`${name}-result.csv`, toCsv([cols, ...rows.map(r => cols.map(c => r[c]))]), { CSV: ['csv'] }); }
    },
  });
}
