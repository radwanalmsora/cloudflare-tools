import * as vscode from 'vscode';
import * as path from 'path';
import { Hit, parseWranglerLoose, scanSecrets, undeclaredEnvUsage, summarize } from './projectScan';
import { openText } from './util';

let diag: vscode.DiagnosticCollection | undefined;

export async function analyzeProject() {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) { vscode.window.showWarningMessage('Open a project folder first.'); return; }
  diag ??= vscode.languages.createDiagnosticCollection('cloudflare-tools');
  diag.clear();
  const rel = (u: vscode.Uri) => vscode.workspace.asRelativePath(u, false);
  const ex = '**/{node_modules,dist,.wrangler,.git,out,build}/**';
  const hits: Hit[] = [];
  const read = async (u: vscode.Uri) => Buffer.from(await vscode.workspace.fs.readFile(u)).toString('utf8');

  const cfgFiles = await vscode.workspace.findFiles('**/wrangler.{toml,json,jsonc}', ex, 10);
  const declared = new Set<string>();
  if (!cfgFiles.length) hits.push({ file: '', line: 1, level: 'info', area: 'Wrangler Setup', message: 'No wrangler.toml / wrangler.json(c) found — not a Workers/Pages project, or not configured yet.' });
  const dirs = new Map<string, number>();
  for (const u of cfgFiles) { const d = path.dirname(u.fsPath); dirs.set(d, (dirs.get(d) ?? 0) + 1); }
  for (const [d, n] of dirs) if (n > 1) hits.push({ file: rel(vscode.Uri.file(d)) + '/wrangler.*', line: 1, level: 'warning', area: 'Configuration', message: 'More than one Wrangler config file in the same folder; Wrangler uses only one (toml takes precedence).' });
  for (const u of cfgFiles) {
    const r = parseWranglerLoose(u.fsPath, await read(u));
    r.info.bindings.forEach(b => declared.add(b));
    r.hits.forEach(h => hits.push({ ...h, file: rel(u) }));
  }

  const srcFiles = await vscode.workspace.findFiles('**/*.{ts,tsx,js,jsx,mjs,cjs,json,toml,env,vars}', ex, 1500);
  const codeTexts: string[] = [];
  for (const u of srcFiles) {
    const name = path.basename(u.fsPath);
    if (/^(package-lock|pnpm-lock|yarn\.lock|tsconfig)/.test(name) || /\.d\.ts$/.test(name)) continue;
    const t = await read(u);
    if (t.length > 800_000) continue;
    hits.push(...scanSecrets(rel(u), t));
    if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(name)) { codeTexts.push(t); if (cfgFiles.length) hits.push(...undeclaredEnvUsage(rel(u), t, declared)); }
  }
  // .dev.vars / .env must be git-ignored
  for (const f of ['.dev.vars', '.env']) {
    if ((await vscode.workspace.findFiles(f, ex, 1)).length) {
      const gi = await vscode.workspace.findFiles('.gitignore', undefined, 1);
      const ignored = gi.length ? (await read(gi[0])).split(/\r?\n/).some(l => l.trim().replace(/^\//, '') === f || l.trim() === f + '*') : false;
      if (!ignored) hits.push({ file: f, line: 1, level: 'error', area: 'Security Scan', message: `${f} exists but is not listed in .gitignore — secrets could be committed.` });
    }
  }
  // dependencies (heuristic)
  const pkgs = await vscode.workspace.findFiles('package.json', ex, 1);
  if (pkgs.length) {
    const text = await read(pkgs[0]); let pkg: any = {}; try { pkg = JSON.parse(text); } catch { hits.push({ file: 'package.json', line: 1, level: 'error', area: 'Dependencies', message: 'package.json is not valid JSON.' }); }
    const blob = codeTexts.join('\n');
    for (const dep of Object.keys(pkg.dependencies ?? {})) if (!blob.includes(`'${dep}`) && !blob.includes(`"${dep}`) && !blob.includes(`\`${dep}`)) {
      const ln = text.split(/\r?\n/).findIndex(l => l.includes(`"${dep}"`)) + 1;
      hits.push({ file: 'package.json', line: Math.max(ln, 1), level: 'info', area: 'Dependencies', message: `"${dep}" is not imported by any scanned source file (heuristic — may be used by tooling/config).` });
    }
    if (cfgFiles.length && !pkg.devDependencies?.wrangler && !pkg.dependencies?.wrangler) hits.push({ file: 'package.json', line: 1, level: 'info', area: 'Dependencies', message: 'wrangler is not a dependency; "npx wrangler" will download it on each fresh machine. Consider pinning it as a devDependency.' });
  }

  // publish diagnostics
  const byFile = new Map<string, vscode.Diagnostic[]>();
  for (const h of hits) {
    if (!h.file) continue;
    const range = new vscode.Range(Math.max(h.line - 1, 0), 0, Math.max(h.line - 1, 0), 200);
    const d = new vscode.Diagnostic(range, h.message, h.level === 'error' ? vscode.DiagnosticSeverity.Error : h.level === 'warning' ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information);
    d.source = 'Cloudflare Tools · ' + h.area;
    (byFile.get(h.file) ?? byFile.set(h.file, []).get(h.file)!).push(d);
  }
  for (const [f, ds] of byFile) diag.set(vscode.Uri.joinPath(folder.uri, f), ds);

  const s = summarize(hits);
  const md = ['# PROJECT HEALTH', '', '| Area | Status | Issues |', '|---|---|---|', ...s.rows.map(r => `| ${r.area} | ${r.status} | ${r.count} |`), '', `**Total issues: ${s.total}**  (informational notes are listed but not counted)`, '',
    'Findings are also in the **Problems** panel — click one to jump to the line.', '', '> Rule-based static scan (regex), not a full TOML/JSONC/TypeScript parser. TypeScript compile errors: run `tsc --noEmit` (shown by VS Code itself).', '',
    ...hits.map(h => `- **${h.level.toUpperCase()}** · ${h.area} · \`${h.file || '(project)'}:${h.line}\` — ${h.message}`)].join('\n');
  await openText(md);
  vscode.commands.executeCommand('workbench.actions.view.problems');
}
