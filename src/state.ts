import * as vscode from 'vscode';
import { CfApi } from './api';

export interface Zone {
  id: string; name: string; status: string; paused: boolean; type: string;
  name_servers?: string[]; original_name_servers?: string[]; plan?: { name: string };
  account: { id: string; name: string };
}
export interface Account { id: string; name: string }
export interface Op { t: string; action: string; target: string; ok: boolean; detail?: string }

export class State {
  readonly api: CfApi;
  readonly out = vscode.window.createOutputChannel('Cloudflare Tools');
  private _ch = new vscode.EventEmitter<void>();
  readonly onDidChange = this._ch.event;
  private zoneCache?: Zone[];

  constructor(readonly ctx: vscode.ExtensionContext) {
    this.api = new CfApi(() => this.token());
    this.syncContext();
  }

  // ---------- profiles & token ----------
  profiles(): string[] { return this.ctx.globalState.get<string[]>('cf.profiles', []); }
  active(): string | undefined {
    const a = this.ctx.globalState.get<string>('cf.active'); const p = this.profiles();
    return a && p.includes(a) ? a : p[0];
  }
  token() { const a = this.active(); return Promise.resolve(a ? this.ctx.secrets.get('cf.token.' + a) : undefined); }
  hasToken() { return this.profiles().length > 0; }
  syncContext() { vscode.commands.executeCommand('setContext', 'cloudflareTools.hasToken', this.hasToken()); }

  async addProfile(name: string, token: string) {
    await this.ctx.secrets.store('cf.token.' + name, token);
    const p = this.profiles(); if (!p.includes(name)) p.push(name);
    await this.ctx.globalState.update('cf.profiles', p);
    await this.switchProfile(name);
  }
  async removeProfile(name: string) {
    await this.ctx.secrets.delete('cf.token.' + name);
    await this.ctx.globalState.update('cf.profiles', this.profiles().filter(x => x !== name));
    await this.ctx.globalState.update('cf.active', undefined);
    await this.ctx.globalState.update('cf.account', undefined);
    this.zoneCache = undefined; this.syncContext(); this._ch.fire();
  }
  async switchProfile(name: string) {
    await this.ctx.globalState.update('cf.active', name);
    await this.ctx.globalState.update('cf.account', undefined);
    this.zoneCache = undefined; this.syncContext(); this._ch.fire();
  }
  invalidate() { this.zoneCache = undefined; this._ch.fire(); }

  async verifyToken(token: string): Promise<string> {
    try {
      const r = await this.api.req<any>('GET', '/user/tokens/verify', { token });
      return `Token is ${r.status}`;
    } catch (e1: any) {
      // account-owned tokens cannot use /user/tokens/verify; fall back to listing accounts
      const accs = await this.api.req<any[]>('GET', '/accounts', { token, query: { per_page: 5 } });
      return `Token works (${accs.length} account(s) visible)`;
    }
  }

  // ---------- accounts & zones ----------
  async accounts(): Promise<Account[]> {
    try { return await this.api.list<Account>('/accounts'); }
    catch {
      const zs = await this.zones(true);
      const m = new Map<string, Account>(); zs.forEach(z => m.set(z.account.id, z.account));
      return [...m.values()];
    }
  }
  async account(): Promise<Account> {
    const saved = this.ctx.globalState.get<Account>('cf.account');
    if (saved) return saved;
    const accs = await this.accounts();
    if (!accs.length) throw new Error('No Cloudflare accounts are visible to this token.');
    let acc = accs[0];
    if (accs.length > 1) {
      const pick = await vscode.window.showQuickPick(accs.map(a => ({ label: a.name, description: a.id, a })), { placeHolder: 'Select a Cloudflare account' });
      if (!pick) throw new Error('No account selected.');
      acc = pick.a;
    }
    await this.ctx.globalState.update('cf.account', acc);
    return acc;
  }
  async setAccount(acc: Account) { await this.ctx.globalState.update('cf.account', acc); this.zoneCache = undefined; this._ch.fire(); }

  async zones(force = false): Promise<Zone[]> {
    if (!force && this.zoneCache) return this.zoneCache;
    let zs = await this.api.list<Zone>('/zones');
    const saved = this.ctx.globalState.get<Account>('cf.account');
    if (saved) { const f = zs.filter(z => z.account?.id === saved.id); if (f.length) zs = f; }
    return (this.zoneCache = zs);
  }
  async zone(id: string): Promise<Zone> {
    const z = (await this.zones()).find(x => x.id === id);
    return z ?? (await this.api.req<Zone>('GET', `/zones/${id}`));
  }

  // ---------- operation log ----------
  log(action: string, target: string, ok = true, detail?: string) {
    const ops = this.ctx.globalState.get<Op[]>('cf.ops', []);
    ops.unshift({ t: new Date().toISOString(), action, target, ok, detail });
    this.ctx.globalState.update('cf.ops', ops.slice(0, 200));
    this.out.appendLine(`[${new Date().toISOString()}] ${ok ? 'OK  ' : 'FAIL'} ${action} — ${target}${detail ? ' — ' + detail : ''}`);
  }
  ops(): Op[] { return this.ctx.globalState.get<Op[]>('cf.ops', []); }
}
