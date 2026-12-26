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
const WAITING_Y = GAME.spawn[1] + 6;
const WAITING_MIN_Y = WAITING_Y - 10;
const WAIT = 0;
const STEP_MS = 750;
const MIN_STEP_MS = 250;
const ACCELERATION_MS = 120_000;
const PUSH_RANGE = 3.5;
const PUSH_HORIZONTAL = 8;
const PUSH_VERTICAL = 3;
const PUSH_COOLDOWN_MS = 600;
const KIT_RETRY_MS = 1_000;
const PLAYER_MODE = "survivaladventure";
const BUILD_BUDGET = 160;
const players = new Map();
const cracked = new Map();
const reported = new Set();
let round = null;
let roundStartedAt = 0;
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
export function quickPlayState() { return { playing: phase === "playing", count: players.size }; }
function inGame() { return currentVariation() === GAME.variation; }
function report(label, error) {
  if (reported.has(label)) return;
  reported.add(label);
  try { api.log("[Ice Floor] " + label + ": " + (error?.message || String(error))); } catch (_) {}
}
function attempt(label, fn) {
  try { return fn(); } catch (error) { report(label, error); return null; }
}
// Never start a round with a player still in peaceful or spectator mode.
// Check the engine's actual result; failures are retried without flooding it.
function ensurePlayerMode(id, p, now) {
  if (now < p.nextModeRetry) return false;
  try {
    if (api.getPlayerGamemode(id) !== PLAYER_MODE) api.setPlayerGamemode(id, PLAYER_MODE);
    if (api.getPlayerGamemode(id) !== PLAYER_MODE) throw new Error("requested " + PLAYER_MODE + " but mode did not change");
    p.nextModeRetry = 0;
    return true;
  } catch (error) {
    p.nextModeRetry = now + KIT_RETRY_MS;
    report("player gamemode", error);
    return false;
  }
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
function giveStick(id, p, now) {
  if (p.stickGiven || now < p.nextKitRetry) return;
  p.nextKitRetry = now + KIT_RETRY_MS;
  try {
    const added = api.giveItem(id, "Stick", 1, { customDisplayName: "Frosty Push", customDescription: "Push other players without dealing damage." });
    if (added === 1) p.stickGiven = true;
    else report("stick", "Could not give the stick; retrying");
  } catch (error) { report("stick", error); }
}
function removeStick(id, p) {
  if (!p.stickGiven) return;
  try { api.removeItemName(id, "Stick", 1); p.stickGiven = false; }
  catch (error) { report("remove stick", error); }
}
function setNoNativeKnockback(id, p) {
  p.knockback = {};
  for (const option of ["horizontalKnockbackMultiplier", "verticalKnockbackMultiplier"]) {
    p.knockback[option] = attempt("read " + option, () => api.getClientOption(id, option));
    attempt("disable " + option, () => api.setClientOption(id, option, 0));
  }
}
function restoreKnockback(id, p) {
  for (const option of ["horizontalKnockbackMultiplier", "verticalKnockbackMultiplier"]) {
    const previous = p.knockback?.[option];
    if (previous === null || previous === undefined) attempt("restore " + option, () => api.setClientOptionToDefault(id, option));
    else attempt("restore " + option, () => api.setClientOption(id, option, previous));
  }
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
function finish(now, canceled = false, ranked = false) {
  const survivors = alive();
  if (!canceled && survivors.length === 1) {
    const name = attempt("winner name", () => api.getEntityName(survivors[0])) || "Player";
    for (const id of players.keys()) announce(id, notice("fa-solid fa-trophy", "WINNER", name + " wins!", C.gold));
  } else if (!canceled) for (const id of players.keys()) announce(id, notice("Frozen", "ROUND OVER", ranked ? "Rankings are based on height." : "No winner this round.", C.ice));
  round?.finish(players.keys());
  round = null;
  phase = "waiting";
  roundStartedAt = 0;
  for (const [id, p] of players) {
    removeStick(id, p);
    p.modeReady = spectators.leave(id) && ensurePlayerMode(id, p, now);
    p.role = "waiting"; spectatorPosition(id);
  }
  resetBuild();
  countdown = players.size >= 2 ? now + WAIT : null;
  sidebar();
}
function start() {
  if (players.size < 2 || !ready) return;
  if (!loaded()) { resetBuild(); return; }
  for (const id of players.keys()) if (!attempt("alive check", () => api.isAlive(id))) return;
  for (const [id, p] of players) {
    if (!spectators.leave(id)) { p.modeReady = false; return; }
    p.modeReady = ensurePlayerMode(id, p, Date.now());
    if (!p.modeReady) return;
  }
  const positions = startingPositions(players.size);
  if (positions.length < players.size) return;
  round = createRound([...players.keys()]);
  phase = "playing";
  roundStartedAt = Date.now();
  countdown = null;
  let i = 0;
  for (const [id, p] of players) {
    p.role = "active";
    p.nextPush = 0;
    p.nextKitRetry = 0;
    giveStick(id, p, roundStartedAt);
    const pos = positions[i++];
    attempt("starting teleport", () => api.setPosition(id, ...pos));
    attempt("starting stop fall", () => api.setVelocity(id, 0, 0, 0));
    announce(id, notice("Frozen", "GO", "Keep moving — the ice will break!", C.ice));
  }
  sidebar();
}
export function join(id) {
  if (!inGame()) return;
  const p = { role: phase === "playing" ? "spectator" : "waiting", stickGiven: false, nextKitRetry: 0, nextPush: 0, modeReady: false, nextModeRetry: 0 };
  players.set(id, p);
  setNoNativeKnockback(id, p);
  spectatorPosition(id);
  if (phase === "playing") round?.attach(id);
  if (phase === "playing") spectators.enter(id, GAME.spawn, PLAYER_MODE);
  else p.modeReady = ensurePlayerMode(id, p, Date.now());
  if (phase === "waiting" && players.size >= 2 && countdown === null) countdown = Date.now() + WAIT;
  sidebar();
}
export function leave(id) {
  if (!inGame() || !players.has(id)) return;
  if (phase === "playing") {
    if (players.get(id).role === "active") round?.eliminate([id]);
    round?.detach(id);
  }
  const p = players.get(id);
  removeStick(id, p);
  restoreKnockback(id, p);
  spectators.leave(id);
  spectators.forget(id);
  players.delete(id);
  attempt("clear sidebar", () => api.setClientOptionToDefault(id, "RightInfoText"));
  if (phase === "playing" && alive().length <= 1) finish(Date.now());
  if (phase === "waiting" && players.size < 2) countdown = null;
  if (players.size === 0) resetBuild();
  sidebar();
}
// Returning zero applies to all PvP in this variation, including spectators.
export function damage() { if (inGame()) return 0; }
export function drop(id, item) {
  if (inGame() && item === "Stick" && players.get(id)?.stickGiven) return "preventDrop";
}
export function click(id, target) {
  if (!inGame() || phase !== "playing" || id === target) return;
  const attacker = players.get(id), victim = players.get(target);
  if (attacker?.role !== "active" || victim?.role !== "active" || !attacker.stickGiven) return;
  const now = Date.now();
  if (now < attacker.nextPush) return;
  try {
    if (api.getHeldItem(id)?.name !== "Stick") return;
    const a = api.getPosition(id), b = api.getPosition(target);
    if (!Array.isArray(a) || !Array.isArray(b) || a.length < 3 || b.length < 3 || !a.slice(0, 3).every(Number.isFinite) || !b.slice(0, 3).every(Number.isFinite)) return;
    let dx = b[0] - a[0], dz = b[2] - a[2];
    const dy = b[1] - a[1];
    if (dx * dx + dy * dy + dz * dz > PUSH_RANGE * PUSH_RANGE) return;
    let length = Math.hypot(dx, dz);
    if (length < 0.001) {
      const dir = api.getPlayerFacingInfo(id)?.dir;
      if (!Array.isArray(dir) || !Number.isFinite(dir[0]) || !Number.isFinite(dir[2])) return;
      dx = dir[0]; dz = dir[2]; length = Math.hypot(dx, dz);
      if (length < 0.001) return;
    }
    api.applyImpulse(target, dx / length * PUSH_HORIZONTAL, PUSH_VERTICAL, dz / length * PUSH_HORIZONTAL);
    attacker.nextPush = now + PUSH_COOLDOWN_MS;
  } catch (error) { report("stick push", error); }
}
function stepDuration(now) {
  const fraction = Math.min(1, Math.max(0, (now - roundStartedAt) / ACCELERATION_MS));
  return Math.max(MIN_STEP_MS, Math.ceil(STEP_MS - (STEP_MS - MIN_STEP_MS) * fraction));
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
    const now = Date.now();
    cracked.set(key, { x, y, z, at: now, duration: stepDuration(now), stage: 0 });
  } catch (error) { report("crack ice", error); }
}
function advanceCracks(now) {
  for (const [key, tile] of cracked) {
    if (now < tile.at + tile.duration) continue;
    try {
      const current = api.getBlock(tile.x, tile.y, tile.z);
      if (current === "Unloaded") continue;
      const expected = tile.stage === 0 ? "Ice Bricks" : "Ice Bricks Slab";
      if (current !== expected) { cracked.delete(key); continue; }
      if (tile.stage === 0) {
        api.setBlock(tile.x, tile.y, tile.z, "Ice Bricks Slab");
        tile.stage = 1;
        tile.at = now;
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
    for (const [id, p] of players) {
      removeStick(id, p); // Retry cleanup before the next round.
      if (spectators.leave(id) && !p.modeReady) p.modeReady = ensurePlayerMode(id, p, now);
      const pos = attempt("player position", () => api.getPosition(id));
      if (Array.isArray(pos) && Number.isFinite(pos[1]) && pos[1] < WAITING_MIN_Y) rescueWaiting(id);
    }
    if (countdown !== null && now >= countdown && ready) start();
  } else {
    advanceCracks(now);
    // Evaluate all falls before declaring a winner, so simultaneous falls tie.
    const fallen = [], fallHeights = new Map();
    for (const [id, p] of players) {
      if (p.role === "active") giveStick(id, p, now);
      else removeStick(id, p);
      const pos = attempt("player position", () => api.getPosition(id));
      if (!Array.isArray(pos) || !Number.isFinite(pos[1])) continue;
      if (p.role === "active" && pos[1] < FALL_Y) {
        fallen.push(id); fallHeights.set(id, [pos[1]]);
        p.role = "spectator";
        removeStick(id, p);
        spectatorPosition(id);
        spectators.enter(id, GAME.spawn, PLAYER_MODE);
        announce(id, notice("Frozen", "ELIMINATED", "You are now spectating.", C.coral));
      }
      if (p.role === "spectator") {
        spectators.enter(id, GAME.spawn, PLAYER_MODE);
        spectators.confine(id);
      }
    }
    const left = alive().length;
    if (fallen.length && left === 0) round?.rankByMetrics(fallen, fallHeights);
    else round?.eliminate(fallen);
    if (left <= 1) finish(now, false, fallen.length > 0 && left === 0);
  }
  if (now >= nextSidebar) sidebar();
}

export function forfeitAfk(id) { round?.forfeit(id); }
export function afkParticipant(id) { return inGame() && phase === "playing" && players.get(id)?.role === "active"; }
export function finishTimed() {
  if (!inGame() || phase !== "playing") return;
  const ids = alive(), metrics = new Map();
  for (const id of ids) {
    const pos = attempt("ranking position", () => api.getPosition(id));
    if (Array.isArray(pos) && Number.isFinite(pos[1])) metrics.set(id, [pos[1]]);
  }
  round?.rankByMetrics(ids, metrics);
  finish(Date.now(), false, metrics.size === ids.length);
}
export function afkEligible(id) { const p = players.get(id); return inGame() && phase === "playing" && p?.role === "active"; }
export function cancelAfk() { if (!inGame() || phase !== "playing") return false; round?.cancel(players.keys()); finish(Date.now(), true); return true; }
