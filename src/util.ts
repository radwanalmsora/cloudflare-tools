import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { State, Zone } from './state';

export async function confirm(message: string, detail: string, action = 'Apply'): Promise<boolean> {
  return (await vscode.window.showWarningMessage(message, { modal: true, detail }, action)) === action;
}

export async function saveText(defaultName: string, content: string, filters?: Record<string, string[]>) {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(require('os').homedir());
  const uri = await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.joinPath(root, defaultName), filters });
  if (!uri) return undefined;
  await vscode.workspace.fs.writeFile(uri, Buffer.from(content, 'utf8'));
  vscode.window.showInformationMessage(`Saved ${path.basename(uri.fsPath)}`);
  return uri;
}

export async function openText(content: string, language = 'markdown') {
  const doc = await vscode.workspace.openTextDocument({ content, language });
  await vscode.window.showTextDocument(doc, { preview: false });
}

export function snapshotDir(st: State, zoneName?: string): string {
  const d = path.join(st.ctx.globalStorageUri.fsPath, 'snapshots', zoneName ?? '');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export async function pickZone(st: State, arg?: any, placeHolder = 'Select a zone'): Promise<Zone | undefined> {
  const id = typeof arg === 'string' ? arg : arg?.data?.zoneId ?? arg?.data?.id;
  if (id) return st.zone(id);
  const zs = await st.zones();
  if (!zs.length) { vscode.window.showWarningMessage('No zones found for this account.'); return; }
  const p = await vscode.window.showQuickPick(zs.map(z => ({ label: z.name, description: z.status, z })), { placeHolder });
  return p?.z;
}

export function withProgress<T>(title: string, fn: (report: (m: string) => void) => Promise<T>): Thenable<T> {
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable: false }, p => fn(m => p.report({ message: m })));
}

export async function pool<T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { for (;;) { const k = i++; if (k >= items.length) return; out[k] = await fn(items[k], k); } }));
  return out;
}
