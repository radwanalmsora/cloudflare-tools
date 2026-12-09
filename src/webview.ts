import * as vscode from 'vscode';
import { randomBytes } from 'crypto';
import { State } from './state';

export type Handlers = Record<string, (args: any) => Promise<any> | any>;
const open = new Map<string, vscode.WebviewPanel>();

/** Opens (or reveals) a webview panel whose client script lives in media/<script>.js and talks to `handlers` via RPC. */
export function showPanel(st: State, key: string, title: string, script: string, init: any, handlers: Handlers): vscode.WebviewPanel {
  const existing = open.get(key);
  if (existing) { existing.reveal(); return existing; }
  const media = vscode.Uri.joinPath(st.ctx.extensionUri, 'media');
  const panel = vscode.window.createWebviewPanel('cloudflareTools', title, vscode.ViewColumn.Active, {
    enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media],
  });
  open.set(key, panel);
  panel.onDidDispose(() => open.delete(key));
  const w = panel.webview;
  const nonce = randomBytes(16).toString('hex');
  const u = (f: string) => w.asWebviewUri(vscode.Uri.joinPath(media, f));
  const initJson = JSON.stringify(init ?? {}).replace(/</g, '\\u003c');
  w.html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}' ${w.cspSource}; img-src ${w.cspSource} data:;">
<link rel="stylesheet" href="${u('styles.css')}"></head>
<body><div id="app"></div><div id="toast"></div>
<script nonce="${nonce}">window.INIT=${initJson};</script>
<script nonce="${nonce}" src="${u('common.js')}"></script>
<script nonce="${nonce}" src="${u(script)}"></script></body></html>`;
  w.onDidReceiveMessage(async (m: any) => {
    try {
      const h = handlers[m.cmd];
      if (!h) throw new Error('Unknown command: ' + m.cmd);
      w.postMessage({ id: m.id, ok: true, result: await h(m.args) });
    } catch (e: any) {
      w.postMessage({ id: m.id, ok: false, error: String(e?.message ?? e) });
    }
  });
  return panel;
}
