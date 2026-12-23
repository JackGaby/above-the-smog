import test from 'node:test'; import assert from 'node:assert/strict';
import { estimate, outlook } from '../src/estimate.js'; import { config } from '../src/config.js';
const now = Date.UTC(2027, 0, 10, 9, 20), H = 3600e3;
const R = (vals, x = {}) => vals.map((pm25, i) => ({ id: 's' + i, lat: 45.63 + i * 0.008, lon: 25.6, ground_m: 570, pm25, temp: -3, humidity: 80, time: now - 5 * 60e3, ...x }));
const st = (g, p, f, s, x = {}) => Object.fromEntries(Object.entries({ ghimbav: g, predeal: p, fundata: f, sinaia: s }).map(([k, temp]) => [k, { temp, time: now - 20 * 60e3, humidity: 80, wind: 1, ...x }]));
const fc = (pbl = 200, cooling = -0.5) => ({ run: now - 6 * H, steps: [0, 3, 6, 9].map(h => ({ time: now + h * H, pbl, cooling })) });
const base = (x = {}) => ({ now, readings: R([35, 40, 38, 30, 45, 33]), stations: st(-6, -4, -2, -2), forecast: fc(), reports: [], ...x });
const z = (e, id) => e.zones.find(q => q.id === id), rep = (zone, sky, x = {}) => ({ zone, sky, observed_at: now - 30 * 60e3, ...x });
const safe = e => { assert.notEqual(e.confidence, 'medium'); assert.notEqual(e.confidence, 'high'); assert.ok(e.zones.every(q => q.confidence === 'low')); };

test('inversion: Poiana, at most medium, Tâmpa unclear', () => { const e = estimate(base()); assert.equal(e.headline, 'start_poiana'); assert.equal(e.confidence, 'medium'); assert.equal(e.cleanerAbove, 1000); assert.equal(z(e, 'lower_tampa').status, 'unclear'); assert.equal(z(e, 'upper_tampa').status, 'unclear'); });
test('clean day: height matters little', () => { const e = estimate(base({ readings: R([5, 6, 4, 7, 5, 8]) })); assert.equal(e.headline, 'height_matters_little'); assert.equal(e.cleanerAbove, null); });
test('normal mixing day with pollution: unclear', () => assert.equal(estimate(base({ stations: st(5, 1, -1, -2), forecast: fc(1200, 0.8) })).headline, 'unclear'));
test('conflicting stations: unclear', () => { const e = estimate(base({ stations: st(0, -5, 4, 3) })); assert.equal(e.trapping.state, 'conflict'); assert.equal(e.headline, 'unclear'); });
test('one extreme sensor is rejected and does not flip a clean day', () => { const e = estimate(base({ readings: R([5, 6, 4, 7, 5, 8, 400]) })); assert.equal(e.readings[6].reject, 'far_from_neighbours'); assert.equal(e.headline, 'height_matters_little'); });
test('fog: low confidence', () => { const e = estimate(base({ readings: R([35, 40, 38, 30, 45, 33], { humidity: 97 }) })); assert.ok(e.city.foggy); safe(e); });
test('fewer than five independent groups: unclear', () => assert.equal(estimate(base({ readings: R([40, 41, 39, 38]) })).headline, 'unclear'));
test('one cluster counts once', () => assert.equal(estimate(base({ readings: R([40, 41, 39, 38, 40, 41, 42]).map((r, i) => ({ ...r, lat: 45.65 + i * 1e-4 })) })).city.groups, 1));
test('stale, indoor, impossible, stuck and warm-wall readings are rejected', () => {
  const r = R([40, 40, -1, 40, 40]); r[0].time = now - 3 * H; r[1].indoor = true; r[4].temp = 20;
  const e = estimate(base({ readings: r, history: Array(7).fill({ s3: 40 }) })); assert.deepEqual(e.readings.map(q => q.reject), ['old', 'indoor', 'impossible', 'stuck', 'maybe_indoor']); assert.equal(e.headline, 'unclear');
});
test('stale stations: unclear', () => assert.equal(estimate(base({ stations: st(-6, -4, -2, -2, { time: now - 3 * H }) })).headline, 'unclear'));
test('stale forecast: unclear', () => assert.equal(estimate(base({ forecast: { ...fc(), run: now - 19 * H } })).headline, 'unclear'));
test('model says deep mixing while stations say trapped: unclear', () => assert.equal(estimate(base({ forecast: fc(1500) })).headline, 'unclear'));
test('layer that may reach Poiana: Poiana unclear', () => assert.equal(z(estimate(base({ forecast: fc(500) })), 'poiana').status, 'unclear'));
test('wind against trapping: unclear', () => assert.equal(estimate(base({ stations: st(-6, -4, -2, -2, { wind: 8 }) })).headline, 'unclear'));
test('breaking any one source never gives a confident answer', () => {
  for (const x of [{ readings: [], down: ['uradmonitor'] }, { stations: {}, down: ['stations'] }, { forecast: null, down: ['forecast'] }, { down: ['sensorcommunity'] }]) for (const clean of [false, true]) safe(estimate(base({ ...(clean ? { readings: R([5, 6, 4, 7, 5, 8]) } : {}), ...x })));
});
test('nothing at all: unclear', () => { const e = estimate({ now }); assert.equal(e.headline, 'unclear'); assert.ok(e.zones.every(q => q.status === 'unclear')); });
test('clear report from Upper Tâmpa', () => { const e = estimate(base({ reports: [rep('upper_tampa', 'clear')] })); assert.equal(e.headline, 'upper_tampa_ok'); assert.equal(e.confidence, 'low'); assert.equal(e.cleanerAbove, 800); });
test('old report is ignored', () => assert.equal(z(estimate(base({ reports: [rep('upper_tampa', 'clear', { observed_at: now - 3.1 * H })] })), 'upper_tampa').status, 'unclear'));
test('meter outranks the eye', () => assert.equal(z(estimate(base({ reports: [rep('upper_tampa', 'clear', { pm25: 40 })] })), 'upper_tampa').status, 'smoggy'));
test('hazy Poiana: neither Poiana nor higher called cleaner', () => { const e = estimate(base({ reports: [rep('poiana', 'hazy')] })); assert.equal(z(e, 'poiana').status, 'unclear'); assert.equal(z(e, 'postavaru').status, 'unclear'); assert.equal(e.headline, 'unclear'); });
test('conflicting reports: unclear', () => assert.equal(z(estimate(base({ reports: [rep('upper_tampa', 'clear'), rep('upper_tampa', 'hazy')] })), 'upper_tampa').status, 'unclear'));
test('high confidence is never produced', () => { assert.equal(config.allowHigh, false); const e = estimate(base()); assert.ok([e, ...e.zones].every(q => q.confidence !== 'high')); });
test('outlook: only future, model only, within 24 h', () => { const o = outlook(fc(), now); assert.equal(o.length, 3); assert.ok(o.every(s => s.time > now && s.air === 'trapped')); });
test('polluted mountain sensor cancels "cleaner"; a clean, old or missing one changes nothing', () => {
  const m = (pm25, age = 10) => ({ pm25, time: now - age * 60e3 }), plain = estimate(base());
  const e = estimate(base({ mountain: m(22) })); assert.equal(z(e, 'poiana').status, 'unclear'); assert.equal(z(e, 'postavaru').status, 'unclear'); assert.equal(e.headline, 'unclear'); assert.equal(e.confidence, 'low');
  for (const x of [m(4), m(22, 200), m(null), null]) assert.deepEqual(estimate(base({ mountain: x })), plain);
});
