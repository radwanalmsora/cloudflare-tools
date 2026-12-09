# Roadmap & coverage of the original specification

Legend: ✅ implemented and wired to real APIs · 🟡 partly implemented (what is missing is listed) · ⏭ planned (not shown in the UI until it works)

| # | Module | 0.1.0 | Missing / next |
|---|---|---|---|
| 1 | Command Center / Dashboard | 🟡 | Resource usage numbers, alerts feed, per-zone SSL column (use *Analyze all zones*) → 0.2 |
| 2 | DNS Management | ✅ | — (PTR works; record-level TTL bulk edit via CSV re-import) |
| 3 | Security Center | 🟡 | WAF custom rules, rate limiting, managed rulesets, rule templates, rule-conflict detection (Rulesets API) → 0.2 |
| 4 | SSL/TLS Manager | ✅ | Certificate details are limited to what the API/TLS probe reports |
| 5 | Cache & Performance | 🟡 | Cache Rules CRUD (Rulesets API) → 0.2; Image Optimization settings → 0.3 |
| 6 | Analytics & Traffic | ⏭ | GraphQL Analytics API dashboards, period comparison, Traffic Monitor → 0.2 |
| 7 | Workers Studio | 🟡 | Create/edit code in-editor, secrets/variables/bindings editor, rollback, wrangler.toml-aware editing → 0.2 (secrets today: `wrangler secret put` in the terminal) |
| 8 | Pages Manager | 🟡 | Create project wizard (Git integration) → 0.2 |
| 9 | R2 Storage Manager | 🟡 | Buckets done; **object browser/upload/download/presigned URLs/CORS/lifecycle** need the S3-compatible API (SigV4 + R2 keys) → 0.3 |
| 10 | D1 Manager | 🟡 | Syntax highlighting & autocomplete in the editor, migrations UI (use Wrangler), D1 export/backup → 0.2 |
| 11 | KV Manager | ✅ | — |
| 12 | Zero Trust & Access | ⏭ | 0.3 |
| 13 | Configuration Analyzer | 🟡 | Real TOML/JSONC parser, TypeScript-aware binding check, quick-fixes → 0.2 |
| 14 | Deployment Center | 🟡 | Version comparison, environment manager UI → 0.2 (deploy/dev/tail, Pages rollback & logs exist) |
| 15 | API Explorer | 🟡 | Endpoint browser/search from the Cloudflare OpenAPI schema → 0.2 |
| 16 | Logs & Monitoring | 🟡 | Live tail (Wrangler) + local operation log exist; audit logs, search/filter UI → 0.2; background alerts need an external service → 0.3 |
| 17 | AI Assistant (optional) | ⏭ | Bring-your-own-key providers → 0.3 |
| 18 | Backup & Recovery | 🟡 | D1 export, snapshot diff, scheduled backups → 0.2 |
| 19 | Multi-Account / Multi-Zone | 🟡 | Profiles, account switch, bulk purge exist; generic bulk operations with preview → 0.2 |
| 20 | Developer Productivity | 🟡 | Command Palette + operation log exist; templates, snippets, docs search, error-code explorer → 0.2/0.3 |
| 21 | Change Intelligence | 🟡 | Implemented for DNS delete; extend to DNS edit, SSL mode, cache purge, Worker delete → 0.2 |

### Technology choices in 0.1.0 vs. the proposal

React, Tailwind, Zustand, SQLite and Zod were **not** used yet: plain HTML/JS webviews keep the build dependency-free, fast to load and easy to review for a first release. They can be introduced in 0.2 when the larger dashboards (analytics, rule editors) justify them. Vitest and esbuild are used.
