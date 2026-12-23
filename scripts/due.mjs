// Prints go=true unless the last saved update is under 20 minutes old. Extra schedule slots exist only because GitHub sometimes drops some.
import { readFileSync } from 'node:fs';
let last = 0; try { last = Math.max(0, ...JSON.parse(readFileSync('state/state.json')).predictions.map(p => p.made_at)); } catch { /* first run */ }
console.log(`go=${Date.now() - last > 20 * 60e3}`);
