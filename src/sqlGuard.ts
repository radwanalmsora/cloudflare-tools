// Pure SQL safety classification (unit-tested).
/** Naive statement split — good enough for guarding; D1 does the real parsing. */
export function dangerOf(sql: string): { drop: boolean; deleteAll: boolean; write: boolean } {
  const clean = sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const stmts = clean.split(';').map(s => s.trim()).filter(Boolean);
  return {
    drop: stmts.some(s => /^(drop|truncate)\b/i.test(s)),
    deleteAll: stmts.some(s => /^delete\b/i.test(s) && !/\bwhere\b/i.test(s)),
    write: stmts.some(s => /^(insert|update|delete|create|alter|drop|replace|truncate)\b/i.test(s)),
  };
}

