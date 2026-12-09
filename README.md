<p align="center"><img src="media/banner.png" alt="Cloudflare Tools" width="100%"></p>

# Cloudflare Tools for VS Code

Manage your Cloudflare account from the editor: **DNS, SSL/TLS, cache, security settings, Workers, Pages, KV, D1 and R2** — with previews, risk analysis and snapshots before anything destructive happens.

> **Unofficial** community extension. Not affiliated with, sponsored or endorsed by Cloudflare, Inc. "Cloudflare" is a trademark of Cloudflare, Inc.
> **Version 0.1.0** — every button in this release calls the real Cloudflare API (or Wrangler). Features that are not built yet are listed in [ROADMAP.md](ROADMAP.md), not shown as dead buttons.

## Getting started

1. Create an **API Token** at *dash.cloudflare.com → My Profile → API Tokens* (use the narrowest permissions you need — see below).
2. Open the **Cloudflare** icon in the Activity Bar → **Add API Token** (or run `Cloudflare: Add / Update API Token`).
3. Your token is stored in VS Code **SecretStorage** (OS keychain). It is never written to settings, logs or snapshots.

### Suggested token permissions

| You want to use | Permission |
|---|---|
| Domains, DNS | Zone → Zone: Read, Zone → DNS: Edit |
| SSL/TLS, Cache, Security settings | Zone → Zone Settings: Edit, Zone → SSL and Certificates: Read, Zone → Cache Purge: Purge, Zone → Firewall Services: Edit |
| Workers | Account → Workers Scripts: Edit, Zone → Workers Routes: Read |
| Pages | Account → Cloudflare Pages: Edit |
| KV / D1 / R2 | Account → Workers KV Storage: Edit, D1: Edit, Workers R2 Storage: Edit |
| Account list | Account → Account Settings: Read |

Sections your token cannot access simply show the API's error message.

## What is included in 0.1.0

![Architecture](media/architecture.png)

| Area | What works |
|---|---|
| **Dashboard** | Zones with status/plan/nameservers, counts of Workers, Pages, KV, D1, R2, per-section refresh, optional auto-refresh, **Account Health** score built from real zone settings, local operation history |
| **DNS Manager** | Search/filter, add, edit (with before→after preview), duplicate, delete, proxy toggle, TTL, comments, A/AAAA/CNAME/MX/TXT/NS/SRV/CAA/PTR, **CSV / JSON import & export**, **BIND zone import & export** (via Cloudflare), batch create, duplicate/invalid-record validation, **compare two zones** |
| **Change Intelligence** | Before deleting a DNS record: risk level (LOW/MEDIUM/HIGH) from real data — proxied?, apex?, MX/NS/SPF/DKIM?, CNAMEs pointing at it?, Worker routes using the hostname? — and an optional automatic snapshot |
| **SSL/TLS** | Encryption mode, Always HTTPS, rewrites, min TLS, TLS 1.3, HSTS editor, edge-certificate packs, **live TLS probe** (real certificate expiry), diagnostic report |
| **Cache & Performance** | Purge everything / URLs / hostnames / prefixes / tags, bulk purge across many zones, Development Mode, cache level, browser TTL, Brotli, Early Hints, HTTP/3, Rocket Loader, **Cache Inspector** (reads real response headers) |
| **Security** | Security level, Browser Integrity Check, Bot Fight Mode, **IP Access Rules** (add/remove/import/export), Security Analyzer that separates *confirmed issues* from *recommendations* |
| **Workers** | List, details (settings, deployments, cron, routes), delete, **deploy / dev / live tail through Wrangler** in an integrated terminal |
| **Pages** | Deployments, retry, **rollback**, delete, build logs, trigger deploy, custom domains, environment variables, `wrangler pages deploy` |
| **KV** | Namespaces create/delete, browse keys (pagination, prefix), view/edit/add/delete values with TTL & metadata, JSON import/export |
| **D1** | Create/delete databases, table browser + schema, SQL editor with results grid, history, CSV/JSON export, **typed-name confirmation for DROP / DELETE-without-WHERE** |
| **R2** | List/create/delete buckets, bucket info |
| **API Explorer** | Any endpoint with any method, confirmation for non-GET, response/headers, copy as cURL, save JSON |
| **Backup & Restore** | Snapshot DNS + zone settings (+ IP rules, routes), restore missing DNS records and supported settings with a preview, back up all zones |
| **Project Analyzer** | Wrangler config checks, placeholder IDs, undeclared `env.*` bindings, hard-coded secrets, `.dev.vars`/`.env` not git-ignored, unused dependencies — shown in the **Problems** panel with jump-to-line |
| **Profiles** | Several tokens (profiles) and accounts, quick switching |

![Safety pipeline](media/safety.png)

## Honest limitations (0.1.0)

* **WAF custom rules / rate limiting / managed rulesets, Cache Rules, Analytics charts, R2 object browser, Zero Trust, audit logs, alerts, AI assistant** are not in 0.1.0 — see [ROADMAP.md](ROADMAP.md).
* Snapshots are **partial** by nature: certificates, rulesets, Workers code and Zero Trust cannot be restored from JSON. Restore only *creates missing* DNS records and re-applies a supported subset of settings; it never deletes.
* The Project Analyzer is **rule/regex based**, not a full TOML/JSONC/TypeScript parser.
* Plan limits apply: some purge modes, bot settings and certificate details are not available on every plan; Cloudflare's error message is shown.
* Desktop VS Code (Windows, macOS, Linux) and remote workspaces (SSH, WSL, Dev Containers, Codespaces). The browser-based VS Code (vscode.dev) is not supported yet.
* UI language is English; Arabic documentation is in [README.ar.md](README.ar.md).

## Commands

Open the Command Palette and type **Cloudflare**. Everything is also reachable from the Cloudflare Activity Bar view (right-click items for delete/backup actions).

## Settings

| Setting | Default | Description |
|---|---|---|
| `cloudflareTools.autoRefreshSeconds` | `0` | Dashboard auto-refresh interval (0 = off) |
| `cloudflareTools.snapshotBeforeDestructive` | `true` | Offer a snapshot when deleting DNS records |
| `cloudflareTools.wranglerCommand` | `npx wrangler` | Command used for deploy / dev / tail |

## Privacy & safety

* Requests go only to `api.cloudflare.com` (plus the site you ask the Cache Inspector / TLS probe to check).
* No telemetry.
* Every write/delete shows a native confirmation with the exact change. Deploy commands run in a visible terminal that receives the token only as an environment variable for that terminal.

## Development

```bash
npm install
npm run typecheck && npm test
npm run build          # bundles to dist/extension.js
npm run package        # creates a .vsix
```

Architecture: plain TypeScript extension host + dependency-free HTML/JS webviews (`media/*.js`) talking to the host through a small RPC layer. Pure logic (CSV, DNS validation, Change Intelligence, analyzers, SQL guard) is unit-tested with Vitest.

## License

MIT
