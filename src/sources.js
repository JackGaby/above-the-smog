// One adapter per source. Each validates its response and THROWS on anything unexpected,
// so a changed format becomes "source unavailable" instead of a wrong answer.
import { config } from './config.js';

const UA = 'above-the-smog/1.0 (non-commercial hiking estimate)';
export class FormatError extends Error {}
const need = (ok, msg) => { if (!ok) throw new FormatError(msg); };
const num = x => (x === null || x === '' || x === undefined || !Number.isFinite(Number(x)) ? null : Number(x));

export async function get(url, { fetchFn = fetch, as = 'text', timeout = 12000, tries = 2 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetchFn(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(timeout) });
      if (r.ok) return as === 'json' ? await r.json() : as === 'buffer' ? await r.arrayBuffer() : await r.text();
      last = new Error(`HTTP ${r.status}`);
      if (r.status < 500) break; // a refusal is not retried
    } catch (e) { last = e; }
  }
  throw last;
}

// --- uRADMonitor public widgets, CC BY 4.0 ---
export function parseEmbed(html, now) {
  need(html.includes('Live data: uRADMonitor'), 'uRADMonitor widget layout changed');
  const v = {};
  for (const m of html.matchAll(/<div class="v">([-\d.,]+)<span class="u">([^<]*)<\/span><\/div><div class="l">([^<]*)<\/div>/g)) v[m[3].trim()] = { value: num(m[1].replaceAll(',', '')), unit: m[2].trim() };
  need(Object.keys(v).length, 'uRADMonitor widget has no values');
  const t = html.match(/Updated (?:(\d+) (second|minute|min|hour|day|week|month|year)s? ago|just now)/i);
  need(t, 'uRADMonitor widget has no age');
  const unit = { second: 1e3, minute: 60e3, min: 60e3, hour: 3600e3, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 };
  if (v['PM2.5']) need(v['PM2.5'].unit === 'µg/m³', 'uRADMonitor PM2.5 unit changed');
  return { pm25: v['PM2.5']?.value ?? null, temp: v.Temperature?.value ?? null, humidity: v.Humidity?.value ?? null, time: now - (t[1] ? t[1] * unit[t[2].toLowerCase()] : 0) };
}

export async function uradmonitor(now, opt) {
  const list = [...config.sensors, config.mountainPm];
  const one = async s => ({ ...s, source: 'uRADMonitor', url: `https://www.uradmonitor.com/sensors/${s.id}/`,
    ...parseEmbed(await get(`https://www.uradmonitor.com/embed/sensor/${s.id}/`, opt), now) });
  const got = []; // a few at a time: gentler on the site, and fewer sensors go missing
  for (let i = 0; i < list.length; i += 5) got.push(...await Promise.allSettled(list.slice(i, i + 5).map(one)));
  got.forEach((r, i) => { if (r.status === 'rejected') console.log('uRADMonitor', list[i].id, 'missed:', r.reason?.message); });
  const ok = got.filter(r => r.status === 'fulfilled').map(r => r.value);
  const city = ok.filter(r => r.id !== config.mountainPm.id && r.pm25 !== null);
  if (city.length < config.sensors.length / 2) throw got.find(r => r.status === 'rejected')?.reason ?? new FormatError('most sensors stopped reporting PM2.5');
  return { readings: city, mountain: ok.find(r => r.id === config.mountainPm.id) ?? null };
}

// --- Sensor.Community ---
export function parseSensorCommunity(data) {
  need(Array.isArray(data), 'Sensor.Community did not return a list');
  const at = new Map();
  for (const r of data) {
    need(r?.location && Array.isArray(r.sensordatavalues) && typeof r.timestamp === 'string', 'Sensor.Community record changed');
    const time = Date.parse(r.timestamp.replace(' ', 'T') + 'Z'); // timestamps are UTC
    need(Number.isFinite(time), 'Sensor.Community timestamp changed');
    const l = r.location, id = 'sc-' + l.id, o = at.get(id) ?? { id, source: 'Sensor.Community', url: 'https://maps.sensor.community/', lat: num(l.latitude), lon: num(l.longitude), ground_m: num(l.altitude), indoor: Number(l.indoor) === 1, pm25: null, temp: null, humidity: null, time: 0 };
    const v = Object.fromEntries(r.sensordatavalues.map(x => [x.value_type, num(x.value)]));
    if ('P2' in v && time >= o.time) { o.pm25 = v.P2; o.time = time; }
    if ('humidity' in v) o.humidity = v.humidity;
    if ('temperature' in v) o.temp = v.temperature;
    at.set(id, o);
  }
  return [...at.values()].filter(o => o.pm25 !== null);
}
export const sensorCommunity = async (_, opt) => parseSensorCommunity(await get('https://data.sensor.community/airrohr/v1/filter/area=45.65,25.6,20', { ...opt, as: 'json' }));

// --- Official Romanian stations through EUMETNET MeteoGate, CC BY 4.0 ---
export function parseStation(d) {
  const list = d?.coverages ?? [d], series = {};
  need(list.every(c => c?.domain?.axes?.t?.values && c.ranges), 'MeteoGate format changed');
  for (const c of list) for (const [k, r] of Object.entries(c.ranges)) {
    const n = k.split(':'); // name:height:method:period
    if (['air_temperature', 'relative_humidity'].includes(n[0]) && n[3] === 'PT0S' || n[0] === 'wind_speed' && n[3] === 'PT10M') series[n[0]] = Object.fromEntries(c.domain.axes.t.values.map((t, i) => [t, num(r.values[i])]));
  }
  need(series.air_temperature, 'MeteoGate has no temperature');
  const times = Object.keys(series.air_temperature).filter(t => series.air_temperature[t] !== null);
  need(times.length, 'MeteoGate has no temperature values');
  const obs = t => ({ time: Date.parse(t), temp: series.air_temperature[t], humidity: series.relative_humidity?.[t] ?? null, wind: series.wind_speed?.[t] ?? null });
  const all = times.map(obs).sort((a, b) => b.time - a.time);
  need(all.every(o => Number.isFinite(o.time) && o.temp > -50 && o.temp < 50), 'MeteoGate values impossible');
  return all.slice(0, 3);
}
export async function stations(_, opt) {
  const keys = Object.keys(config.stations);
  const got = await Promise.allSettled(keys.map(async k => parseStation(await get(`https://api.meteogate.eu/eu-eumetnet-surface-observations/collections/observations/locations/${config.stations[k].wigos}`, { ...opt, as: 'json' }))));
  const by = Object.fromEntries(keys.map((k, i) => [k, got[i].value]).filter(([, v]) => v));
  if (!by.ghimbav || config.trapping.pairs.filter(k => by[k]).length < config.trapping.minPairs) throw got.find(r => r.status === 'rejected')?.reason ?? new Error('stations missing');
  return matchHours(by);
}
/** Newest hour at which Ghimbav and enough mountain stations all reported. */
export function matchHours(by) {
  for (const g of by.ghimbav) {
    const at = Object.fromEntries(Object.entries(by).map(([k, l]) => [k, l.find(o => o.time === g.time)]).filter(([, o]) => o));
    if (config.trapping.pairs.filter(k => at[k]).length >= config.trapping.minPairs) return at;
  }
  return { ghimbav: by.ghimbav[0] };
}

// --- NOAA GFS forecast, small cut-out, public domain ---
export function decodeGrib(buf) {
  const d = new DataView(buf), out = [];
  const sm = (v, bits) => (v & 2 ** (bits - 1) ? -(v - 2 ** (bits - 1)) : v), s16 = p => sm(d.getUint16(p), 16);
  const s32 = p => { const v = d.getUint32(p); return v >= 2 ** 31 ? -(v - 2 ** 31) : v; };
  let i = 0;
  while (i + 16 <= buf.byteLength) {
    need(d.getUint32(i) === 0x47524942 && d.getUint8(i + 7) === 2, 'forecast is not GRIB2');
    const end = i + Number(d.getBigUint64(i + 8)); need(end <= buf.byteLength, 'forecast file cut short');
    let p = i + 16, run, grid, prod, pack, hasMap = false;
    while (p < end - 4) {
      const len = d.getUint32(p), s = d.getUint8(p + 4); need(len >= 5, 'forecast section broken');
      if (s === 1) run = Date.UTC(d.getUint16(p + 12), d.getUint8(p + 14) - 1, d.getUint8(p + 15), d.getUint8(p + 16));
      if (s === 3) { need(d.getUint16(p + 12) === 0 && [0, 64].includes(d.getUint8(p + 71)), 'forecast grid changed');
        grid = { ni: d.getUint32(p + 30), nj: d.getUint32(p + 34), lat: s32(p + 46) / 1e6, lon: s32(p + 50) / 1e6, di: d.getUint32(p + 63) / 1e6, dj: d.getUint32(p + 67) / 1e6 }; }
      if (s === 4) { need(d.getUint16(p + 7) === 0 && d.getUint8(p + 17) === 1, 'forecast product changed');
        prod = { cat: d.getUint8(p + 9), num: d.getUint8(p + 10), hour: d.getUint32(p + 18), type: d.getUint8(p + 22), level: d.getUint32(p + 24) / 10 ** sm(d.getUint8(p + 23), 8) }; }
      if (s === 5) { need(d.getUint16(p + 9) === 0, 'forecast packing changed'); pack = { r: d.getFloat32(p + 11), e: s16(p + 15), dec: s16(p + 17), bits: d.getUint8(p + 19) }; }
      if (s === 6) hasMap = d.getUint8(p + 5) !== 255;
      if (s === 7) {
        need(run && grid && prod && pack && !hasMap, 'forecast message incomplete');
        const n = grid.ni * grid.nj, v = []; let bit = 0;
        need(n > 0 && n <= 400 && pack.bits <= 32 && 5 + Math.ceil(n * pack.bits / 8) <= len, 'forecast data size wrong');
        for (let k = 0; k < n; k++) { let x = 0; for (let b = 0; b < pack.bits; b++, bit++) x = x * 2 + ((d.getUint8(p + 5 + (bit >> 3)) >> (7 - (bit & 7))) & 1); v.push((pack.r + x * 2 ** pack.e) / 10 ** pack.dec); }
        out.push({ run, ...prod, grid, values: v });
      }
      p += len;
    }
    i = end;
  }
  need(out.length, 'forecast is empty');
  return out;
}

export function forecastStep(buf) {
  const m = decodeGrib(buf);
  const f = (cat, n, type, level) => m.find(x => x.cat === cat && x.num === n && x.type === type && (level === undefined || x.level === level));
  const terrain = f(3, 5, 1), t2 = f(0, 0, 103, 2), pbl = f(3, 196, 1), u = f(2, 2, 103, 10), w = f(2, 3, 103, 10);
  need(terrain && t2 && pbl && u && w, 'forecast is missing a field');
  // Use the grid point whose ground height is closest to the city.
  const k = terrain.values.reduce((b, h, i, a) => (Math.abs(h - config.city.elevationM) < Math.abs(a[b] - config.city.elevationM) ? i : b), 0);
  const ground = terrain.values[k]; need(Math.abs(ground - config.city.elevationM) < 200, 'forecast terrain does not match the city');
  const profile = m.filter(x => x.cat === 0 && x.num === 0 && x.type === 100).map(t => ({ hPa: t.level / 100, z: f(3, 5, 100, t.level)?.values[k], t: t.values[k] - 273.15 }))
    .filter(l => l.z > ground + 20).sort((a, b) => a.z - b.z).map(l => ({ hPa: l.hPa, z: Math.round(l.z), t: +l.t.toFixed(1) })); // levels below ground are ignored
  const T = t2.values[k] - 273.15, top = profile.filter(l => l.z > ground + 300).sort((a, b) => Math.abs(a.z - 1100) - Math.abs(b.z - 1100))[0];
  need(top && T > -60 && T < 60 && pbl.values[k] >= 0 && pbl.values[k] < 6000, 'forecast values impossible');
  return { run: t2.run, time: t2.run + t2.hour * 3600e3, groundM: Math.round(ground), t2m: +T.toFixed(1), pbl: Math.round(pbl.values[k]), wind: +Math.hypot(u.values[k], w.values[k]).toFixed(1), cooling: +((T - top.t) / (top.z - ground - 2) * 100).toFixed(2), profile };
}

const LEVELS = ['surface', '2_m_above_ground', '10_m_above_ground', '975_mb', '950_mb', '925_mb', '900_mb', '850_mb', '800_mb'];
export function gfsUrl(run, hour) {
  const d = new Date(run), day = d.toISOString().slice(0, 10).replaceAll('-', ''), h = String(d.getUTCHours()).padStart(2, '0');
  return `https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl?file=gfs.t${h}z.pgrb2.0p25.f${String(hour).padStart(3, '0')}&dir=%2Fgfs.${day}%2F${h}%2Fatmos&subregion=&toplat=45.75&bottomlat=45.5&leftlon=25.5&rightlon=25.75&${['TMP', 'HGT', 'HPBL', 'UGRD', 'VGRD'].map(v => `var_${v}=on`).join('&')}&${LEVELS.map(l => `lev_${l}=on`).join('&')}`;
}
/** Returns null when we already hold the newest run that should exist. */
export async function forecast(now, opt, haveRun = 0) {
  const newest = Math.floor((now - 4.5 * 3600e3) / 21600e3) * 21600e3;
  let last;
  for (const run of [newest, newest - 21600e3]) {
    if (run <= haveRun) { if (last) throw last; return null; } // a failed newer run is a failure, not "nothing new"
    try {
      const first = Math.max(3, Math.floor((now - run) / 10800e3) * 3), steps = [];
      for (let h = first; h <= first + 27; h += 3) steps.push(forecastStep(await get(gfsUrl(run, h), { ...opt, as: 'buffer', timeout: 20000, tries: 2 })));
      need(steps.every(s => s.run === run), 'forecast run mismatch');
      return { run, steps };
    } catch (e) { last = e; }
  }
  throw last;
}
