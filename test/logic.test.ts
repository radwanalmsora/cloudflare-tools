import { describe, it, expect } from 'vitest';
import { parseCsv, toCsv, csvToObjects } from '../src/csv';
import { csvToRecords, recordsToCsv, validateRecords, assessDelete, recordPayload, normalizeImport, relName } from '../src/dnsLogic';
import { analyzeZone } from '../src/analyze';
import { scanSecrets, parseWranglerLoose, undeclaredEnvUsage, summarize } from '../src/projectScan';
import { dangerOf } from '../src/sqlGuard';

describe('csv', () => {
  it('round-trips quotes, commas and newlines', () => {
    const rows = [['a', 'b,c', 'd"e', 'line1\nline2']];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
  it('maps header to objects', () => { expect(csvToObjects('Type,Name\nA,x.com\n')).toEqual([{ type: 'A', name: 'x.com' }]); });
});

describe('dns import/export', () => {
  it('imports CSV records', () => {
    const r = csvToRecords('type,name,content,ttl,proxied,priority\nMX,example.com,mail.example.com,300,,10\nA,www.example.com,192.0.2.1,1,true,\n');
    expect(r).toHaveLength(2);
    expect(r[0].priority).toBe(10);
    expect(r[1].proxied).toBe(true);
  });
  it('exports and re-imports identically', () => {
    const recs = [{ type: 'A', name: 'a.example.com', content: '192.0.2.1', ttl: 1, proxied: true }];
    expect(csvToRecords(recordsToCsv(recs as any))[0]).toMatchObject({ type: 'A', name: 'a.example.com', content: '192.0.2.1', proxied: true });
  });
  it('rejects JSON without type/name', () => { expect(() => normalizeImport([{ content: 'x' }])).toThrow(); });
  it('builds API payloads per type', () => {
    expect(recordPayload({ type: 'MX', name: 'x', content: 'm', ttl: 1, priority: 5 } as any)).toEqual({ type: 'MX', name: 'x', ttl: 1, content: 'm', priority: 5 });
    expect(recordPayload({ type: 'TXT', name: 'x', content: 'v', ttl: 1, proxied: true } as any).proxied).toBeUndefined();
  });
  it('computes relative names', () => { expect(relName('a.b.com', 'b.com')).toBe('a'); expect(relName('b.com', 'b.com')).toBe('@'); });
});

describe('dns validation', () => {
  it('flags invalid and duplicate records as confirmed issues', () => {
    const l = validateRecords([
      { type: 'A', name: 'a.x.com', content: '999.1.1.1', ttl: 1 },
      { type: 'A', name: 'b.x.com', content: '192.0.2.1', ttl: 1 },
      { type: 'A', name: 'b.x.com', content: '192.0.2.1', ttl: 1 },
      { type: 'CNAME', name: 'c.x.com', content: 'target.example.net', ttl: 1 },
      { type: 'TXT', name: 'c.x.com', content: 'hello', ttl: 1 },
    ] as any);
    expect(l.filter(i => i.level === 'issue').length).toBeGreaterThanOrEqual(3);
  });
  it('treats private IPs as recommendation, not issue', () => {
    const l = validateRecords([{ type: 'A', name: 'a.x.com', content: '10.0.0.5', ttl: 1 }] as any);
    expect(l[0].level).toBe('recommendation');
  });
});

describe('change intelligence', () => {
  const api = { id: '1', type: 'A', name: 'api.example.com', content: '192.0.2.1', ttl: 1, proxied: true };
  it('rates a proxied sole A record with a worker route as HIGH', () => {
    const r = assessDelete(api as any, [api as any], 'example.com', ['api.example.com/*']);
    expect(r.risk).toBe('HIGH');
    expect(r.recommendation).toMatch(/snapshot/i);
  });
  it('rates an unrelated duplicate as LOW', () => {
    const other = { ...api, id: '2', proxied: false };
    expect(assessDelete({ ...api, proxied: false } as any, [api as any, other as any], 'example.com').risk).toBe('LOW');
  });
  it('detects CNAME dependants and email records', () => {
    const t = { id: '9', type: 'A', name: 'origin.example.com', content: '192.0.2.9', ttl: 1 };
    const c = { id: '10', type: 'CNAME', name: 'www.example.com', content: 'origin.example.com', ttl: 1 };
    expect(assessDelete(t as any, [t, c] as any, 'example.com').detected.join(' ')).toMatch(/Referenced by 1 CNAME/);
    expect(assessDelete({ id: '5', type: 'MX', name: 'example.com', content: 'm', ttl: 1 } as any, [], 'example.com').risk).toBe('HIGH');
  });
});

describe('zone analyzer', () => {
  it('separates confirmed issues from recommendations', () => {
    const f = analyzeZone({ status: 'active' }, { ssl: 'off', always_use_https: 'off', security_header: { strict_transport_security: { enabled: false } } });
    expect(f.find(x => /Off/.test(x.text))!.level).toBe('issue');
    expect(f.find(x => /HSTS/.test(x.text))!.level).toBe('recommendation');
    expect(f.find(x => /Always Use HTTPS/.test(x.text))!.level).toBe('recommendation');
  });
  it('reports pending zones as issue', () => { expect(analyzeZone({ status: 'pending' }, {})[0].level).toBe('issue'); });
});

describe('project scan', () => {
  it('finds hard-coded secrets but ignores env access', () => {
    expect(scanSecrets('a.ts', 'const k = "ghp_' + 'a'.repeat(36) + '";')).toHaveLength(1);
    expect(scanSecrets('a.ts', 'const k = env.API_KEY;')).toHaveLength(0);
    expect(scanSecrets('a.ts', 'const apiKey = "abcdefghijklmnopqrstuvwxyz123456";')).toHaveLength(1);
  });
  it('checks wrangler.toml essentials and placeholders', () => {
    const t = 'name = "w"\nmain = "src/index.ts"\n[[d1_databases]]\nbinding = "DB"\ndatabase_id = "xxxxxxxx-xxxx"\n';
    const r = parseWranglerLoose('wrangler.toml', t);
    expect(r.info.bindings).toContain('DB');
    expect(r.hits.some(h => /placeholder/.test(h.message))).toBe(true);
    expect(r.hits.some(h => /compatibility_date/.test(h.message))).toBe(true);
  });
  it('flags undeclared env bindings', () => {
    expect(undeclaredEnvUsage('i.ts', 'env.DB.prepare(); env.KV.get()', new Set(['DB']))).toHaveLength(1);
  });
  it('summarizes areas', () => {
    expect(summarize([{ file: 'x', line: 1, level: 'error', area: 'Bindings', message: '' }]).rows.find(r => r.area === 'Bindings')!.status).toBe('FAILED');
  });
});

describe('sql guard', () => {
  it('detects destructive statements', () => {
    expect(dangerOf('DROP TABLE users;').drop).toBe(true);
    expect(dangerOf('DELETE FROM users').deleteAll).toBe(true);
    expect(dangerOf('DELETE FROM users WHERE id = 1').deleteAll).toBe(false);
    expect(dangerOf('-- DROP TABLE x\nSELECT 1').drop).toBe(false);
    expect(dangerOf('SELECT * FROM t').write).toBe(false);
  });
});
