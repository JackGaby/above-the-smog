import { config } from './config.js';
import { estimate, outlook, currentStep } from './estimate.js';
import * as sources from './sources.js';
import { accuracy } from './accuracy.js';

const json = (data, status = 200, cache = 'no-store') => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache, 'x-content-type-options': 'nosniff' } });
const NAMES = ['uradmonitor', 'sensorcommunity', 'stations', 'forecast'];

async function track(db, name, now, work) {
  let value, error = null;
  try { value = await work(); } catch (e) { error = String(e?.message ?? e).slice(0, 200); }
  await db.prepare('INSERT INTO sources(name,last_try,last_ok,error) VALUES(?1,?2,?3,?4) ON CONFLICT(name) DO UPDATE SET last_try=?2,last_ok=COALESCE(?3,last_ok),error=?4').bind(name, now, error ? null : now, error).run();
  return error ? { down: name } : { value };
}

const recentReports = async (db, now) => (await db.prepare('SELECT observed_at,zone,sky,pm25 FROM reports WHERE deleted=0 AND observed_at>?').bind(now - config.reports.maxAgeMin * 60e3).all()).results;
const lastPrediction = db => db.prepare('SELECT * FROM predictions ORDER BY made_at DESC, id DESC LIMIT 1').first();
const loadForecast = async db => { const f = await db.prepare('SELECT * FROM forecast WHERE id=1').first(); return f && { run: f.run, fetched_at: f.fetched_at, steps: JSON.parse(f.steps) }; };

export async function updateForecast(db, now, opt) {
  const have = await loadForecast(db);
  const r = await track(db, 'forecast', now, () => sources.forecast(now, opt, have?.run));
  if (r.value) await db.prepare('INSERT INTO forecast(id,run,fetched_at,steps) VALUES(1,?1,?2,?3) ON CONFLICT(id) DO UPDATE SET run=?1,fetched_at=?2,steps=?3').bind(r.value.run, now, JSON.stringify(r.value.steps)).run();
}

export async function updateEstimate(db, now, opt) {
  const [u, s, w] = await Promise.all([
    track(db, 'uradmonitor', now, () => sources.uradmonitor(now, opt)),
    track(db, 'sensorcommunity', now, () => sources.sensorCommunity(now, opt)),
    track(db, 'stations', now, () => sources.stations(now, opt)),
  ]);
  const fc = await loadForecast(db), step = currentStep(fc, now);
  const down = [u, s, w].map(x => x.down).filter(Boolean); if (!step) down.push('forecast');
  const past = (await db.prepare('SELECT inputs FROM predictions ORDER BY made_at DESC LIMIT ?').bind(config.pm.stuckRuns - 1).all()).results;
  const history = past.map(p => Object.fromEntries(JSON.parse(p.inputs).readings.map(r => [r.id, r.pm25])));
  // Kept in the log: everything needed to recompute this estimate, except the wide position details.
  const inputs = { now, readings: [...(u.value?.readings ?? []), ...(s.value ?? [])], mountain: u.value?.mountain ?? null, stations: w.value ?? {}, forecast: step ? { run: fc.run, steps: [step] } : null, reports: await recentReports(db, now), down };
  const result = estimate({ ...inputs, history });
  await db.prepare('INSERT INTO predictions(made_at,method,inputs,result) VALUES(?,?,?,?)').bind(now, config.method, JSON.stringify(inputs), JSON.stringify(result)).run();
  return result;
}

export async function alertIfStale(db, now, env, fetchFn = fetch) {
  if (!env.NTFY_TOPIC) return;
  const rows = (await db.prepare('SELECT * FROM sources').all()).results;
  const bad = rows.filter(r => now - (r.last_ok ?? 0) > config.alertAfterMin * 60e3).map(r => r.name).sort().join(', ');
  const sent = (await db.prepare("SELECT v FROM meta WHERE k='alert'").first())?.v ?? '';
  if (bad === sent) return;
  await fetchFn(`https://ntfy.sh/${encodeURIComponent(env.NTFY_TOPIC)}`, { method: 'POST', headers: { title: 'Above the Smog' }, body: bad ? `No successful update for 3 hours: ${bad}` : 'All sources are working again.', signal: AbortSignal.timeout(8000) });
  await db.prepare("INSERT INTO meta(k,v) VALUES('alert',?1) ON CONFLICT(k) DO UPDATE SET v=?1").bind(bad).run();
}

async function same(a, b) { // constant-time comparison of codes
  if (!a || !b) return false;
  const h = x => crypto.subtle.digest('SHA-256', new TextEncoder().encode(x)), [x, y] = (await Promise.all([h(a), h(b)])).map(v => new Uint8Array(v));
  return x.reduce((d, v, i) => d | (v ^ y[i]), 0) === 0;
}
/** Counts attempts per person (a hash that changes daily; the address itself is never stored) and in total. */
async function limited(db, req, env, now, kind, each, total) {
  const id = `${kind}|${req.headers.get('cf-connecting-ip') ?? '-'}|${new Date(now).toISOString().slice(0, 10)}|${env.ADMIN_CODE}`;
  const k = kind + ':' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id)))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
  const count = async (sql, v) => (await db.prepare(`SELECT COUNT(*) n FROM rate WHERE ${sql} AND at>?`).bind(v, now - 3600e3).first()).n;
  if (await count('k=?', k) >= each || await count("k LIKE ?", kind + ':%') >= total) return true;
  await db.prepare('INSERT INTO rate(k,at) VALUES(?,?)').bind(k, now).run();
  return false;
}
async function body(req) {
  if (!(req.headers.get('content-type') ?? '').startsWith('application/json') || Number(req.headers.get('content-length') ?? 0) > 2000) return null;
  try { const t = await req.text(); const b = t.length <= 2000 ? JSON.parse(t) : null; return b && typeof b === 'object' ? b : null; } catch { return null; }
}

export function validReport(b, now) {
  let zone = b.zone;
  if (b.altitude !== undefined && b.altitude !== null && b.altitude !== '') {
    const a = Number(b.altitude); if (!Number.isFinite(a) || a < 400 || a > 2600) return { error: 'altitude' };
    zone = config.zones.find(z => a >= z.from && a < z.to)?.id; if (!zone) return { error: 'between_zones' };
  }
  if (!config.zones.some(z => z.id === zone)) return { error: 'zone' };
  if (!['clear', 'hazy', 'unsure'].includes(b.sky)) return { error: 'sky' };
  const ago = Number(b.minutesAgo ?? 0); if (!Number.isFinite(ago) || ago < 0 || ago > 180) return { error: 'time' };
  const pm = b.pm25 === undefined || b.pm25 === null || b.pm25 === '' ? null : Number(b.pm25);
  if (pm !== null && (!Number.isFinite(pm) || pm < 0 || pm > 1000)) return { error: 'pm25' };
  return { report: { zone, sky: b.sky, pm25: pm, observed_at: Math.round(now - ago * 60e3) } };
}

export async function api(req, env, now = Date.now()) {
  const { pathname } = new URL(req.url), db = env.DB, is = (m, p) => req.method === m && pathname === p;
  if (is('GET', '/api/estimate') || is('GET', '/api/estimate.json')) {
    const p = await lastPrediction(db), fc = await loadForecast(db);
    if (!p) return json({ made_at: null, now, zones: config.zones, maxAgeMin: config.estimateMaxAgeMin, maxReadingAgeMin: config.maxReadingAgeMin });
    const inputs = JSON.parse(p.inputs), saved = JSON.parse(p.result);
    return json({ made_at: p.made_at, now, ...saved, stations: Object.fromEntries(Object.entries(inputs.stations).map(([k, o]) => [k, { ...o, name: config.stations[k].name, elevationM: config.stations[k].elevationM }])),
      mountain: inputs.mountain, reports: inputs.reports, step: inputs.forecast?.steps[0] ?? null, run: inputs.forecast?.run ?? null,
      outlook: outlook(fc, now), outlookRun: fc?.run ?? null, maxAgeMin: config.estimateMaxAgeMin });
  }
  if (is('GET', '/api/status')) {
    const rows = (await db.prepare('SELECT * FROM sources').all()).results, p = await db.prepare('SELECT made_at FROM predictions ORDER BY made_at DESC LIMIT 1').first();
    const n = (await db.prepare('SELECT COUNT(*) n FROM predictions WHERE made_at>?').bind(now - 864e5).first()).n;
    const ok = !!p && now - p.made_at < config.alertAfterMin * 60e3;
    return json({ ok, now, lastEstimate: p?.made_at ?? null, estimates24h: n, sources: NAMES.map(name => { const r = rows.find(x => x.name === name); return { name, lastTry: r?.last_try ?? null, lastOk: r?.last_ok ?? null, working: !!r && !r.error, error: r?.error ?? null }; }) }, ok ? 200 : 503);
  }
  if (is('GET', '/api/accuracy')) {
    const reports = (await db.prepare('SELECT observed_at,zone,sky,pm25 FROM reports WHERE deleted=0 ORDER BY observed_at DESC LIMIT 500').all()).results, pairs = [];
    const found = reports.length ? await db.batch(reports.map(r => db.prepare('SELECT result FROM predictions WHERE made_at<=? AND made_at>? ORDER BY made_at DESC LIMIT 1').bind(r.observed_at, r.observed_at - 90 * 60e3))) : [];
    reports.forEach((report, i) => { const p = found[i].results[0]; if (p) pairs.push({ report, result: JSON.parse(p.result) }); });
    return json({ ...accuracy(pairs), reports: reports.length, method: config.method });
  }
  if (is('POST', '/api/report')) {
    const b = await body(req); if (!b) return json({ error: 'format' }, 400);
    if (await limited(db, req, env, now, 'report', config.reports.perHourPerPerson, config.reports.perHourTotal)) return json({ error: 'too_many' }, 429);
    if (!await same(String(b.code ?? '').trim(), env.INVITE_CODE)) return json({ error: 'code' }, 403);
    const v = validReport(b, now); if (v.error) return json(v, 400);
    const r = v.report;
    await db.prepare('INSERT INTO reports(created_at,observed_at,zone,sky,pm25) VALUES(?,?,?,?,?)').bind(now, r.observed_at, r.zone, r.sky, r.pm25).run();
    return json({ ok: true, zone: r.zone }); // used at the next update; the saved estimate is never rewritten
  }
  if (is('POST', '/api/admin')) {
    const b = await body(req); if (!b) return json({ error: 'format' }, 400);
    if (await limited(db, req, env, now, 'admin', 30, 100)) return json({ error: 'too_many' }, 429);
    if (!await same(String(b.code ?? ''), env.ADMIN_CODE)) return json({ error: 'code' }, 403);
    if (b.delete !== undefined) await db.prepare('UPDATE reports SET deleted=1 WHERE id=?').bind(Number(b.delete)).run();
    return json({ reports: (await db.prepare('SELECT id,observed_at,zone,sky,pm25 FROM reports WHERE deleted=0 ORDER BY id DESC LIMIT 100').all()).results });
  }
  return json({ error: 'not_found' }, 404);
}

export default {
  async fetch(req, env) {
    try { return await api(req, env); } catch (e) { console.error(e); return json({ error: 'server' }, 500); }
  },
  async scheduled(event, env) {
    const now = Date.now();
    if (event.cron.startsWith('52')) await updateForecast(env.DB, now);
    else await updateEstimate(env.DB, now);
    await alertIfStale(env.DB, now, env).catch(e => console.error('alert', e));
    await env.DB.prepare('DELETE FROM rate WHERE at<?').bind(now - 864e5).run();
  },
};
