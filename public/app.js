import { T } from './i18n.js';
import { icon } from './icons.js';
import { loadGrid, groundHeight } from './geo.js';
const snap = globalThis.SNAPSHOT; // set only by scripts/snapshot.mjs
const $ = s => document.querySelector(s), sheet = $('#sheet');
const store = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } } };
let lang = store.get('lang') ?? (navigator.language?.startsWith('ro') ? 'ro' : 'en');
let data = snap ?? store.get('estimate2'), skew = snap ? 0 : store.get('skew') ?? 0, online = true, tried = !!snap, me = null, watch = null, open = null;
const t = (k, v = {}) => (T[lang][k] ?? k).replace(/\{(\w)\}/g, (_, x) => v[x]);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const now = () => Date.now() + skew; // corrected clock: a wrong phone clock must not make old data look fresh
const loc = () => (lang === 'ro' ? 'ro-RO' : 'en-GB'), nf = (x, d = 0) => Number(x).toLocaleString(loc(), { maximumFractionDigits: d });
const clock = ms => new Date(ms).toLocaleTimeString(loc(), { timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit' });
const age = ms => { const m = Math.max(0, Math.round((now() - ms) / 60e3)); return t('ago', { x: m < 90 ? `${m} min` : `${nf(m / 60, m < 600 ? 1 : 0)} h` }); };
const fresh = () => !!data?.made_at && now() - data.made_at < data.maxAgeMin * 60e3 && now() - data.made_at > -5 * 60e3;
const ZONES = [['postavaru', 1100, 1800], ['poiana', 1000, 1100], ['upper_tampa', 800, 960], ['lower_tampa', 640, 800], ['city', 0, 640]];
const range = (id, a, b) => (id === 'city' ? `< ${nf(b)} m` : id === 'postavaru' ? `> ${nf(a)} m` : `${nf(a)}–${nf(b)} m`);
const inZone = ([, a, b]) => me?.m !== undefined && me.high >= a && me.low < b;

// European Air Quality Index, hourly PM2.5 bands (EEA): upper limits in µg/m³
const BANDS = [[5, 'good', 'cleaner'], [15, 'fair', 'cleaner'], [50, 'moderate', 'moderate'], [90, 'poor', 'smoggy'], [140, 'very_poor', 'smoggy'], [Infinity, 'extreme', 'smoggy']];
const band = x => BANDS.find(b => Math.round(x) <= b[0]);
const ug = x => `${nf(Math.round(x))}<i> µg/m³</i>`;
const peak = () => { const m = data?.mountain; return fresh() && m?.pm25 != null && m.pm25 >= 0 && m.pm25 <= 1000 && data.made_at - m.time < 2 * 3600e3 ? m : null; };
const scale = x => `<div class="scale" aria-hidden="true">${BANDS.map(b => `<span class="${b[2]}${b === band(x) ? ' on' : ''}"></span>`).join('')}</div>`;
/** What a card shows: [colour, big value, word, where it comes from]. Numbers appear only where something was measured. */
function card(z, s) {
  if (s === 'none') return ['none', '', '', ''];
  const d = data, m = peak(), l = d.layer, why = d.zones.find(x => x.id === z[0])?.why;
  if (z[0] === 'city' && d.city.median !== undefined) { const b = band(d.city.median); return [b[2], ug(d.city.median), t('q_' + b[1]), t('p_city', { n: d.city.groups })]; }
  const top = l && why !== 'city_clean_no_local' ? why === 'above_layer' ? t('p_above', { n: nf(z[1] - l.high) }) : t('p_top', { a: nf(l.low), b: nf(l.high) }) : t('p_none');
  if (z[0] === 'postavaru' && m) return s === 'cleaner' ? [s, ug(m.pm25), t('q_' + band(m.pm25)[1]), t('p_peak', { n: nf(m.elevationM) })] : [s, t('w_' + s), '', t('p_peak_v', { n: nf(Math.round(m.pm25)) })];
  return [s, t('w_' + s), s === 'unclear' ? '' : t('likely'), top];
}

function draw() {
  const ok = fresh(), d = data;
  document.documentElement.lang = lang; document.title = `${t('title')} – Brașov`;
  const head = ok ? d.headline : 'none';
  const line = !ok ? t(!data && !tried ? 's_wait' : 's_none') : head === 'unclear' ? t(d.reason) : t('s_' + head, { q: data?.city?.median !== undefined ? t('q_' + band(data.city.median)[1]).toLowerCase() : '' });
  $('#top').innerHTML = `<div class="row"><span>${snap ? t('preview') : online ? t('exp') : t('offline')}</span><div><button data-do="lang" aria-label="Language / Limba">${t('other')}</button><button data-do="info" aria-label="${t('i_title')}">${icon('info')}</button></div></div>
    <h1>${t('h_' + head)}</h1><p>${line}</p><p class="meta">${[ok && t('c_' + d.confidence), d?.made_at && age(d.made_at)].filter(Boolean).join(' · ')}</p>`;
  const here = ZONES.filter(inZone), best = ok ? { start_poiana: 'poiana', upper_tampa_ok: 'upper_tampa' }[d.headline] : null;
  $('#hill').innerHTML = ZONES.map(z => { const s = ok ? d.zones.find(x => x.id === z[0])?.status ?? 'unclear' : 'none';
    const [cls, value, word, proof] = card(z, s);
    return `<button class="z ${cls}${z[0] === best ? ' best' : ''}" data-zone="${z[0]}"><span class="badge">${icon(z[0])}</span><small class="name">${t(z[0])}${here[0] === z ? `<span class="me">${t('you')} ${me.typed ? '' : '≈ '}${nf(Math.round(me.m / 10) * 10)} m</span>` : ''}</small><b>${range(...z)}</b><b class="val">${value}</b><small class="proof">${proof}</small><small class="word">${word}</small></button>`; }).join('');
  $('#bar').innerHTML = ['where', 'next', 'why'].map(k => `<button data-do="${k}" aria-pressed="${k === 'where' && !!me}">${icon(k)}${t('b_' + k)}</button>`).join('');
  if (open && sheet.open) fill();
}

const S = {
  zone(id) {
    const z = fresh() && data.zones.find(x => x.id === id), r = ZONES.find(x => x[0] === id); if (!z) return [t(id), `<p class="note">${range(...r)}</p><p>${t('s_none')}</p>`];
    const d = data, c = d.city, m = peak(), row = (a, b) => `<li><span>${a}</span><span>${b}</span></li>`, cityBand = c.median === undefined ? null : band(c.median), own = id === 'city' && cityBand;
    return [t(id), `<p class="note">${range(...r)}</p><p class="big ${own ? cityBand[2] : z.status}">${own ? ug(c.median) + ' · ' + t('q_' + cityBand[1]) : t(z.status)}</p>${own ? scale(c.median) + `<p class="note">${t('scale_note')}</p>` : `<p>${t(z.why)}</p>`}
      <ul class="list">${id === 'city' ? '' : row(t('n_here'), t('n_never'))}${cityBand ? row(`${t('city')}<br>${t('p_city', { n: c.groups })}`, `<b>${ug(c.median)}</b><br>${nf(Math.round(c.q1))}–${nf(Math.round(c.q3))}`) : ''}${m ? row(`Fundata, ${nf(m.elevationM)} m<br>${t('n_far')}`, `<b>${ug(m.pm25)}</b><br>${t('q_' + band(m.pm25)[1])}`) : ''}${d.layer ? row(`${t('y_layer')}<br>${t('n_model')}`, `<b>${nf(d.layer.low)}–${nf(d.layer.high)} m</b>`) : ''}${row(t('confidence'), t(z.confidence))}</ul>`];
  },
  where() {
    const form = `<form><input id="alt" aria-label="${t('w_type')}" placeholder="${t('w_type')}" type="number" inputmode="numeric" min="400" max="2600" required><button>${t('show')}</button></form>`;
    if (me?.m === undefined) return [t('b_where'), `${me?.msg ? `<p>${t(me.msg)}</p>` : ''}${form}<p class="note">${t('w_note')}</p>`];
    const at = ZONES.filter(inZone), st = fresh() ? [...new Set(at.map(z => data.zones.find(x => x.id === z[0])?.status))] : [];
    return [t('b_where'), `<p class="big">${me.typed ? '' : '≈ '}${nf(Math.round(me.m / 10) * 10)} m</p>${me.typed ? '' : `<p class="note">${nf(Math.floor(me.low / 10) * 10)}–${nf(Math.ceil(me.high / 10) * 10)} m</p>`}<p><b>${at.map(z => t(z[0])).join(' / ') || t('between')}</b>${fresh() ? `: ${t(st.length === 1 ? st[0] : 'unclear')}` : ''}</p><p>${!fresh() ? t('h_none') : data.headline === 'height_matters_little' ? t('h_height_matters_little') : data.cleanerAbove ? t('above', { n: nf(data.cleanerAbove) }) : ''}</p>${form}<p class="note">${t('w_note')}</p>`];
  },
  next() { const o = (data?.outlook ?? []).filter(s => s.time > now()); return [`${t('b_next')} · ${t('forecast')}`, o.length ? `<ul class="hours">${o.map(s => `<li><b>${clock(s.time)}</b>${t('air_' + s.air)}<span>${s.air === 'trapped' ? `${nf(s.low)}–${nf(s.high)} m` : ''}</span></li>`).join('')}</ul><p class="note">${t('next_note')} NOAA GFS, ${clock(data.outlookRun)}.</p>` : `<p>${t('next_none')}</p>`]; },
  why() {
    if (!data?.made_at || !fresh()) return [t('b_why'), `<p>${t('s_none')}</p>`];
    const d = data, c = d.city, p = d.trapping.pairs, g = p.map(x => -x.cooling), sg = x => (x > 0 ? '+' : '') + nf(x, 1);
    const li = (a, b, off) => `<li class="${off ? 'off' : ''}"><span>${a}</span><span>${b}</span></li>`;
    const pm = (r, note) => li(`<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.source)} ${esc(r.id.replace('sc-', ''))}</a><br>${nf(r.ground_m ?? r.elevationM)} m`, `${nf(r.pm25, 1)} µg/m³ · ${clock(r.time)}${note ? `<br>${note}` : ''}`, note);
    return [t('b_why'), `${d.down.length ? `<p class="warn">${t('y_down')}: ${d.down.map(x => t(x === 'forecast' ? 'forecastsrc' : x)).join(', ')}</p>` : ''}
      <div class="fact"><p>${t('y_city')}</p><p class="big">${c.median === undefined ? '–' : ug(c.median)}</p><p class="note">${t('y_city_n', { n: c.groups })}${c.q1 === undefined ? '' : ` · ${nf(c.q1)}–${nf(c.q3)}`}</p>${c.foggy ? `<p class="warn">${t('y_fog')}</p>` : ''}${c.median === undefined ? '' : scale(c.median)}</div>
      ${peak() ? `<div class="fact"><p>${t('y_peak')}</p><p class="big">${ug(peak().pm25)}</p><p class="note">Fundata, ${nf(peak().elevationM)} m · ${t('n_far')}</p></div>` : ''}
      <div class="fact"><p>${t('y_temp')}</p><p class="big">${g.length ? `${sg(Math.min(...g))}${sg(Math.min(...g)) === sg(Math.max(...g)) ? '' : ' … ' + sg(Math.max(...g))} °C` : '–'}</p><p class="note">${t('y_temp_n', { n: g.length })}</p></div>
      <div class="fact"><p>${t('y_layer')}</p><p class="big">${d.layer ? `${nf(d.layer.low)}–${nf(d.layer.high)} m` : '–'}</p><p class="note">${t('y_layer_n')}</p></div>
      <details><summary>${t('y_all')}</summary><ul class="list">${Object.values(d.stations).map(s => li(`${esc(s.name)} · ANM / MeteoGate<br>${nf(s.elevationM)} m`, `${nf(s.temp, 1)} °C · ${clock(s.time)}`)).join('')}${d.readings.filter(r => r.pm25 !== null).map(r => pm(r, r.reject ? t('y_unused') : '')).join('')}${d.mountain?.pm25 != null ? pm(d.mountain, `Fundata, ${t('context')}`) : ''}</ul></details>`];
  },
  info() {
    const st = data?.sources ?? [];
    return [t('i_title'), `<p>${t('i_1')}</p><p>${t('i_2')}</p><p><b><a href="tel:112">${t('i_sos')}</a></b> · <a href="https://www.salvamontromania.ro/" target="_blank" rel="noopener">Salvamont</a></p>
      ${snap ? '' : `<details><summary>${t('i_install')}</summary><p>${t('i_android')}</p><p>${t('i_iphone')}</p></details>`}
      ${st.length ? `<details><summary>${t('i_log')}</summary><ul class="list">${st.map(s => `<li><span>${t(s.name === 'forecast' ? 'forecastsrc' : s.name)}</span><span>${s.working ? '✓ ' + t('st_ok') : '✕ ' + t('st_bad')}<br>${s.lastOk ? age(s.lastOk) : '–'}</span></li>`).join('')}</ul></details>` : ''}
      <details><summary>${t('i_src')}</summary><p>Air quality data: uRADMonitor (<a href="https://www.uradmonitor.com" target="_blank" rel="noopener">https://www.uradmonitor.com</a>), licensed under CC BY 4.0</p><p>Measurements by <a href="https://sensor.community/" target="_blank" rel="noopener">Sensor.Community</a> contributors</p><p>Sursa datelor: Administrația Națională de Meteorologie (ANM) — <a href="https://opendata.geo.meteoromania.ro/" target="_blank" rel="noopener">Portalul de date deschise Meteo România</a>, CC BY 4.0, via EUMETNET MeteoGate</p><p>NOAA / NCEP Global Forecast System</p><p>Copernicus DEM GLO-30, © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved</p><p>${t('i_mod')}</p></details>`];
  },
};
function fill() {
  const typed = $('#alt')?.value, was = [...sheet.querySelectorAll('details')].map(x => x.open), focus = document.activeElement?.id;
  const [h, b] = S[open[0]](open[1]);
  sheet.innerHTML = `<div class="hd"><h2>${h}</h2><button data-do="close" aria-label="${t('close')}">${icon('close')}</button></div>${b}`;
  sheet.querySelectorAll('details').forEach((x, i) => { x.open = !!was[i]; });
  if (typed && $('#alt')) $('#alt').value = typed; if (focus === 'alt') $('#alt')?.focus();
}
const show = (k, arg) => { sheet.replaceChildren(); open = [k, arg]; fill(); if (!sheet.open) sheet.showModal(); };
sheet.addEventListener('close', () => { open = null; });
sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });

const stopWatch = () => { if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; };
async function locate() {
  if (me?.m !== undefined) return show('where');
  if (snap || !navigator.geolocation) { me = null; return show('where'); }
  me = { msg: 'w_wait' }; draw(); show('where'); stopWatch();
  let grid; try { grid = await loadGrid(); } catch { me = { msg: 'w_failed' }; return draw(); }
  watch = navigator.geolocation.watchPosition(p => { // used here, then forgotten
    me = groundHeight(grid, p.coords.latitude, p.coords.longitude, p.coords.accuracy ?? 500) ?? { msg: 'w_outside' }; draw();
  }, e => { if (e.code === 1 || me?.m === undefined) me = { msg: e.code === 1 ? 'w_denied' : 'w_failed' }; draw(); }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 30000 });
}
async function load() {
  if (snap) return draw();
  try {
    const r = await fetch('api/estimate.json?t=' + Math.floor(Date.now() / 60e3), { cache: 'no-store', signal: AbortSignal.timeout?.(15000) }); if (!r.ok) throw new Error(r.status);
    const d = await r.json(); if (!Array.isArray(d.zones) || !d.made_at) throw new Error('format');
    const server = Date.parse(r.headers.get('date') ?? ''); skew = Number.isFinite(server) ? server + 1e3 * (Number(r.headers.get('age')) || 0) - Date.now() : 0;
    data = d; online = true; store.set('estimate2', d); store.set('skew', skew);
  } catch { online = false; }
  tried = true; draw();
}
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.zone) return show('zone', b.dataset.zone);
  const k = b.dataset.do;
  if (k === 'lang') { lang = lang === 'en' ? 'ro' : 'en'; store.set('lang', lang); draw(); }
  else if (k === 'close') sheet.close(); else if (k === 'where') locate(); else if (k) show(k);
});
document.addEventListener('submit', e => { e.preventDefault(); const m = Number($('#alt').value); stopWatch(); me = { m, low: m, high: m, typed: true }; draw(); sheet.close(); });
addEventListener('online', load); addEventListener('offline', () => { online = false; draw(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden) load(); }, 5 * 60e3); setInterval(draw, 60e3);
draw(); load();
if (!snap && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => loadGrid()).catch(() => {});
