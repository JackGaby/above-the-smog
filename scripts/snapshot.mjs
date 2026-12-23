// Fetches live data once and writes a single self-contained preview page. Usage: node scripts/snapshot.mjs out.html
import { readFileSync, writeFileSync } from 'node:fs'; import { makeDb } from '../dev/db.mjs'; import { updateForecast, updateEstimate, api } from '../src/worker.js';
const DB = await makeDb(), now = Date.now(); await updateForecast(DB, now); await updateEstimate(DB, now);
const get = async p => (await api(new Request('https://x/api/' + p), { DB }, now)).json(), d = { ...await get('estimate'), sources: (await get('status')).sources }, r = p => readFileSync(new URL('../public/' + p, import.meta.url), 'utf8');
const js = r('i18n.js').replace('export const T', 'const T') + '\n' + r('icons.js').replace('export const icon', 'const icon') + '\nconst loadGrid = null, groundHeight = null;\n' + r('app.js').replace(/^import .*\n/gm, '');
writeFileSync(process.argv[2], `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#000000"><title>Above the Smog – Brașov</title>
<meta name="claude:search" content="Preview of a hiking app showing which altitudes around Brașov are likely above the winter smog. Shows one saved estimate with confidence, altitude zones, a 24-hour model forecast and the readings behind it. English and Romanian. Experimental, not safety advice.">
<style>${r('style.css')}</style></head>
<body><header id="top"></header><main id="hill"></main><nav id="bar"></nav><dialog id="sheet"></dialog>
<script>globalThis.SNAPSHOT=${JSON.stringify(d).replace(/</g, '\\u003c')}</script><script type="module">${js}</script></body></html>`);
console.log(new Date(now).toISOString(), d.headline, d.confidence, 'city', d.city.median, d.city.groups, 'groups; down:', d.down, 'layer', d.layer, 'stations', new Date(d.stations.ghimbav?.time).toISOString());
