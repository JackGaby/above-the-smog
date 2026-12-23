import test from 'node:test'; import assert from 'node:assert/strict'; import { mkdtempSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os';
import { run } from '../scripts/update-site.mjs';
test('three scheduled runs: page data refreshed, every prediction kept, history remembered', async () => {
  const root = mkdtempSync(tmpdir() + '/smog-'), t0 = Date.UTC(2026, 11, 23, 10, 11), f = n => readFileSync(new URL('./fixtures/' + n, import.meta.url));
  const fetchFn = async u => u.includes('uradmonitor') ? new Response(f('embed_8200027A.html')) : u.includes('sensor.community') ? new Response(f('sensorcommunity.json')) : u.includes('meteogate') ? new Response(f(`meteogate_${u.slice(-5)}.json`)) : new Response('', { status: 404 });
  for (let i = 0; i < 3; i++) { const e = await run({ root, now: t0 + i * 18e5, fetchFn }); assert.equal(e.made_at, t0 + i * 18e5); assert.ok(e.down.includes('forecast')); assert.equal(e.confidence, 'low'); }
  assert.equal(readFileSync(root + '/state/log/2026-12-23.ndjson', 'utf8').trim().split('\n').length, 3);
  assert.equal(JSON.parse(readFileSync(root + '/state/state.json')).predictions.length, 3);
  const page = JSON.parse(readFileSync(root + '/site/api/estimate.json')); assert.equal(page.made_at, t0 + 36e5); assert.equal(page.sources.find(s => s.name === 'forecast').working, false);
});
