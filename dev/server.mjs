// DEVELOPMENT ONLY. Serves invented SAMPLE DATA with a red banner. Nothing in dev/ is ever deployed.
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { estimate, outlook } from '../src/estimate.js'; import { config } from '../src/config.js'; import { api } from '../src/worker.js'; import { makeDb } from './db.mjs';
const H = 3600e3, types = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', webmanifest: 'application/manifest+json', bin: 'application/octet-stream' };
export function sample(kind, now = Date.now()) {
  const st = (g, p, f, s) => Object.fromEntries(Object.entries({ ghimbav: g, predeal: p, fundata: f, sinaia: s }).map(([k, temp]) => [k, { temp, time: now - 20 * 60e3, humidity: kind === 'fog' ? 99 : 80, wind: 1 }]));
  const pm = { clean: [5, 6, 4, 7, 5, 8], extreme: [5, 6, 4, 7, 5, 400] }[kind] ?? [35, 40, 38, 30, 45, 33], cold = kind !== 'normal' && kind !== 'clean';
  const inp = { now, readings: kind === 'missing' ? [] : pm.map((v, i) => ({ id: 'SAMPLE-' + i, source: 'SAMPLE', url: '#now', lat: 45.63 + i * 0.008, lon: 25.6, ground_m: 570, pm25: v, temp: 0, humidity: 80, time: now - 6e5 })), stations: kind === 'conflict' ? st(0, -5, 4, 3) : cold ? st(-6, -4, -2, -2) : st(5, 1, -1, -2),
    forecast: { run: now - 6 * H, steps: [0, 3, 6, 9, 12, 15, 18, 21, 24].map(h => ({ time: now + h * H, pbl: cold ? 200 + h * 10 : 1200, cooling: cold ? -0.4 : 0.8 })) }, reports: kind === 'report' ? [{ zone: 'upper_tampa', sky: 'clear', pm25: null, observed_at: now - 30 * 60e3 }] : [], down: kind === 'missing' ? ['uradmonitor'] : [] };
  const made_at = now - (kind === 'stale' ? 4 * H : 8 * 60e3);
  return { made_at, now, ...estimate(inp), stations: Object.fromEntries(Object.entries(inp.stations).map(([k, o]) => [k, { ...o, name: config.stations[k].name, elevationM: config.stations[k].elevationM }])), mountain: null, reports: inp.reports, run: inp.forecast.run, outlook: outlook(inp.forecast, now), maxAgeMin: config.estimateMaxAgeMin };
}
export async function serve(port = 8788) {
  const env = { DB: await makeDb(), INVITE_CODE: 'test', ADMIN_CODE: 'admin' }; let kind = 'inversion';
  const s = http.createServer(async (q, r) => {
    const u = new URL(q.url, 'http://localhost'), send = (b, type, code = 200) => { r.writeHead(code, { 'content-type': type }); r.end(b); };
    if (u.searchParams.has('sample')) kind = u.searchParams.get('sample');
    if (u.pathname.startsWith('/api/estimate')) return send(JSON.stringify(sample(kind)), 'application/json');
    if (u.pathname.startsWith('/api/')) { const chunks = []; for await (const c of q) chunks.push(c); const x = await api(new Request(u, { method: q.method, headers: q.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }), env); return send(await x.text(), 'application/json', x.status); }
    const p = u.pathname === '/' ? '/index.html' : u.pathname; if (p.includes('..')) return send('', 'text/plain', 400);
    try { let b = await readFile(new URL('../public' + p, import.meta.url)); if (p === '/index.html') b = b.toString().replace('<body>', '<body><p style="background:#b00020;color:#fff;margin:0;padding:6px;text-align:center;font-weight:700">SAMPLE DATA – development only</p>'); send(b, types[p.split('.').pop()] ?? 'text/plain'); } catch { send('not found', 'text/plain', 404); }
  });
  await new Promise(k => s.listen(port, k)); return s;
}
if (process.argv[1]?.endsWith('dev/server.mjs')) { await serve(); console.log('http://localhost:8788/?sample=inversion  (clean, normal, extreme, fog, conflict, missing, stale, report)'); }
