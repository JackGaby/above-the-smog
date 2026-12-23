// go=true for an upload, or when the last saved update is over 20 minutes old. Stops duplicate runs and duplicate chains.
import { readFileSync } from 'node:fs';
let last = 0; try { last = Math.max(0, ...JSON.parse(readFileSync('state/state.json')).predictions.map(p => p.made_at)); } catch { /* first run */ }
console.log(`go=${process.env.GITHUB_EVENT_NAME === 'push' || Date.now() - last > 20 * 60e3}\nstarted=${Math.floor(Date.now() / 1000)}`);
