/* Ice Floor: the arena is rebuilt in bounded tick batches; no native timers.
 * The configured spawn is the centre of the first floor, not standing height. */
import { minigameById } from "../core/portals.js";
import { currentVariation } from "./portals.js";
import { createRound } from "./roundResults.js";
import * as spectators from "./spectator.js";
import { C, notice, text, title } from "./ui.js";

const GAME = minigameById("ice_floor");
const RADIUS = 25.5;
const FLOORS = 4;
const FLOOR_GAP = 20;
const FALL_Y = GAME.spawn[1] - (FLOORS - 1) * FLOOR_GAP - 5;
const WAITING_Y = GAME.spawn[1] + 5;
const WAITING_MIN_Y = WAITING_Y - 10;
const WAIT = 30_000;
const STEP_MS = 750;
const BUILD_BUDGET = 160;
const players = new Map();
const cracked = new Map();
const reported = new Set();
let round = null;
let phase = "waiting", countdown = null, buildIndex = 0, warmTicks = 0, ready = false, nextSidebar = 0;

// Circle membership uses the centre of each block, preserving symmetry around
// the exact (integer) teleport coordinates. Never write outside the disks.
const tiles = [];
const chunks = new Map();
for (let layer = 0; layer < FLOORS; layer++) {
  const y = GAME.spawn[1] - layer * FLOOR_GAP;
  for (let x = Math.floor(GAME.spawn[0] - RADIUS); x <= Math.floor(GAME.spawn[0] + RADIUS); x++) {
    for (let z = Math.floor(GAME.spawn[2] - RADIUS); z <= Math.floor(GAME.spawn[2] + RADIUS); z++) {
      const dx = x + 0.5 - GAME.spawn[0], dz = z + 0.5 - GAME.spawn[2];
      if (dx * dx + dz * dz > RADIUS * RADIUS) continue;
      tiles.push([x, y, z]);
      const key = [Math.floor(x / 32), Math.floor(y / 32), Math.floor(z / 32)].join(",");
      if (!chunks.has(key)) chunks.set(key, [x, y, z]);
    }
  }
}
function inGame() { return currentVariation() === GAME.variation; }
function report(label, error) {
  if (reported.has(label)) return;
  reported.add(label);
  try { api.log("[Ice Floor] " + label + ": " + (error?.message || String(error))); } catch (_) {}
}
function attempt(label, fn) {
  try { return fn(); } catch (error) { report(label, error); return null; }
}
function spectatorPosition(id) { attempt("spectator teleport", () => api.setPosition(id, GAME.spawn[0], WAITING_Y, GAME.spawn[2])); }
function rescueWaiting(id) {
  spectatorPosition(id);
  // Cancel fall momentum to prevent immediately falling back down again.
  attempt("waiting stop fall", () => api.setVelocity(id, 0, 0, 0));
}
function startingPositions(count) {
  // Stay one block away from the edge and prefer well separated ice tiles.
  const pool = tiles.filter(([, y]) => y === GAME.spawn[1]).filter(([x, , z]) =>
    (x + 0.5 - GAME.spawn[0]) ** 2 + (z + 0.5 - GAME.spawn[2]) ** 2 <= (RADIUS - 1.5) ** 2);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const selected = [];
  for (const [x, , z] of pool) {
    if (selected.length >= count) break;
    if (selected.every(([sx, , sz]) => (x + 0.5 - sx) ** 2 + (z + 0.5 - sz) ** 2 >= 9)) selected.push([x + 0.5, GAME.spawn[1] + 1, z + 0.5]);
  }
  for (const [x, , z] of pool) {
    if (selected.length >= count) break;
    if (!selected.some(([sx, , sz]) => sx === x + 0.5 && sz === z + 0.5)) selected.push([x + 0.5, GAME.spawn[1] + 1, z + 0.5]);
  }
  return selected;
}
function alive() { return [...players].filter(([, p]) => p.role === "active").map(([id]) => id); }
function announce(id, message) { attempt("message", () => api.sendMessage(id, message)); }
function sidebar() {
  for (const [id, p] of players) {
    const panel = title("ICE FLOOR", "Frozen");
    if (phase === "playing") {
      panel.push(text(p.role === "active" ? "Stay on the ice!" : "Spectator", p.role === "active" ? C.mint : C.ice, true),
        text("\nPlayers left: ", C.muted), text(alive().length, C.gold, true));
    } else if (!ready) panel.push(text("Rebuilding the ice...", C.ice, true));
    else if (countdown === null) panel.push(text("Waiting for 2 players", C.muted));
    else panel.push(text("Starts in: ", C.muted), text(Math.max(0, Math.ceil((countdown - Date.now()) / 1000)) + "s", C.gold, true));
    attempt("sidebar", () => api.setClientOption(id, "RightInfoText", panel));
  }
  nextSidebar = Date.now() + 1000;
}
function resetBuild() { ready = false; buildIndex = 0; warmTicks = 0; cracked.clear(); }
function loaded() {
  let all = true;
  for (const [x, y, z] of chunks.values()) {
    try {
      if (!api.isBlockInLoadedChunk(x, y, z)) {
        // Reading may request a chunk in some worlds; never assume it did.
        api.getBlock(x, y, z);
        all = false;
      }
    } catch (error) { report("chunk loading", error); all = false; }
  }
  return all;
}
function build() {
  if (ready || players.size === 0) return;
  if (!loaded()) { warmTicks = 0; buildIndex = 0; return; }
  // A newly loaded chunk may not accept writes immediately.
  if (++warmTicks < 4) return;
  let n = 0;
  while (buildIndex < tiles.length && n++ < BUILD_BUDGET) {
    const [x, y, z] = tiles[buildIndex];
    try {
      if (!api.isBlockInLoadedChunk(x, y, z)) { warmTicks = 0; buildIndex = 0; return; }
      api.setBlock(x, y, z, "Ice");
      buildIndex++;
    } catch (error) { report("arena rebuild", error); return; }
  }
  if (buildIndex === tiles.length) ready = true;
}
function finish(now) {
  const survivors = alive();
  if (survivors.length === 1) {
    const name = attempt("winner name", () => api.getEntityName(survivors[0])) || "Player";
    for (const id of players.keys()) announce(id, notice("fa-solid fa-trophy", "WINNER", name + " wins!", C.gold));
  } else for (const id of players.keys()) announce(id, notice("Frozen", "ROUND OVER", "No winner this round.", C.ice));
  round?.finish(players.keys());
  round = null;
  phase = "waiting";
  for (const [id, p] of players) { spectators.leave(id); p.role = "waiting"; spectatorPosition(id); }
  resetBuild();
  countdown = players.size >= 2 ? now + WAIT : null;
  sidebar();
}
function start() {
  if (players.size < 2 || !ready) return;
  if (!loaded()) { resetBuild(); return; }
  for (const id of players.keys()) if (!attempt("alive check", () => api.isAlive(id))) return;
  for (const id of players.keys()) if (!spectators.leave(id)) return;
  const positions = startingPositions(players.size);
  if (positions.length < players.size) return;
  round = createRound([...players.keys()]);
  phase = "playing";
  countdown = null;
  let i = 0;
  for (const [id, p] of players) {
    p.role = "active";
    const pos = positions[i++];
    attempt("starting teleport", () => api.setPosition(id, ...pos));
    attempt("starting stop fall", () => api.setVelocity(id, 0, 0, 0));
    announce(id, notice("Frozen", "GO", "Keep moving — the ice will break!", C.ice));
  }
  sidebar();
}
export function join(id) {
  if (!inGame()) return;
  players.set(id, { role: phase === "playing" ? "spectator" : "waiting" });
  spectatorPosition(id);
  if (phase === "playing") round?.attach(id);
  if (phase === "playing") spectators.enter(id, GAME.spawn, "peacefuladventure");
  if (phase === "waiting" && players.size >= 2 && countdown === null) countdown = Date.now() + WAIT;
  sidebar();
}
export function leave(id) {
  if (!inGame() || !players.has(id)) return;
  if (phase === "playing") {
    if (players.get(id).role === "active") round?.eliminate([id]);
    round?.detach(id);
  }
  spectators.leave(id);
  spectators.forget(id);
  players.delete(id);
  attempt("clear sidebar", () => api.setClientOptionToDefault(id, "RightInfoText"));
  if (phase === "playing" && alive().length <= 1) finish(Date.now());
  if (phase === "waiting" && players.size < 2) countdown = null;
  if (players.size === 0) resetBuild();
  sidebar();
}
function isTile(x, y, z) {
  const delta = GAME.spawn[1] - y;
  const dx = x + 0.5 - GAME.spawn[0], dz = z + 0.5 - GAME.spawn[2];
  return Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z) &&
    delta >= 0 && delta < FLOORS * FLOOR_GAP && delta % FLOOR_GAP === 0 && dx * dx + dz * dz <= RADIUS * RADIUS;
}
export function stand(id, x, y, z) {
  if (!inGame() || phase !== "playing" || players.get(id)?.role !== "active" || !isTile(x, y, z)) return;
  const key = [x, y, z].join(",");
  if (cracked.has(key)) return;
  try {
    if (api.getBlock(x, y, z) !== "Ice") return;
    api.setBlock(x, y, z, "Ice Bricks");
    cracked.set(key, { x, y, z, at: Date.now(), stage: 0 });
  } catch (error) { report("crack ice", error); }
}
function advanceCracks(now) {
  for (const [key, tile] of cracked) {
    if (now < tile.at + (tile.stage === 0 ? STEP_MS : STEP_MS * 2)) continue;
    try {
      const current = api.getBlock(tile.x, tile.y, tile.z);
      if (current === "Unloaded") continue;
      const expected = tile.stage === 0 ? "Ice Bricks" : "Ice Bricks Slab";
      if (current !== expected) { cracked.delete(key); continue; }
      if (tile.stage === 0 && now < tile.at + STEP_MS * 2) {
        api.setBlock(tile.x, tile.y, tile.z, "Ice Bricks Slab");
        tile.stage = 1;
      } else {
        api.setBlock(tile.x, tile.y, tile.z, "Air");
        cracked.delete(key);
      }
    } catch (error) { report("ice transition", error); }
  }
}
export function tick() {
  if (!inGame()) return;
  const now = Date.now();
  if (phase === "waiting") {
    build();
    for (const [id] of players) {
      spectators.leave(id); // Retry restoring a spectator before the next round.
      const pos = attempt("player position", () => api.getPosition(id));
      if (Array.isArray(pos) && Number.isFinite(pos[1]) && pos[1] < WAITING_MIN_Y) rescueWaiting(id);
    }
    if (countdown !== null && now >= countdown && ready) start();
  } else {
    advanceCracks(now);
    // Evaluate all falls before declaring a winner, so simultaneous falls tie.
    const fallen = [];
    for (const [id, p] of players) {
      const pos = attempt("player position", () => api.getPosition(id));
      if (!Array.isArray(pos) || !Number.isFinite(pos[1])) continue;
      if (p.role === "active" && pos[1] < FALL_Y) {
        fallen.push(id);
        p.role = "spectator";
        spectatorPosition(id);
        spectators.enter(id, GAME.spawn, "peacefuladventure");
        announce(id, notice("Frozen", "ELIMINATED", "You are now spectating.", C.coral));
      }
      if (p.role === "spectator") {
        spectators.enter(id, GAME.spawn, "peacefuladventure");
        spectators.confine(id);
      }
    }
    round?.eliminate(fallen);
    if (alive().length <= 1) finish(now);
  }
  if (now >= nextSidebar) sidebar();
}
