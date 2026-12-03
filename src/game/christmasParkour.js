/* Christmas Parkour: temporary shared platforms, generated near players.
 * Block API: Bloxdy/code-api API_REFERENCE.md, BLOCK_NAMES.txt. */
import { minigameById } from "../core/portals.js";
import { currentVariation } from "./portals.js";

const GAME = minigameById("christmas_parkour");
const START = [2095, 1001, 2076];
const SPACING = 4, LIFETIME = 3500, REAPPEAR_DELAY = 1000, SCAN_INTERVAL = 250;
const players = new Set(), platforms = new Map(), cooldowns = new Map(), reported = new Set();
let nextScan = 0;
function inGame() { return currentVariation() === GAME.variation; }
function report(label, error) {
  if (reported.has(label)) return;
  reported.add(label);
  try { api.log("[Christmas Parkour] " + label + ": " + (error?.message || String(error))); } catch (_) {}
}
function cells(index) {
  const x = START[0] + index * SPACING, y = START[1], z = START[2];
  return [[x,y,z], [x+1,y,z], [x,y,z+1], [x+1,y,z+1]];
}
function build(index, now) {
  const positions = cells(index), block = index % 2 ? "Green Wool" : "Red Wool";
  try {
    // Never replace existing terrain and never guess about unloaded chunks.
    if (!positions.every(([x,y,z]) => api.isBlockInLoadedChunk(x,y,z) && api.getBlock(x,y,z) === "Air")) return;
    const platform = { positions: [], block, expires: now };
    platforms.set(index, platform);
    for (const pos of positions) {
      // Track before the write, so even a write that throws after changing a
      // block can be cleaned up. Only our own material is ever removed.
      platform.positions.push(pos);
      api.setBlock(...pos, block);
    }
    platform.expires = now + LIFETIME;
  } catch (error) { report("build", error); }
}
function cleanup(now, all = false) {
  for (const [index, platform] of platforms) {
    if (!all && now < platform.expires) continue;
    const remaining = [];
    for (const pos of platform.positions) {
      try {
        if (!api.isBlockInLoadedChunk(...pos)) { remaining.push(pos); continue; }
        if (api.getBlock(...pos) === platform.block) api.setBlock(...pos, "Air");
      } catch (error) { remaining.push(pos); report("cleanup", error); }
    }
    platform.positions = remaining;
    if (!remaining.length) {
      platforms.delete(index);
      if (!all) cooldowns.set(index, now + REAPPEAR_DELAY);
    }
  }
  for (const [index, until] of cooldowns) if (now >= until) cooldowns.delete(index);
}
export function join(id) { if (inGame()) players.add(id); }
export function leave(id) {
  players.delete(id);
  if (inGame() && players.size === 0) cleanup(Date.now(), true);
}
export function close() { if (inGame()) cleanup(Date.now(), true); players.clear(); }
export function tick() {
  if (!inGame()) return;
  const now = Date.now();
  cleanup(now);
  if (now < nextScan || players.size === 0) return;
  nextScan = now + SCAN_INTERVAL;
  const wanted = new Set();
  for (const id of players) {
    try {
      const pos = api.getPosition(id);
      if (!Array.isArray(pos) || pos.length < 3 || !pos.slice(0,3).every(Number.isFinite)) continue;
      // Begin shortly before the first platform, and only follow players
      // who are close to the route and approximately at platform height.
      if (pos[0] < START[0] - 13 || Math.abs(pos[2] - START[2]) > 12 || Math.abs(pos[1] - (START[1] + 1)) > 8) continue;
      const first = Math.max(0, Math.floor((pos[0] - START[0]) / SPACING));
      for (let index = first; index < first + 4; index++) wanted.add(index);
    } catch (error) { report("player position", error); }
  }
  for (const index of wanted) if (!platforms.has(index) && !cooldowns.has(index)) build(index, now);
}
