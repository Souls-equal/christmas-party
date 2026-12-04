/* Deterministic smooth, closed kart circuit; this module does not call api. */
export const RACE_START = [-787.5, 1059, -894.5];
export const RACE_SPAWN = [-769.5, 1059, -916.5];
export const ROAD_Y = 1058;
function rng(seed) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}
const key = (x, z) => x + "," + z;
export function waitingFloor() {
  const tiles = new Map(), sx = Math.floor(RACE_SPAWN[0]), sz = Math.floor(RACE_SPAWN[2]);
  for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++) {
    const edge = Math.abs(dx) === 8 || Math.abs(dz) === 8;
    tiles.set(key(sx + dx, sz + dz), edge ? ((dx + dz) % 2 ? "Orange Wool" : "White Wool") : "White Chalk");
  }
  return tiles;
}
export function raceTrack(seed) {
  const random = rng(seed), rx = 115 + random() * 35, rz = 85 + random() * 35;
  // Small low-frequency offsets make every loop different without sharp turns.
  const ax = (random() - .5) * 12, bx = (random() - .5) * 6;
  const az = (random() - .5) * 12, bz = (random() - .5) * 6;
  const side = random() < .5 ? -1 : 1;
  const best = new Map(), samples = 1200, radius = 5.5;
  for (let i = 0; i < samples; i++) {
    const t = i * 2 * Math.PI / samples;
    const cx = RACE_START[0] + side * (rx * (1 - Math.cos(t)) - ax * (Math.cos(2*t)-1) - bx * (Math.cos(3*t)-1));
    const cz = RACE_START[2] + rz * Math.sin(t) + az * Math.sin(2*t) + bz * Math.sin(3*t);
    const x0 = Math.floor(cx), z0 = Math.floor(cz);
    for (let x = x0 - 6; x <= x0 + 6; x++) for (let z = z0 - 6; z <= z0 + 6; z++) {
      const d2 = (x + .5 - cx) ** 2 + (z + .5 - cz) ** 2;
      if (d2 > radius ** 2) continue;
      const k = key(x,z), old = best.get(k);
      if (!old || d2 < old.d2) best.set(k, { d2, sample: i });
    }
  }
  const tiles = new Map();
  for (const [k, {d2, sample}] of best) {
    const border = d2 >= 20.25;
    const color = border ? (Math.floor(sample / 8) % 2 ? "Orange Wool" : "White Wool")
      : d2 <= 1 && Math.floor(sample / 12) % 2 === 0 ? "Block of Coal" : "White Chalk";
    tiles.set(k, color);
  }
  return tiles;
}
