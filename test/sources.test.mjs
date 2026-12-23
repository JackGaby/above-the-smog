import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import * as S from '../src/sources.js';
const f = n => readFileSync(new URL('./fixtures/' + n, import.meta.url)), now = Date.UTC(2026, 11, 23, 10, 15);
const buf = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
test('real uRADMonitor widget', () => { const r = S.parseEmbed(f('embed_8200027A.html').toString(), now); assert.deepEqual([r.pm25, r.temp, r.humidity, (now - r.time) / 60e3], [22, 9.9, 85, 6]); });
test('widget without PM2.5 gives null, never a guess from PM10', () => assert.equal(S.parseEmbed(f('embed_A000699D.html').toString(), now).pm25, null));
test('changed widget layout is refused', () => assert.throws(() => S.parseEmbed('<html>new design 12 µg/m³</html>', now), S.FormatError));
test('real Sensor.Community sample, UTC', () => { const r = S.parseSensorCommunity(JSON.parse(f('sensorcommunity.json'))); assert.equal(r.length, 2); assert.equal(new Date(r[0].time).getUTCHours(), 9); });
test('Sensor.Community error object is refused', () => assert.throws(() => S.parseSensorCommunity({ error: 1 }), S.FormatError));
test('real station samples share one hour', () => {
  const by = Object.fromEntries(Object.entries({ ghimbav: 15300, predeal: 15302, fundata: 15301, sinaia: 15325, omu: 15280 }).map(([k, n]) => [k, S.parseStation(JSON.parse(f(`meteogate_${n}.json`)))]));
  const m = S.matchHours(by); assert.equal(Object.keys(m).length, 5); assert.equal(m.ghimbav.temp, 3.7); assert.equal(m.predeal.temp, 1.3); assert.equal(m.fundata.temp, 3.8);
  assert.equal(new Date(m.omu.time).toISOString(), '2026-12-23T09:00:00.000Z');
});
test('station format change is refused', () => assert.throws(() => S.parseStation({ data: [] }), S.FormatError));
test('real GFS file decodes to the same numbers as GDAL', () => {
  const s = S.forecastStep(buf(f('gfs_f006.grib2')));
  assert.equal(new Date(s.time).toISOString(), '2026-12-23T12:00:00.000Z'); assert.equal(s.groundM, 573); assert.equal(s.pbl, 166); assert.equal(s.t2m, 7.3);
  assert.deepEqual(s.profile.find(l => l.hPa === 925), { hPa: 925, z: 807, t: 5.6 }); assert.ok(s.profile.every(l => l.z > 573));
});
test('truncated or HTML forecast is refused', () => { assert.throws(() => S.forecastStep(buf(f('gfs_f006.grib2')).slice(0, 3000))); assert.throws(() => S.forecastStep(new TextEncoder().encode('<html>busy, try later please</html>').buffer)); });
test('get: retries server errors, not refusals', async () => {
  let n = 0; await assert.rejects(S.get('x', { fetchFn: async () => (n++, new Response('', { status: 503 })) })); assert.equal(n, 2);
  n = 0; await assert.rejects(S.get('x', { fetchFn: async () => (n++, new Response('', { status: 403 })) })); assert.equal(n, 1);
});
test('uRADMonitor: at most five requests at once, and a brief failure is tried again', async () => {
  const { uradmonitor } = await import('../src/sources.js'), { readFileSync } = await import('node:fs'), { config } = await import('../src/config.js');
  const body = readFileSync(new URL('./fixtures/embed_8200027A.html', import.meta.url), 'utf8'), seen = new Set(); let open = 0, max = 0;
  const fetchFn = async u => { max = Math.max(max, ++open); await new Promise(r => setTimeout(r, 2)); open--; if (!seen.has(u)) { seen.add(u); return new Response('', { status: 503 }); } return new Response(body); };
  const r = await uradmonitor(Date.now(), { fetchFn }); assert.equal(r.readings.length, config.sensors.length); assert.ok(r.mountain); assert.ok(max <= 5);
});
