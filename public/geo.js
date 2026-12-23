// Ground height from the bundled Copernicus GLO-30 cut-out (averaged to about 90 m cells). Runs on the phone only.
let grid;
export async function loadGrid() {
  if (grid) return grid;
  const [m, b] = await Promise.all([fetch('elevation.json').then(r => r.json()), fetch('elevation.bin').then(r => r.arrayBuffer())]);
  if (b.byteLength !== m.width * m.height * 2) throw new Error('elevation file damaged');
  return (grid = { ...m, h: new Int16Array(b) });
}
export function groundHeight(g, lat, lon, accuracyM) {
  if (lat > g.north || lat < g.south || lon < g.west || lon > g.east) return null;
  const cellLat = (g.north - g.south) / g.height, cellLon = (g.east - g.west) / g.width;
  const y = Math.min(g.height - 1, Math.floor((g.north - lat) / cellLat)), x = Math.min(g.width - 1, Math.floor((lon - g.west) / cellLon));
  const acc = Math.min(accuracyM, 2000) + 45, dy = Math.ceil(acc / (cellLat * 111200)), dx = Math.ceil(acc / (cellLon * 77700));
  let lo = Infinity, hi = -Infinity;
  for (let j = Math.max(0, y - dy); j <= Math.min(g.height - 1, y + dy); j++) for (let i = Math.max(0, x - dx); i <= Math.min(g.width - 1, x + dx); i++) {
    if (Math.hypot((j - y) * cellLat * 111200, (i - x) * cellLon * 77700) > acc) continue;
    const v = g.h[j * g.width + i]; lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  return { m: g.h[y * g.width + x], low: lo - 10, high: hi + 10 }; // plus about 10 m for the map's own error
}
