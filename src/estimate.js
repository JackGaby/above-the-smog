// Pure functions: same inputs + same config = same answer. No network, no clock.
import { config as defaults } from './config.js';

const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 77.7);
export const quantile = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b), p = (s.length - 1) * q, i = Math.floor(p);
  return s[i] + ((s[i + 1] ?? s[i]) - s[i]) * (p - i);
};
const median = xs => quantile(xs, 0.5);
const round = (x, n = 1) => Math.round(x * 10 ** n) / 10 ** n;
const lower = (a, b) => (rank[a] <= rank[b] ? a : b);
const rank = { low: 0, medium: 1, high: 2 };
const isNum = x => typeof x === 'number' && Number.isFinite(x);

/** Marks each PM reading as used or rejected, with the reason. */
export function checkReadings(readings, { now, history = [], refHumidity = null }, c = defaults) {
  // Compared with other sensors, not the weather station: low-cost units all run a little warm.
  const temps = readings.map(r => r.temp).filter(isNum), typical = temps.length >= 4 ? median(temps) : null;
  const out = readings.map(r => {
    let reject = null;
    if (!isNum(r.pm25) || r.pm25 < c.pm.min || r.pm25 > c.pm.max) reject = 'impossible';
    else if (!isNum(r.time) || now - r.time > c.maxReadingAgeMin * 60e3 || r.time - now > 10 * 60e3) reject = 'old';
    else if (r.indoor) reject = 'indoor';
    else if (km(r, c.city) > c.city.radiusKm || (r.ground_m ?? 0) >= c.city.maxGroundM) reject = 'outside_city';
    else if (isNum(typical) && isNum(r.temp) && r.temp - typical > c.pm.indoorTempExcess) reject = 'maybe_indoor';
    else if (history.length >= c.pm.stuckRuns - 1 && history.slice(0, c.pm.stuckRuns - 1).every(h => h[r.id] === r.pm25)) reject = 'stuck';
    const fog = [r.humidity, refHumidity].some(h => isNum(h) && h > c.pm.fogHumidity);
    return { ...r, reject, fog };
  });
  const ok = out.filter(r => !r.reject);
  if (ok.length >= 4) {
    const m = median(ok.map(r => r.pm25)), mad = median(ok.map(r => Math.abs(r.pm25 - m)));
    const limit = Math.max(c.pm.outlierAbs, c.pm.outlierMads * mad);
    for (const r of ok) if (Math.abs(r.pm25 - m) > limit) r.reject = 'far_from_neighbours';
  }
  return out;
}

export function cityPollution(checked, c = defaults) {
  const groups = [];
  for (const r of checked.filter(r => !r.reject)) {
    const g = groups.find(g => g.some(x => km(x, r) < c.pm.groupKm));
    g ? g.push(r) : groups.push([r]);
  }
  const v = groups.map(g => median(g.map(r => r.pm25)));
  const used = groups.flat();
  const base = { groups: groups.length, sensors: used.length };
  if (groups.length < c.pm.minGroups) return { ...base, state: 'unknown' };
  const m = median(v), q1 = quantile(v, 0.25), q3 = quantile(v, 0.75);
  return {
    ...base, median: round(m), q1: round(q1), q3: round(q3),
    foggy: used.filter(r => r.fog).length > used.length / 2,
    state: m >= c.pm.elevated ? 'elevated' : q3 < c.pm.cleanUpperQuartile ? 'clean' : 'mixed',
  };
}

const kind = (g, c) => (g >= c.trapping.mixing ? 'mixing' : g >= c.trapping.inversion ? 'partial' : 'inversion');

/** Temperature change between Ghimbav and each mountain station at the SAME hour. */
export function trapping(stations, now, c = defaults) {
  const fresh = o => o && isNum(o.temp) && isNum(o.time) && now - o.time <= c.maxReadingAgeMin * 60e3 && o.time - now < 10 * 60e3;
  const low = stations.ghimbav;
  if (!fresh(low)) return { state: 'unknown', pairs: [] };
  const pairs = c.trapping.pairs.filter(k => fresh(stations[k]) && stations[k].time === low.time).map(k => {
    const g = (low.temp - stations[k].temp) / (c.stations[k].elevationM - c.stations.ghimbav.elevationM) * 100;
    return { station: k, cooling: round(g, 2), kind: kind(g, c) };
  });
  if (pairs.length < c.trapping.minPairs) return { state: 'unknown', pairs };
  const g = pairs.map(p => p.cooling), kinds = new Set(pairs.map(p => p.kind));
  const windy = isNum(low.wind) && low.wind >= c.trapping.windyMs;
  const state = kind(median(g), c);
  // Mixing at one station and inversion at another, or wind against trapping: contradictory.
  const conflict = (kinds.has('mixing') && kinds.has('inversion')) || (windy && state !== 'mixing');
  return { state: conflict ? 'conflict' : state, pairs, windy, spread: round(Math.max(...g) - Math.min(...g), 2),
    agree: kinds.size === 1 && Math.max(...g) - Math.min(...g) <= c.trapping.maxSpread && pairs.length === c.trapping.pairs.length };
}

export function layerRange(step, c = defaults) {
  if (!step || !isNum(step.pbl) || step.pbl < 0) return null;
  const t = Math.max(step.pbl, c.layer.minThicknessM), to50 = x => Math.round(x / 50) * 50;
  return { low: to50(c.city.elevationM + t * c.layer.lowFactor), high: to50(c.city.elevationM + t * c.layer.highFactor + c.layer.extraM), deep: step.pbl >= c.layer.deepM };
}

export function currentStep(forecast, now, c = defaults) {
  if (!forecast || now - forecast.run > c.forecast.maxRunAgeH * 3600e3) return null;
  const best = [...forecast.steps].sort((a, b) => Math.abs(a.time - now) - Math.abs(b.time - now))[0];
  return best && Math.abs(best.time - now) <= c.forecast.maxStepGapH * 3600e3 ? best : null;
}

/** What friends saw recently, per zone. */
export function reportEvidence(reports, now, c = defaults) {
  const by = {};
  for (const r of reports) {
    if (r.deleted || now - r.observed_at > c.reports.maxAgeMin * 60e3 || r.observed_at > now + 10 * 60e3) continue;
    // A meter reading outranks the eye: clear-looking air can still be polluted.
    const says = isNum(r.pm25) ? (r.pm25 >= c.pm.elevated ? 'smoggy' : 'cleaner') : { hazy: 'smoggy', clear: 'cleaner' }[r.sky];
    if (says) (by[r.zone] ??= []).push({ says, meter: isNum(r.pm25) });
  }
  return Object.fromEntries(Object.entries(by).map(([z, e]) => {
    const s = new Set(e.map(x => x.says));
    return [z, { says: s.size > 1 ? 'conflict' : [...s][0], meter: e.some(x => x.meter), count: e.length }];
  }));
}

/**
 * inputs: { now, readings, history, stations, forecast, reports, down: [names of sources that failed] }
 */
export function estimate(inputs, c = defaults) {
  const { now } = inputs, down = inputs.down ?? [];
  const low = inputs.stations?.ghimbav;
  const refOk = low && now - low.time <= c.maxReadingAgeMin * 60e3;
  const readings = checkReadings(inputs.readings ?? [], { now, history: inputs.history, refHumidity: refOk ? low.humidity : null }, c);
  const city = cityPollution(readings, c);
  const trap = trapping(inputs.stations ?? {}, now, c);
  const layer = layerRange(currentStep(inputs.forecast, now, c), c);
  const seen = reportEvidence(inputs.reports ?? [], now, c);
  const trapped = trap.state === 'partial' || trap.state === 'inversion';
  const heightUsable = trapped && layer && !layer.deep;

  // Best confidence this evidence could support.
  let cap = c.allowHigh ? 'high' : 'medium';
  if (down.length || city.foggy || !trap.agree || !layer) cap = lower(cap, 'low');

  const unclear = why => ({ status: 'unclear', confidence: 'low', why });
  const zones = c.zones.map(z => {
    let r;
    if (city.state === 'unknown') r = unclear('few_sensors');
    else if (city.state === 'mixed') r = unclear('city_mixed');
    else if (z.id === 'city') r = { status: city.state === 'clean' ? 'cleaner' : 'smoggy', confidence: cap, why: city.state === 'clean' ? 'city_clean' : 'city_elevated' };
    else if (city.state === 'clean') r = { status: 'cleaner', confidence: 'low', why: 'city_clean_no_local' };
    else if (trap.state === 'unknown') r = unclear('no_stations');
    else if (trap.state === 'conflict') r = unclear('stations_conflict');
    else if (trap.state === 'mixing') r = unclear('polluted_mixing');
    else if (z.id === 'lower_tampa' || z.id === 'upper_tampa') r = unclear('tampa_no_local');
    else if (!layer) r = unclear('no_forecast');
    else if (!heightUsable) r = unclear('model_disagrees');
    else if (z.from < layer.high) r = unclear('layer_may_reach');
    else r = { status: 'cleaner', confidence: lower(cap, 'medium'), why: 'above_layer' };

    const e = seen[z.id];
    if (e && z.id !== 'city') {
      if (e.says === 'conflict') r = unclear('reports_conflict');
      else if (e.says === 'smoggy') r = r.status === 'cleaner' ? unclear('report_disagrees') : { status: 'smoggy', confidence: 'low', why: 'report_smoggy' };
      else if (r.status !== 'cleaner' && city.state !== 'unknown') r = { status: 'cleaner', confidence: 'low', why: e.meter ? 'report_meter_clean' : 'report_clear' };
    }
    return { id: z.id, from: z.from, to: z.to, ...r };
  });
  // Haze reported at some height means the zones above it cannot be called cleaner without their own report.
  const hazyAt = zones.findLastIndex(z => z.id !== 'city' && ['smoggy', 'conflict'].includes(seen[z.id]?.says));
  if (hazyAt >= 0) zones.forEach((z, i) => { if (i > hazyAt && z.status === 'cleaner' && seen[z.id]?.says !== 'cleaner') Object.assign(z, unclear('haze_below')); });

  const m = inputs.mountain, high = m && isNum(m.pm25) && m.pm25 >= c.pm.elevated && m.pm25 <= c.pm.max && now - m.time <= c.maxReadingAgeMin * 60e3;
  if (high && city.state === 'elevated') for (const z of zones) if (z.why === 'above_layer') Object.assign(z, unclear('mountain_polluted'));

  const zone = id => zones.find(z => z.id === id);
  let headline = 'unclear', main = zones.find(z => z.id !== 'city' && z.status === 'unclear') ?? zone('city');
  if (city.state === 'clean' && !zones.some(z => z.status !== 'cleaner')) [headline, main] = ['height_matters_little', zone('city')];
  else if (city.state === 'elevated' && zone('upper_tampa').status === 'cleaner') [headline, main] = ['upper_tampa_ok', zone('upper_tampa')];
  else if (city.state === 'elevated' && zone('poiana').status === 'cleaner') [headline, main] = ['start_poiana', zone('poiana')];
  const cleanerAbove = city.state === 'elevated' ? zones.find((z, i) => i > 0 && zones.slice(i).every(x => x.status === 'cleaner'))?.from ?? null : null;

  return { method: c.method, headline, confidence: headline === 'unclear' ? 'low' : main.confidence, reason: main.why, zones, cleanerAbove, city, trapping: trap, layer, readings, down };
}

/** Model only. Says how the air may behave, never how polluted it will be. */
export function outlook(forecast, now, c = defaults) {
  if (!forecast || now - forecast.run > c.forecast.maxRunAgeH * 3600e3) return [];
  return forecast.steps.filter(s => s.time > now && s.time <= now + c.forecast.hours * 3600e3).map(s => {
    const l = layerRange(s, c);
    return { time: s.time, air: s.cooling == null || !l ? 'unclear' : kind(s.cooling, c) === 'mixing' || l.deep ? (l.deep ? 'mixing' : 'unclear') : 'trapped', low: l?.low, high: l?.high };
  });
}
