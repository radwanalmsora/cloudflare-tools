import * as vscode from 'vscode';
import { State } from './state';

export class Node extends vscode.TreeItem {
  constructor(label: string, public kind: string, collapsible = vscode.TreeItemCollapsibleState.None, public data: any = {}) {
    super(label, collapsible);
    this.contextValue = kind;
  }
}
const T = vscode.TreeItemCollapsibleState;
const icon = (id: string) => new vscode.ThemeIcon(id);

export class CloudTree implements vscode.TreeDataProvider<Node> {
  private _e = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._e.event;
  constructor(private st: State) { st.onDidChange(() => this._e.fire()); }
  refresh() { this.st.invalidate(); }
  getTreeItem(n: Node) { return n; }

  async getChildren(n?: Node): Promise<Node[]> {
    if (!this.st.hasToken()) return [];
    try {
      if (!n) return this.root();
      return await this.children(n);
    } catch (e: any) {
      const m = new Node(`Error: ${e.message}`, 'error'); m.iconPath = icon('warning'); m.tooltip = e.message; return [m];
    }
  }

  private async root(): Promise<Node[]> {
    let acc = this.st.ctx.globalState.get<any>('cf.account');
    const top: Node[] = [];
    const prof = new Node(`Profile: ${this.st.active()}${acc ? ' · ' + acc.name : ''}`, 'profile'); prof.iconPath = icon('account'); prof.command = { command: 'cloudflareTools.switchAccount', title: 'Switch account' }; top.push(prof);
    const dash = new Node('Dashboard', 'dash'); dash.iconPath = icon('dashboard'); dash.command = { command: 'cloudflareTools.openDashboard', title: 'Open' }; top.push(dash);
    for (const [label, kind, ic] of [['Domains', 'cat-zones', 'globe'], ['Workers', 'cat-workers', 'zap'], ['Pages', 'cat-pages', 'rocket'], ['KV', 'cat-kv', 'key'], ['D1', 'cat-d1', 'database'], ['R2', 'cat-r2', 'package']]) {
      const c = new Node(label, kind, T.Collapsed); c.iconPath = icon(ic); top.push(c);
    }
    return top;
  }

  private async children(n: Node): Promise<Node[]> {
    const acc = n.kind !== 'cat-zones' && n.kind !== 'zone' ? await this.st.account() : undefined;
    const a = acc ? `/accounts/${acc.id}` : '';
    const api = this.st.api;
    switch (n.kind) {
      case 'cat-zones': return (await this.st.zones()).map(z => {
        const x = new Node(z.name, 'zone', T.Collapsed, { zoneId: z.id }); x.description = z.paused ? 'paused' : z.status;
        x.iconPath = new vscode.ThemeIcon(z.status === 'active' && !z.paused ? 'pass' : 'warning', z.status === 'active' && !z.paused ? undefined : new vscode.ThemeColor('list.warningForeground')); return x;
      });
      case 'zone': return ([['DNS Records', 'cloudflareTools.openDns', 'list-tree'], ['SSL/TLS', 'cloudflareTools.openSsl', 'lock'], ['Cache & Performance', 'cloudflareTools.openCache', 'dashboard'], ['Security', 'cloudflareTools.openSecurity', 'shield']] as const).map(([l, c, i]) => {
        const x = new Node(l, 'zone-tool', T.None, n.data); x.iconPath = icon(i); x.command = { command: c, title: l, arguments: [n.data.zoneId] }; return x;
      });
      case 'cat-workers': return (await api.req<any[]>('GET', `${a}/workers/scripts`)).map(w => { const x = new Node(w.id, 'worker', T.None, { name: w.id }); x.description = w.modified_on ? new Date(w.modified_on).toLocaleDateString() : ''; x.iconPath = icon('symbol-event'); x.command = { command: 'cloudflareTools.showWorker', title: 'Show', arguments: [w.id] }; return x; });
      case 'cat-pages': return (await api.list<any>(`${a}/pages/projects`, {}, 10)).map(p => { const x = new Node(p.name, 'pages', T.None, { name: p.name }); x.description = p.latest_deployment?.latest_stage?.status ?? ''; x.iconPath = icon('browser'); x.command = { command: 'cloudflareTools.openPages', title: 'Open', arguments: [p.name] }; return x; });
      case 'cat-kv': return (await api.list<any>(`${a}/storage/kv/namespaces`, {}, 100)).map(k => { const x = new Node(k.title, 'kv', T.None, { id: k.id, title: k.title }); x.iconPath = icon('symbol-key'); x.tooltip = k.id; x.command = { command: 'cloudflareTools.openKv', title: 'Browse', arguments: [k.id] }; return x; });
      case 'cat-d1': return (await api.list<any>(`${a}/d1/database`, {}, 100)).map(d => { const x = new Node(d.name, 'd1', T.None, { id: d.uuid, name: d.name }); x.iconPath = icon('database'); x.tooltip = d.uuid; x.command = { command: 'cloudflareTools.openD1', title: 'SQL', arguments: [d.uuid] }; return x; });
      case 'cat-r2': return (await api.req<any>('GET', `${a}/r2/buckets`)).buckets.map((b: any) => { const x = new Node(b.name, 'r2', T.None, { name: b.name }); x.description = b.location ?? ''; x.iconPath = icon('archive'); x.command = { command: 'cloudflareTools.showR2', title: 'Info', arguments: [b.name] }; return x; });
    }
    return [];
  }
}
