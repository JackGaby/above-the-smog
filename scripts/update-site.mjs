// Runs on GitHub's schedule: reads all sources once, saves the prediction, builds the website folder.
import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, appendFileSync, rmSync } from 'node:fs';
import { makeDb } from '../dev/db.mjs'; import { updateForecast, updateEstimate, api } from '../src/worker.js';
export async function run({ root = '.', now = Date.now(), fetchFn = fetch } = {}) {
  const DB = await makeDb(), file = `${root}/state/state.json`, s = existsSync(file) ? JSON.parse(readFileSync(file)) : { sources: [], predictions: [], forecast: null };
  for (const x of s.sources) await DB.prepare('INSERT INTO sources(name,last_try,last_ok,error) VALUES(?,?,?,?)').bind(x.name, x.last_try, x.last_ok, x.error).run();
  for (const x of s.predictions) await DB.prepare('INSERT INTO predictions(made_at,method,inputs,result) VALUES(?,?,?,?)').bind(x.made_at, x.method, x.inputs, x.result).run();
  if (s.forecast) await DB.prepare('INSERT INTO forecast(id,run,fetched_at,steps) VALUES(1,?,?,?)').bind(s.forecast.run, s.forecast.fetched_at, s.forecast.steps).run();
  await updateForecast(DB, now, { fetchFn }); await updateEstimate(DB, now, { fetchFn });
  const all = async q => (await DB.prepare(q).all()).results, recent = await all('SELECT made_at,method,inputs,result FROM predictions ORDER BY made_at DESC LIMIT 8');
  mkdirSync(`${root}/state/log`, { recursive: true });
  writeFileSync(file, JSON.stringify({ sources: await all('SELECT * FROM sources'), predictions: recent, forecast: (await all('SELECT * FROM forecast'))[0] ?? null }));
  const p = recent[0], result = JSON.parse(p.result); delete result.readings; // the raw readings are already in inputs
  appendFileSync(`${root}/state/log/${new Date(now).toISOString().slice(0, 10)}.ndjson`, JSON.stringify({ made_at: now, method: p.method, inputs: JSON.parse(p.inputs), result }) + '\n');
  const get = async x => (await api(new Request('https://x/api/' + x), { DB }, now)).json(), e = await get('estimate'), st = await get('status');
  rmSync(`${root}/site`, { recursive: true, force: true }); cpSync(new URL('../public', import.meta.url).pathname, `${root}/site`, { recursive: true }); mkdirSync(`${root}/site/api`);
  const out = { ...e, sources: st.sources.map(({ name, lastOk, working }) => ({ name, lastOk, working })) };
  writeFileSync(`${root}/site/api/estimate.json`, JSON.stringify(out));
  return out;
}
if (process.argv[1]?.endsWith('update-site.mjs')) {
  const e = await run(); console.log(new Date(e.made_at).toISOString(), e.headline, e.confidence, 'unavailable:', e.down.join(', ') || 'none');
  const old = e.sources.filter(s => e.made_at - (s.lastOk ?? 0) > 3 * 3600e3).map(s => s.name);
  if (old.length) { console.log(`::warning::No success for 3 hours: ${old.join(', ')}`); if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `old=${old.join(' ')}\n`); }
}
