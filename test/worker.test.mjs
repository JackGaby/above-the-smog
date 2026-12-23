import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { makeDb } from '../dev/db.mjs'; import { api, updateEstimate, updateForecast, alertIfStale } from '../src/worker.js'; import { accuracy } from '../src/accuracy.js';
const f = n => readFileSync(new URL('./fixtures/' + n, import.meta.url)), now = Date.UTC(2026, 11, 23, 10, 15), H = 3600e3;
const net = (broken = []) => async url => {
  const no = k => broken.includes(k);
  if (url.includes('uradmonitor')) return no('u') ? new Response('', { status: 403 }) : new Response(f(url.includes('A00069BE') ? 'embed_A00069BE.html' : 'embed_8200027A.html'));
  if (url.includes('sensor.community')) return no('s') ? new Response('<html>') : new Response(f('sensorcommunity.json'));
  if (url.includes('meteogate')) return no('w') ? new Response('{"new":1}') : new Response(f(`meteogate_${url.slice(-5)}.json`));
  if (url.includes('nomads')) return no('f') ? new Response('', { status: 404 }) : new Response(f('gfs_f006.grib2'));
  throw new Error('unexpected address ' + url);
};
const env = async () => ({ DB: await makeDb(), INVITE_CODE: 'smog', ADMIN_CODE: 'boss' });
const post = (path, b, ip = '1.1.1.1') => new Request('https://x' + path, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify(b) });
const get = async (e, p, t = now) => (await api(new Request('https://x' + p), e, t)).json();

test('full update on real samples, then each source broken', async () => {
  const e = await env(); const steps = { run: Date.UTC(2026, 11, 23, 6), steps: [] };
  const { forecastStep } = await import('../src/sources.js'); const b = f('gfs_f006.grib2'); steps.steps.push(forecastStep(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)));
  await e.DB.prepare('INSERT INTO forecast(id,run,fetched_at,steps) VALUES(1,?,?,?)').bind(steps.run, now, JSON.stringify(steps.steps)).run();
  const ok = await updateEstimate(e.DB, now, { fetchFn: net() }); assert.deepEqual(ok.down, []); assert.equal(ok.city.state, 'elevated'); assert.ok(ok.city.groups >= 5);
  for (const [k, name] of [['u', 'uradmonitor'], ['s', 'sensorcommunity'], ['w', 'stations']]) { const r = await updateEstimate(e.DB, now + 1, { fetchFn: net([k]) }); assert.ok(r.down.includes(name)); assert.equal(r.confidence, 'low'); }
  await updateForecast(e.DB, now + 9 * H, { fetchFn: net(['f']) });
  const s = await get(e, '/api/status'); assert.equal(s.sources.find(x => x.name === 'forecast').working, false);
  const a = await get(e, '/api/estimate'); assert.ok(a.readings.every(r => r.source && r.time && r.url));
});
test('saved predictions cannot be changed or deleted', async () => { const e = await env(); await updateEstimate(e.DB, now, { fetchFn: net() }); await assert.rejects(async () => e.DB.prepare("UPDATE predictions SET result='{}'").run()); await assert.rejects(async () => e.DB.prepare('DELETE FROM predictions').run()); });
test('no data yet', async () => { const e = await env(); assert.equal((await get(e, '/api/estimate')).made_at, null); assert.equal((await api(new Request('https://x/api/status'), e, now)).status, 503); });
test('reports: code, validation, rate limit, deletion', async () => {
  const e = await env(), ok = { code: 'smog', zone: 'poiana', sky: 'clear' }, send = async (b, ip) => (await api(post('/api/report', b, ip), e, now)).status;
  assert.equal(await send({ ...ok, code: 'bad' }, 'a'), 403); assert.equal(await send(ok, 'a'), 200);
  for (const bad of [{ zone: 'moon' }, { sky: 'x' }, { pm25: -4 }, { minutesAgo: 999 }, { altitude: 980 }]) assert.equal(await send({ ...ok, ...bad }, 'b'), 400);
  for (let i = 0; i < 6; i++) await send(ok, 'c'); assert.equal(await send(ok, 'c'), 429);
  assert.equal((await api(post('/api/admin', { code: 'smog' }), e, now)).status, 403);
  const l = await (await api(post('/api/admin', { code: 'boss' }), e, now)).json(); const l2 = await (await api(post('/api/admin', { code: 'boss', delete: l.reports[0].id }), e, now)).json(); assert.equal(l2.reports.length, l.reports.length - 1);
  assert.equal(JSON.stringify(await e.DB.prepare('SELECT * FROM rate LIMIT 1').first()).includes('"a"'), false);
});
test('missing server codes never open the door', async () => { const e = { DB: await makeDb() }; assert.equal((await api(post('/api/admin', { code: '' }), e, now)).status, 403); assert.equal((await api(post('/api/report', { code: 'undefined', zone: 'poiana', sky: 'clear' }), e, now)).status, 403); });
test('alert is sent once after 3 hours, and once on recovery', async () => {
  const e = { ...(await env()), NTFY_TOPIC: 't' }, sent = [], ff = async (_, o) => (sent.push(o.body), new Response('')); const ok = t => e.DB.prepare('INSERT OR REPLACE INTO sources VALUES(?,?,?,NULL)').bind('stations', t, t).run();
  await ok(now); await alertIfStale(e.DB, now + 2 * H, e, ff); assert.equal(sent.length, 0); await alertIfStale(e.DB, now + 4 * H, e, ff); await alertIfStale(e.DB, now + 5 * H, e, ff); assert.equal(sent.length, 1);
  await ok(now + 6 * H); await alertIfStale(e.DB, now + 6 * H, e, ff); assert.equal(sent.length, 2);
});
test('accuracy uses only the estimate made before the observation', async () => {
  const e = await env(); await updateEstimate(e.DB, now, { fetchFn: net() });
  const add = t => e.DB.prepare('INSERT INTO reports(created_at,observed_at,zone,sky,pm25) VALUES(?,?,?,?,NULL)').bind(t, t, 'city', 'clear').run();
  await add(now - 60e3); assert.equal((await get(e, '/api/accuracy')).eye.cases, 0); await add(now + 60e3); const a = await get(e, '/api/accuracy'); assert.equal(a.eye.cases, 1); assert.equal(a.eye.falseSmoggy, 1); assert.equal(a.experimental, true);
});
test('accuracy: false cleaner, meter apart from eye, simple rule', () => {
  const e = { city: { state: 'elevated' }, zones: [{ id: 'poiana', status: 'cleaner' }] }, r = x => ({ report: { observed_at: now, zone: 'poiana', sky: 'clear', pm25: null, ...x }, result: e });
  const a = accuracy([r({ sky: 'hazy' }), r({}), r({ pm25: 30 }), r({ sky: 'unsure' })]); assert.equal(a.eye.cases, 2); assert.equal(a.eye.falseCleaner, 1); assert.equal(a.meter.falseCleaner, 1); assert.deepEqual([a.baseline.cases, a.baseline.falseCleaner], [3, 2]);
});
