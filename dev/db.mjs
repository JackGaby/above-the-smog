// Local stand-in for Cloudflare D1, used by tests and the development server only.
import { DatabaseSync } from 'node:sqlite'; import { readFileSync } from 'node:fs';
export async function makeDb(file = ':memory:', init = true) {
  const d = new DatabaseSync(file); if (init) d.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  const st = (sql, v = []) => ({ bind: (...a) => st(sql, a), run: async () => (d.prepare(sql).run(...v), {}), first: async () => d.prepare(sql).get(...v) ?? null, all: async () => ({ results: d.prepare(sql).all(...v) }) });
  return { prepare: sql => st(sql), batch: async l => Promise.all(l.map(s => s.all())) };
}
