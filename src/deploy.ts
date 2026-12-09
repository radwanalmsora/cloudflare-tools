import * as vscode from 'vscode';
import * as path from 'path';
import { State } from './state';
import { confirm } from './util';

async function wsFolder(): Promise<vscode.WorkspaceFolder | undefined> {
  const f = vscode.workspace.workspaceFolders;
  if (!f?.length) { vscode.window.showWarningMessage('Open a folder that contains your Worker / Pages project first.'); return; }
  if (f.length === 1) return f[0];
  return vscode.window.showWorkspaceFolderPick({ placeHolder: 'Project folder' });
}

async function term(st: State, folder: vscode.WorkspaceFolder, name: string) {
  const token = await st.token();
  if (!token) throw new Error('No API token configured.');
  const env: Record<string, string> = { CLOUDFLARE_API_TOKEN: token };
  try { env.CLOUDFLARE_ACCOUNT_ID = (await st.account()).id; } catch { /* optional */ }
  const t = vscode.window.createTerminal({ name, cwd: folder.uri.fsPath, env });
  t.show(); return t;
}
const wr = () => vscode.workspace.getConfiguration('cloudflareTools').get('wranglerCommand', 'npx wrangler');

export async function deployWorker(st: State) {
  const f = await wsFolder(); if (!f) return;
  const env = await vscode.window.showInputBox({ prompt: 'Wrangler environment (leave empty for default / production)', placeHolder: 'staging' });
  if (env === undefined) return;
  const cmd = `${wr()} deploy${env ? ` --env ${env}` : ''}`;
  if (!(await confirm('Deploy Worker', `Runs in ${f.uri.fsPath}:\n${cmd}\n\nThis publishes the Worker to your Cloudflare account${env ? ` (environment: ${env})` : ''}.`, 'Deploy'))) return;
  (await term(st, f, 'Cloudflare Deploy')).sendText(cmd); st.log('deploy.worker', path.basename(f.uri.fsPath), true, cmd);
}
export async function devWorker(st: State) {
  const f = await wsFolder(); if (!f) return; (await term(st, f, 'Wrangler Dev')).sendText(`${wr()} dev`); st.log('dev.worker', path.basename(f.uri.fsPath));
}
export async function tailWorker(st: State, arg?: any) {
  const name = typeof arg === 'string' ? arg : arg?.data?.name ?? await vscode.window.showInputBox({ prompt: 'Worker name to tail' });
  if (!name) return;
  const f = await wsFolder(); if (!f) return;
  (await term(st, f, `Tail ${name}`)).sendText(`${wr()} tail ${name} --format pretty`); st.log('tail', name);
}
export async function deployPages(st: State) {
  const f = await wsFolder(); if (!f) return;
  const dir = await vscode.window.showInputBox({ prompt: 'Directory to upload (relative to the project folder)', value: 'dist' }); if (!dir) return;
  const accounts = await st.account();
  const projects = await st.api.list<any>(`/accounts/${accounts.id}/pages/projects`, {}, 10);
  const pick = await vscode.window.showQuickPick([...projects.map(p => ({ label: p.name })), { label: '$(add) New project name…' }], { placeHolder: 'Pages project' }); if (!pick) return;
  let project = pick.label;
  if (project.startsWith('$(add)')) { const n = await vscode.window.showInputBox({ prompt: 'New Pages project name (lowercase letters, digits, hyphens)' }); if (!n) return; project = n; }
  const branch = await vscode.window.showInputBox({ prompt: 'Branch (production branch deploys to production, others create a preview)', value: 'main' }); if (!branch) return;
  const cmd = `${wr()} pages deploy ${JSON.stringify(dir)} --project-name ${project} --branch ${branch}`;
  if (!(await confirm('Deploy to Pages', `Runs in ${f.uri.fsPath}:\n${cmd}`, 'Deploy'))) return;
  (await term(st, f, 'Pages Deploy')).sendText(cmd); st.log('deploy.pages', project, true, cmd);
}
