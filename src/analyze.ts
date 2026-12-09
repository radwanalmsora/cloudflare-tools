// Zone configuration analyzer: separates CONFIRMED issues from RECOMMENDATIONS (pure, unit-tested).

export interface Finding { level: 'issue' | 'recommendation' | 'ok'; text: string }

export function analyzeZone(zone: { status?: string; paused?: boolean }, s: Record<string, any>): Finding[] {
  const f: Finding[] = [];
  if (zone.status && zone.status !== 'active') f.push({ level: 'issue', text: `Zone status is "${zone.status}" — nameservers are not yet confirmed at the registrar.` });
  if (zone.paused) f.push({ level: 'issue', text: 'Cloudflare is paused for this zone: traffic bypasses the proxy, WAF and cache.' });
  const ssl = s.ssl;
  if (ssl === 'off') f.push({ level: 'issue', text: 'SSL/TLS mode is Off: visitors cannot use HTTPS through Cloudflare.' });
  else if (ssl === 'flexible') f.push({ level: 'recommendation', text: 'SSL mode is Flexible: Cloudflare → origin traffic is unencrypted. Acceptable only if the origin has no TLS.' });
  else if (ssl === 'full') f.push({ level: 'recommendation', text: 'SSL mode is Full: consider Full (strict) if the origin presents a valid certificate.' });
  else if (ssl === 'strict') f.push({ level: 'ok', text: 'SSL mode is Full (strict).' });
  if (s.always_use_https === 'off') f.push({ level: 'recommendation', text: 'Always Use HTTPS is disabled.' });
  else if (s.always_use_https === 'on') f.push({ level: 'ok', text: 'HTTPS redirect is enabled.' });
  if (s.automatic_https_rewrites === 'off') f.push({ level: 'recommendation', text: 'Automatic HTTPS Rewrites is disabled (mixed-content fixes).' });
  if (['1.0', '1.1'].includes(s.min_tls_version)) f.push({ level: 'recommendation', text: `Minimum TLS version is ${s.min_tls_version}; legacy protocol versions are still accepted.` });
  if (s.tls_1_3 === 'off') f.push({ level: 'recommendation', text: 'TLS 1.3 is disabled.' });
  const hsts = s.security_header?.strict_transport_security;
  if (hsts && hsts.enabled === false) f.push({ level: 'recommendation', text: 'HSTS is not enabled. Enable only after confirming HTTPS works on all subdomains (HSTS is hard to undo).' });
  else if (hsts?.enabled) f.push({ level: 'ok', text: `HSTS enabled (max-age ${hsts.max_age}).` });
  if (['off', 'essentially_off'].includes(s.security_level)) f.push({ level: 'recommendation', text: `Security level is "${s.security_level}".` });
  return f;
}
