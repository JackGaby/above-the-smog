// Compares each hike report with the last estimate saved BEFORE the observation.
import { config } from './config.js';
export function wilson(k, n) {
  if (!n) return null;
  const z = 1.96, p = k / n, d = 1 + z * z / n, m = (p + z * z / (2 * n)) / d, w = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return [Math.max(0, m - w), Math.min(1, m + w)];
}
export function accuracy(pairs, c = config) {
  const blank = () => ({ cases: 0, unclear: 0, calledCleaner: 0, falseCleaner: 0, calledSmoggy: 0, falseSmoggy: 0 });
  const out = { eye: blank(), meter: blank() }, base = { cases: 0, falseCleaner: 0, methodFalseCleaner: 0, methodUnclear: 0 };
  const days = { all: new Set(), clean: new Set(), smoggy: new Set() };
  for (const { report: r, result: e } of pairs) {
    const meter = r.pm25 !== null && r.pm25 !== undefined;
    const bad = meter ? r.pm25 >= c.pm.elevated : r.sky === 'hazy' ? true : r.sky === 'clear' ? false : null;
    const said = e.zones.find(z => z.id === r.zone)?.status;
    if (bad === null || !said) continue;
    const s = out[meter ? 'meter' : 'eye']; s.cases++;
    if (said === 'unclear') s.unclear++;
    if (said === 'cleaner') { s.calledCleaner++; if (bad) s.falseCleaner++; }
    if (said === 'smoggy') { s.calledSmoggy++; if (!bad) s.falseSmoggy++; }
    if (r.zone === 'poiana' && e.city.state === 'elevated') { // simple rule: "city polluted -> go to Poiana"
      base.cases++; if (bad) base.falseCleaner++; if (bad && said === 'cleaner') base.methodFalseCleaner++; if (said === 'unclear') base.methodUnclear++;
    }
    const day = new Date(r.observed_at).toISOString().slice(0, 10); days.all.add(day);
    if (e.city.state === 'clean') days.clean.add(day); if (e.city.state === 'elevated') days.smoggy.add(day);
  }
  for (const s of Object.values(out)) { s.falseCleanerRange = wilson(s.falseCleaner, s.calledCleaner); s.unclearRange = wilson(s.unclear, s.cases); }
  base.range = wilson(base.falseCleaner, base.cases);
  const d = { all: days.all.size, clean: days.clean.size, smoggy: days.smoggy.size };
  const suggestions = [];
  const called = out.eye.calledCleaner + out.meter.calledCleaner, wrong = out.eye.falseCleaner + out.meter.falseCleaner;
  if (called >= 10 && wrong / called > 0.1) suggestions.push('raise_margin');
  if (out.eye.cases + out.meter.cases >= 20 && (out.eye.unclear + out.meter.unclear) / (out.eye.cases + out.meter.cases) > 0.7) suggestions.push('too_unclear');
  return { ...out, baseline: base, days: d, experimental: !(d.all >= 20 && d.clean && d.smoggy), suggestions };
}
