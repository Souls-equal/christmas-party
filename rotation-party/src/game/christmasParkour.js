/* Christmas Parkour: shared temporary platforms and last-survivor rounds. */
import { minigameById } from "../core/portals.js";
import { createRound } from "./roundResults.js";
import { currentVariation } from "./portals.js";
import * as spectators from "./spectator.js";
import { C, notice, text, title } from "./ui.js";

const GAME = minigameById("christmas_parkour");
const START = [-947, 1009, 1040];
const WAIT = 0, FIRST_COUNT = 4, FIRST_LIFETIME = 15_000, LIFETIME_STEP = 500, MIN_LIFETIME = 3500;
const MARKER = "christmas-parkour-last-platform";
const REAPPEAR_DELAY = 1000, SCAN_INTERVAL = 250, FALL_DISTANCE = 5;
// A repeating layout avoids an ever-rising floor, keeps consecutive height
// changes to at most one block and gives adjacent platforms overlapping Z.
const WIDTH = [2, 3, 1, 2, 3, 1], DEPTH = [2, 3, 2, 2, 3, 2];
const XOFF = [0, 4, 9, 12, 16, 21], YOFF = [0, 1, 0, -1, 0, 1], ZOFF = [0, 1, 0, -1, 0, 1];
const players = new Map(), platforms = new Map(), cooldowns = new Map(), reported = new Set();
const arrowViewers = new Set(), arrowTargets = new Map();
let phase = "waiting", countdown = null, round = null, nextScan = 0, nextHud = 0, nextPrepare = 0;
let firstDisappeared = false;
export function quickPlayState() { return { playing: phase === "playing", count: players.size }; }
function inGame() { return currentVariation() === GAME.variation; }
function report(label, error) {
  if (reported.has(label)) return;
  reported.add(label);
  try { api.log("[Christmas Parkour] " + label + ": " + (error?.message || String(error))); } catch (_) {}
}
function safe(label, fn) { try { return fn(); } catch (error) { report(label, error); return null; } }
function layout(index) {
  const i = index % 6;
  return { x: START[0] + Math.floor(index / 6) * 24 + XOFF[i], y: START[1] + YOFF[i], z: START[2] + ZOFF[i], width: WIDTH[i], depth: DEPTH[i] };
}
function indexAt(x) {
  if (x < START[0]) return 0;
  const cycle = Math.floor((x - START[0]) / 24), offset = x - START[0] - cycle * 24;
  let i = 0; while (i < 5 && offset >= XOFF[i + 1]) i++;
  return cycle * 6 + i;
}
function cells(index) {
  const { x, y, z, width, depth } = layout(index), positions = [];
  for (let dx = 0; dx < width; dx++) for (let dz = 0; dz < depth; dz++) positions.push([x + dx, y, z + dz]);
  return positions;
}
function build(index, now) {
  const positions = cells(index), block = index % 2 ? "Green Wool" : "Red Wool";
  try {
    if (!positions.every(pos => api.isBlockInLoadedChunk(...pos) && api.getBlock(...pos) === "Air")) return;
    const platform = { positions: [], block, expires: now, complete: false };
    platforms.set(index, platform);
    for (const pos of positions) { platform.positions.push(pos); api.setBlock(...pos, block); }
    platform.expires = now + Math.max(MIN_LIFETIME, FIRST_LIFETIME - index * LIFETIME_STEP);
    platform.complete = true;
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
      if (!all) {
        if (index === 0 && platform.complete) firstDisappeared = true;
        cooldowns.set(index, now + REAPPEAR_DELAY);
      }
    }
  }
  for (const [index, until] of cooldowns) if (now >= until) cooldowns.delete(index);
}
// Show the furthest still-intact generated platform to every player, including
// spectators. Keep failed clears for retry; never intentionally point at an
// expired, partially built, unloaded, or externally changed platform.
function clearArrow(id) {
  if (!arrowViewers.has(id)) return;
  try { api.clearDirectionArrow(id, MARKER); arrowViewers.delete(id); arrowTargets.delete(id); }
  catch (error) { report("clear arrow", error); }
}
function updateArrows(now) {
  let last = -1;
  if (phase === "playing") {
    const candidates = [...platforms].filter(([,p]) => p.complete && now < p.expires).sort((a,b) => b[0] - a[0]);
    for (const [index, platform] of candidates) {
      try {
        if (platform.positions.every(pos => api.isBlockInLoadedChunk(...pos) && api.getBlock(...pos) === platform.block)) { last = index; break; }
      } catch (error) { report("arrow platform", error); }
    }
  }
  for (const id of arrowViewers) if (last < 0 || !players.has(id)) clearArrow(id);
  if (last < 0) return;
  const { x, y, z, width, depth } = layout(last);
  for (const id of players.keys()) {
    if (arrowTargets.get(id) === last) continue;
    arrowViewers.add(id);
    try {
      api.setDirectionArrow(id, MARKER, [x + width / 2, y + 1, z + depth / 2], "Last platform", false, { color: C.gold });
      arrowTargets.set(id, last);
    } catch (error) {
      report("set arrow", error); arrowTargets.delete(id); clearArrow(id);
    }
  }
}
function active() { return [...players].filter(([,p]) => p.role === "active").map(([id]) => id); }
function schedule(now) { countdown = players.size >= 2 ? now + WAIT : null; }
function position(id) {
  const pos = safe("position", () => api.getPosition(id));
  return Array.isArray(pos) && pos.length >= 3 && pos.slice(0,3).every(Number.isFinite) ? pos : null;
}
function rescue(id, p) {
  if (!p.rescue) return;
  try { api.setPosition(id, ...GAME.spawn); api.setVelocity(id, 0, 0, 0); p.rescue = false; }
  catch (error) { report("rescue", error); }
}
function spectator(id) { spectators.enter(id, GAME.spawn, "peacefuladventure"); }
function sidebar(now) {
  for (const [id, p] of players) {
    const panel = title("CHRISTMAS PARKOUR", "fa-solid fa-gift");
    if (phase === "waiting") panel.push(text(countdown === null ? "Waiting for 2 players" : "Starts in: " + Math.max(0, Math.ceil((countdown-now)/1000)) + "s", C.gold, true));
    else if (p.role !== "active") panel.push(text("Spectator", C.ice, true));
    else panel.push(text("Players left: " + active().length, C.mint, true), text("\nPlatforms: " + p.visited.size, C.gold, true));
    safe("sidebar", () => api.setClientOption(id, "RightInfoText", panel));
  }
  nextHud = now + 1000;
}
function flushBonus(id, p) {
  if (!p.unpaid || !p.bonusRound) return;
  const result = p.bonusRound.bonus(id, p.unpaid);
  if (result !== "failed") { p.unpaid = 0; p.bonusRound = null; }
}
function begin(now) {
  if (players.size < 2) { countdown = null; return; }
  if (now < nextPrepare || platforms.size) return;
  nextPrepare = now + 1000;
  for (const [id, p] of players) if (p.rescue || p.unpaid || !safe("alive", () => api.isAlive(id)) || !spectators.leave(id)) return;
  try { for (const id of players.keys()) { api.clearInventory(id); api.setPosition(id, ...GAME.spawn); api.setVelocity(id, 0, 0, 0); } }
  catch (error) { report("prepare", error); return; }
  round = createRound([...players.keys()], "parkour bonus"); phase = "playing"; countdown = null; firstDisappeared = false;
  for (const p of players.values()) { p.role = "active"; p.visited = new Set(); p.floorY = START[1]; }
  for (const id of players.keys()) safe("message", () => api.sendMessage(id, notice("fa-solid fa-gift", "PARKOUR", "Reach new platforms for points. Last player standing wins!", C.mint)));
  sidebar(now);
}
function finish(now, canceled = false) {
  const left = active();
  if (!canceled && left.length === 1) for (const id of players.keys()) safe("winner", () => api.sendMessage(id, notice("fa-solid fa-trophy", "WINNER", (safe("name", () => api.getEntityName(left[0])) || "Player") + " wins!", C.gold)));
  for (const [id,p] of players) flushBonus(id,p);
  round?.finish(players.keys()); round = null; phase = "waiting";
  cleanup(now, true); cooldowns.clear(); updateArrows(now);
  for (const [id,p] of players) { spectators.leave(id); p.role = "waiting"; p.rescue = true; rescue(id,p); }
  schedule(now); sidebar(now);
}
export function join(id) {
  if (!inGame()) return;
  const existing = players.get(id);
  if (existing) {
    // The world join callback resets the gamemode even on a duplicate join.
    if (existing.role === "spectator") { spectators.forget(id); spectator(id); }
    arrowTargets.delete(id); updateArrows(Date.now());
    return;
  }
  const p = { role: phase === "playing" ? "spectator" : "waiting", visited: new Set(), floorY: START[1], rescue: false, unpaid: 0, bonusRound: null };
  players.set(id,p);
  if (p.role === "spectator") spectator(id);
  else if (players.size >= 2 && countdown === null) schedule(Date.now());
  updateArrows(Date.now()); sidebar(Date.now());
}
export function leave(id) {
  if (!inGame()) return;
  const p = players.get(id); if (!p) return;
  flushBonus(id,p);
  if (p.unpaid) report("progress credit", "Could not save progress before player left");
  if (phase === "playing") { if (p.role === "active") round?.eliminate([id]); round?.detach(id); }
  clearArrow(id); spectators.leave(id); spectators.forget(id);
  safe("sidebar restore", () => api.setClientOptionToDefault(id, "RightInfoText"));
  players.delete(id);
  if (phase === "playing" && active().length <= 1) finish(Date.now());
  else if (phase === "waiting" && players.size < 2) countdown = null;
  if (!players.size) { cleanup(Date.now(), true); cooldowns.clear(); }
}
export function stand(id,x,y,z) {
  const p = players.get(id);
  if (!inGame() || phase !== "playing" || !p || p.role !== "active") return;
  const index = indexAt(x), platform = platforms.get(index);
  if (!platform || !platform.complete || Date.now() >= platform.expires || !platform.positions.some(pos => pos[0] === x && pos[1] === y && pos[2] === z)) return;
  if (safe("stand block", () => api.getBlock(x,y,z)) !== platform.block) return;
  p.floorY = y;
  if (p.visited.has(index)) return;
  p.visited.add(index);
  // Retain failed bonus writes for retry; pending credits count as saved.
  p.unpaid++; p.bonusRound = round; flushBonus(id,p);
  sidebar(Date.now());
}
export function close() {
  if (inGame()) cleanup(Date.now(), true);
  for (const id of arrowViewers) clearArrow(id);
  for (const [id,p] of players) { flushBonus(id,p); spectators.leave(id); spectators.forget(id); safe("sidebar restore", () => api.setClientOptionToDefault(id, "RightInfoText")); }
  players.clear(); cooldowns.clear(); phase = "waiting"; round = null; countdown = null;
}
export function tick() {
  if (!inGame()) return;
  const now = Date.now(); cleanup(now, phase === "waiting");
  for (const [id,p] of players) { rescue(id,p); flushBonus(id,p); }
  if (phase === "waiting") {
    for (const [id,p] of players) {
      spectators.leave(id);
      const pos = position(id);
      if (pos && pos[1] <= GAME.spawn[1] - FALL_DISTANCE) { p.rescue = true; rescue(id,p); }
    }
    if (countdown !== null && now >= countdown) begin(now);
  } else {
    const fallen = [];
    for (const [id,p] of players) {
      if (p.role === "spectator") { spectator(id); spectators.confine(id); continue; }
      const pos = position(id);
      // Once the first complete platform has disappeared, the starting side
      // remains out of bounds even if the platform is regenerated later.
      const beforeFirst = pos && (GAME.spawn[0] < START[0] ? pos[0] < START[0] : pos[0] > START[0]);
      if (pos && (pos[1] <= p.floorY + 1 - FALL_DISTANCE || (firstDisappeared && beforeFirst))) fallen.push(id);
    }
    if (fallen.length) {
      round?.eliminate(fallen);
      for (const id of fallen) { const p = players.get(id); p.role = "spectator"; p.rescue = true; spectator(id); rescue(id,p); }
      if (active().length <= 1) finish(now);
    }
    if (phase === "playing" && now >= nextScan) {
      nextScan = now + SCAN_INTERVAL;
      const wanted = new Set();
      for (const id of active()) {
        const pos = position(id);
        if (!pos || pos[0] < START[0] - 13 || Math.abs(pos[2] - START[2]) > 12 || Math.abs(pos[1] - (START[1] + 1)) > 8) continue;
        const first = indexAt(pos[0]);
        // The first four give the group time to start. Thereafter only the
        // current and next platform appear, so they don't expire too early.
        if (first < FIRST_COUNT) for (let i = first; i < FIRST_COUNT; i++) wanted.add(i);
        wanted.add(first); wanted.add(first + 1);
      }
      for (const index of wanted) if (!platforms.has(index) && !cooldowns.has(index)) build(index, now);
    }
  }
  updateArrows(now);
  if (now >= nextHud) sidebar(now);
}

export function maintenance() { if (!inGame()) cleanup(Date.now(), true); }

export function forfeitAfk(id) { round?.forfeit(id); }
export function afkParticipant(id) { return inGame() && phase === "playing" && players.get(id)?.role === "active"; }
export function finishTimed() {
  if (!inGame() || phase !== "playing") return;
  const ids = active(), metrics = new Map();
  for (const id of ids) {
    const visited = players.get(id).visited;
    metrics.set(id, [visited.size ? Math.max(...visited) : -1, visited.size]);
  }
  round?.rankByMetrics(ids, metrics); finish(Date.now());
}
export function afkEligible(id) { const p = players.get(id); return inGame() && phase === "playing" && p?.role === "active"; }
export function cancelAfk() { if (!inGame() || phase !== "playing") return false; for (const p of players.values()) { p.unpaid = 0; p.bonusRound = null; } round?.cancel(players.keys()); finish(Date.now(), true); return true; }
