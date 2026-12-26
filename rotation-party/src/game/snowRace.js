import { ROTATION_ROUND_MS } from "../config.js";
/* Snow Race: kart race, generated loop, tick-based timing and fall recovery. */
import { minigameById } from "../core/portals.js";
import { currentVariation } from "./portals.js";
import { createRound } from "./roundResults.js";
import * as spectators from "./spectator.js";
import * as track from "./snowRaceTrack.js";
import { C, notice, text, title } from "./ui.js";

const GAME = minigameById("snow_race");
const START = [-787.5, 1059, -894.5];
const CAMERA = [0, -0.2, 1];
const WAIT = 0, FINISH_GRACE = 60_000, RETRY = 1000;
const MIN_TRAVEL = 200, MIN_DISTANCE = 100;
const FINISH_RADIUS = 5, FINISH_HEIGHT = 5, FALL = 13;
const SAFE_DELAY = 350, SAFE_SAMPLE = 150, RESCUE_COOLDOWN = 1000;
const players = new Map(), pendingVehicles = new Set(), reported = new Set();
let phase = "waiting", countdown = null, round = null, deadline = null;
let nextHud = 0, nextStartTry = 0, finishCount = 0, hardDeadline = 0;
export function quickPlayState() { return { playing: phase === "playing", count: players.size }; }
function inGame() { return currentVariation() === GAME.variation; }
function report(label, error) {
  if (reported.has(label)) return;
  reported.add(label);
  try { api.log("[Snow Race] " + label + ": " + (error?.message || String(error))); } catch (_) {}
}
function safe(label, fn) { try { return fn(); } catch (error) { report(label, error); return null; } }
function say(id, msg) { safe("message", () => api.sendMessage(id, msg)); }
function announce(msg) { for (const id of players.keys()) say(id, msg); }
function active() { return [...players].filter(([, p]) => p.role === "active").map(([id]) => id); }
function point(pos) { return Array.isArray(pos) && pos.length >= 3 && pos.slice(0, 3).every(Number.isFinite); }
function distance2(pos) { return (pos[0] - START[0]) ** 2 + (pos[2] - START[2]) ** 2; }
function teleport(id, pos) {
  safe("teleport", () => api.setPosition(id, ...pos));
  safe("stop", () => api.setVelocity(id, 0, 0, 0));
}
function schedule(now) { countdown = players.size >= 2 ? now + WAIT : null; }
function sidebar(now) {
  for (const [id, p] of players) {
    const panel = title("SNOW RACE", "Frozen");
    if (phase === "waiting") {
      if (countdown === null) panel.push(text("Waiting for 2 players", C.muted));
      else if (now >= countdown) panel.push(text(track.startReady() ? "Preparing karts..." : "Preparing circuit...", C.gold, true));
      else panel.push(text("Starts in: ", C.muted), text(Math.ceil((countdown - now) / 1000) + "s", C.gold, true));
    } else {
      panel.push(text(p.role === "active" ? "Race to the finish!" : p.role === "finished" ? "Finished!" : "Spectator", C.ice, true));
      if (p.role === "active") panel.push(text("\nTravel: ", C.muted), text(Math.min(MIN_TRAVEL, Math.floor(p.distance)) + " / " + MIN_TRAVEL, C.gold, true),
        text("\nOver 100 blocks away: ", C.muted), text(p.farAway ? "Done" : "Not yet", p.farAway ? C.mint : C.coral, true));
      panel.push(text("\nFinishers: ", C.muted), text(finishCount, C.gold, true));
      panel.push(text("\nTime left: ", C.muted), text(Math.max(0, Math.ceil(((deadline === null ? hardDeadline : deadline) - now) / 1000)) + "s", C.coral, true));
    }
    safe("sidebar", () => api.setClientOption(id, "RightInfoText", panel));
  }
  nextHud = now + 1000;
}
function flushVehicles() {
  for (const id of pendingVehicles) {
    try { api.despawnVehicle(id); pendingVehicles.delete(id); }
    catch (error) { report("despawn kart", error); }
  }
}
function removeKart(id, p) {
  const kart = p.kart;
  // Ignore synchronous exit/despawn callbacks while intentionally cleaning up.
  p.kart = null; p.mounted = false;
  if (kart === null) return;
  safe("exit kart", () => api.exitPlayerVehicle(id));
  pendingVehicles.add(kart);
  flushVehicles();
}
function mount(id, p) {
  try { api.setPlayerVehicle(id, p.kart); p.mounted = true; return true; }
  catch (error) { report("mount kart", error); return false; }
}
function makeKart(id, p, pos) {
  let kart = null;
  try {
    api.setCameraDirection(id, CAMERA);
    kart = api.attemptSpawnVehicle("White Kart", pos[0], pos[1], pos[2], { spawnerId: id });
    if (kart === null || kart === undefined) { report("spawn kart", "spawn refused; retrying"); return false; }
    p.kart = kart;
    if (!mount(id, p)) { removeKart(id, p); return false; }
    return true;
  } catch (error) {
    report("spawn kart", error);
    if (kart !== null && kart !== undefined) { p.kart = kart; removeKart(id, p); }
    return false;
  }
}
function start(now) {
  if (players.size < 2) { countdown = null; return; }
  if (now < nextStartTry || pendingVehicles.size || !track.startReady()) return;
  nextStartTry = now + RETRY;
  for (const [id] of players) if (!safe("alive", () => api.isAlive(id)) || !spectators.leave(id)) return;
  // All racers get karts or nobody starts. Failed partial setups are removed.
  for (const [id, p] of players) {
    teleport(id, START);
    if (!makeKart(id, p, START)) {
      for (const [other, state] of players) { removeKart(other, state); teleport(other, GAME.spawn); }
      return;
    }
  }
  round = createRound([...players.keys()]);
  phase = "playing"; countdown = null; deadline = null; hardDeadline = now + ROTATION_ROUND_MS; finishCount = 0;
  for (const [id, p] of players) {
    p.role = "active"; p.distance = 0; p.farAway = false; p.rebase = false; p.lastPos = START.slice();
    p.lastSafe = { pos: START.slice(), heading: null }; p.samples = [];
    p.nextSample = now; p.rescueUntil = 0; p.nextRetry = 0;
    say(id, notice("Frozen", "GO", "Complete one lap and return to the start!", C.ice));
  }
  sidebar(now);
}
function finish(now, canceled = false, afk = false) {
  if (phase !== "playing") return;
  if (canceled && !afk) announce(notice("Frozen", "RACE CANCELED", "No one completed the race.", C.coral));
  else if (!canceled) {
    if (finishCount === 0) announce(notice("Frozen", "TIME UP", "Unfinished racers tie; no race win without a completed lap.", C.ice));
    round?.finishRace(players.keys(), finishCount > 0);
  }
  round = null;
  track.end();
  phase = "waiting"; deadline = null;
  for (const [id, p] of players) {
    removeKart(id, p); spectators.leave(id);
    p.role = "waiting"; teleport(id, GAME.spawn);
  }
  schedule(now); sidebar(now);
}
export function join(id) {
  if (!inGame() || players.has(id)) return;
  const p = { role: phase === "playing" ? "spectator" : "waiting", kart: null, mounted: false };
  players.set(id, p);
  track.waiting();
  if (phase === "playing") {
    round?.attach(id);
    spectators.enter(id, GAME.spawn, "peacefuladventure");
  } else if (players.size >= 2 && countdown === null) schedule(Date.now());
  if (phase === "waiting" && countdown !== null) track.prepare();
  track.tick([GAME.spawn]);
  sidebar(Date.now());
}
export function leave(id) {
  if (!inGame()) return;
  const p = players.get(id);
  if (!p) return;
  if (phase === "playing") {
    // A race cannot have a winner when everyone leaves before finishing.
    if (p.role === "active" && (finishCount > 0 || active().length > 1)) round?.eliminate([id]);
    round?.detach(id);
  }
  removeKart(id, p); spectators.leave(id); spectators.forget(id);
  players.delete(id);
  safe("clear sidebar", () => api.setClientOptionToDefault(id, "RightInfoText"));
  if (phase === "playing" && active().length === 0) finish(Date.now(), finishCount === 0);
  if (phase === "waiting" && players.size < 2) { countdown = null; track.end(); }
  sidebar(Date.now());
}
export function close() {
  for (const [id, p] of players) removeKart(id, p);
  flushVehicles();
  if (inGame()) track.close();
}
export function damage() { if (inGame()) return 0; }
export function exited(id, kart) {
  if (!inGame()) return;
  const p = players.get(id);
  if (p && p.role === "active" && p.kart === kart) { p.mounted = false; p.rebase = true; p.nextRetry = 0; }
}
export function entered(id, kart) {
  if (!inGame()) return;
  const p = players.get(id);
  if (phase !== "playing") return;
  // Rotation keeps late spectators outside the race's players map.
  if (!p) {
    if ([...players.values()].some(racer => racer.kart === kart)) safe("exit wrong kart", () => api.exitPlayerVehicle(id));
    return;
  }
  if (p.role === "active" && p.kart === kart) { p.mounted = true; return; }
  if (p.role === "active") { p.mounted = false; p.rebase = true; p.nextRetry = 0; }
  // Do not let spectators or other racers take someone else's kart.
  safe("exit wrong kart", () => api.exitPlayerVehicle(id));
}
export function despawned(kart) {
  if (!inGame()) return;
  pendingVehicles.delete(kart);
  for (const p of players.values()) if (p.kart === kart) { p.kart = null; p.mounted = false; p.rebase = true; p.nextRetry = 0; }
}
// Require a loaded solid surface close beneath the kart. Contact is preferred;
// near-stationary proximity is a fallback if the engine omits vehicle contacts.
function grounded(id, p, pos) {
  const standing = safe("player contact", () => api.getBlockTypesPlayerStandingOn(id));
  const kartStanding = safe("kart contact", () => api.getBlockTypesPlayerStandingOn(p.kart));
  const contact = (Array.isArray(standing) && standing.length > 0) || (Array.isArray(kartStanding) && kartStanding.length > 0);
  const velocity = safe("kart velocity", () => api.getVelocity(p.kart));
  const x = Math.floor(pos[0]), z = Math.floor(pos[2]);
  for (let y = Math.floor(pos[1]); y >= Math.floor(pos[1]) - 3; y--) {
    const block = api.getBlock(x, y, z);
    if (block === "Unloaded") return false;
    if (block !== "Air" && api.getBlockSolidity(x, y, z)) {
      const gap = pos[1] - (y + 1);
      return contact || (gap >= -0.1 && gap <= 0.75 && point(velocity) && Math.abs(velocity[1]) <= 1.5);
    }
  }
  return false;
}
function sampleSafe(id, p, pos, now) {
  if (now < p.rescueUntil || now < p.nextSample || !grounded(id, p, pos)) return;
  p.nextSample = now + SAFE_SAMPLE;
  const heading = safe("kart heading", () => api.getEntityHeading(p.kart));
  p.samples.push({ at: now, pos: pos.slice(), heading: typeof heading === "number" && Number.isFinite(heading) ? heading : null });
  while (p.samples.length && p.samples[0].at <= now - SAFE_DELAY) p.lastSafe = p.samples.shift();
  if (p.samples.length > 20) p.samples.shift();
}
function rescue(id, p, now) {
  if (!p.lastSafe || p.kart === null || now < p.rescueUntil) return false;
  const saved = p.lastSafe;
  try {
    if (!api.isBlockInLoadedChunk(Math.floor(saved.pos[0]), Math.floor(saved.pos[1] - 1), Math.floor(saved.pos[2]))) {
      report("fall recovery", "last safe chunk is unloaded; waiting for it to load");
      return false;
    }
    // Ignore any movement caused by this recovery, even if a later API call fails.
    p.rebase = true;
    api.setPosition(p.kart, ...saved.pos);
    api.setVelocity(p.kart, 0, 0, 0);
    if (saved.heading !== null) api.setEntityRotation(p.kart, 0, saved.heading, 0);
    api.setPosition(id, ...saved.pos);
    api.setVelocity(id, 0, 0, 0);
    if (!mount(id, p)) return false;
    p.samples = []; p.lastPos = saved.pos.slice(); p.rescueUntil = now + RESCUE_COOLDOWN;
    return true;
  } catch (error) { report("fall recovery", error); return false; }
}
// Return the first entry fraction into the horizontal finish circle and the
// vertical height band. This keeps fast crossings accurate without awarding
// distance travelled only after passing the line.
function finishEntry(from, to) {
  if (!point(from) || !point(to)) return null;
  if (distance2(from) <= FINISH_RADIUS ** 2 && Math.abs(from[1] - START[1]) <= FINISH_HEIGHT) return null;
  const dx = to[0] - from[0], dz = to[2] - from[2], dy = to[1] - from[1];
  const ox = from[0] - START[0], oz = from[2] - START[2];
  const a = dx * dx + dz * dz, b = 2 * (ox * dx + oz * dz), c = ox * ox + oz * oz - FINISH_RADIUS ** 2;
  let low = 0, high = 1;
  if (a === 0) { if (c > 0) return null; }
  else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const root = Math.sqrt(disc);
    low = Math.max(low, (-b - root) / (2 * a));
    high = Math.min(high, (-b + root) / (2 * a));
  }
  if (dy === 0) { if (Math.abs(from[1] - START[1]) > FINISH_HEIGHT) return null; }
  else {
    const t1 = (START[1] - FINISH_HEIGHT - from[1]) / dy;
    const t2 = (START[1] + FINISH_HEIGHT - from[1]) / dy;
    low = Math.max(low, Math.min(t1, t2));
    high = Math.min(high, Math.max(t1, t2));
  }
  return low <= high && low >= 0 && low <= 1 ? low : null;
}
function racer(id, p, now) {
  if (p.kart === null) {
    if (now >= p.nextRetry && !pendingVehicles.size) {
      p.nextRetry = now + RETRY;
      teleport(id, p.lastSafe.pos);
      if (makeKart(id, p, p.lastSafe.pos)) { p.lastPos = p.lastSafe.pos.slice(); p.rebase = true; p.rescueUntil = now + RESCUE_COOLDOWN; }
    }
    return;
  }
  if (!p.mounted) {
    // The racer and kart can fall independently while a remount is failing.
    // Check both before retrying, so an unmounted player is not left in the void.
    const playerPos = safe("unmounted player position", () => api.getPosition(id));
    const kartPos = safe("unmounted kart position", () => api.getPosition(p.kart));
    if ((point(playerPos) && playerPos[1] < p.lastSafe.pos[1] - FALL) ||
        (point(kartPos) && kartPos[1] < p.lastSafe.pos[1] - FALL)) {
      rescue(id, p, now); return;
    }
    if (now >= p.nextRetry) { p.nextRetry = now + RETRY; mount(id, p); }
    return;
  }
  const pos = safe("kart position", () => api.getPosition(p.kart));
  if (!point(pos)) return;
  if (pos[1] < p.lastSafe.pos[1] - FALL) { rescue(id, p, now); return; }
  safe("safe surface", () => sampleSafe(id, p, pos, now));
  if (p.rebase) { p.lastPos = pos.slice(); p.rebase = false; return; }
  const from = p.lastPos;
  const step = Math.hypot(pos[0] - from[0], pos[1] - from[1], pos[2] - from[2]);
  const entry = finishEntry(from, pos);
  const qualified = entry !== null && p.farAway && p.distance + step * entry >= MIN_TRAVEL;
  p.distance += step;
  if ((pos[0] - START[0]) ** 2 + (pos[1] - START[1]) ** 2 + (pos[2] - START[2]) ** 2 > MIN_DISTANCE ** 2) p.farAway = true;
  if (qualified) {
    p.role = "finished"; finishCount++;
    round?.recordFinish(id, now);
    removeKart(id, p);
    spectators.enter(id, GAME.spawn, "peacefuladventure");
    if (deadline === null) {
      deadline = Math.min(now + FINISH_GRACE, hardDeadline);
      const name = safe("winner name", () => api.getEntityName(id)) || "Player";
      announce(notice("fa-solid fa-trophy", "FIRST FINISH", name + " finished! " + Math.max(0, Math.ceil((deadline - now) / 1000)) + " seconds left to race.", C.gold));
    }
    say(id, notice("Frozen", "FINISHED", "Great race!", C.mint));
  }
  p.lastPos = pos.slice();
}
export function tick() {
  if (!inGame()) return;
  const now = Date.now();
  flushVehicles();
  if (phase === "waiting" && countdown !== null) track.prepare();
  track.tick([...players.keys()].map(id => safe("track position", () => api.getPosition(id))));
  for (const [id, p] of players) {
    if (p.role === "spectator" || p.role === "finished") { spectators.enter(id, GAME.spawn, "peacefuladventure"); spectators.confine(id); }
    else if (phase === "waiting") {
      spectators.leave(id);
      const pos = safe("waiting position", () => api.getPosition(id));
      if (track.waitingReady() && point(pos) && pos[1] <= GAME.spawn[1] - 5) teleport(id, GAME.spawn);
    }
  }
  if (phase === "waiting") {
    if (countdown !== null && now >= countdown) start(now);
  } else {
    if (deadline !== null && now >= deadline) { finish(now); return; }
    for (const [id, p] of players) if (p.role === "active") safe("racer", () => racer(id, p, now));
    if (active().length === 0) finish(now);
  }
  if (now >= nextHud) sidebar(now);
}

export function maintenance() { if (!inGame()) { flushVehicles(); track.maintenance(); } }

export function forfeitAfk(id) { round?.forfeit(id); }
export function afkParticipant(id) { return inGame() && phase === "playing" && players.get(id)?.role === "active"; }
export function finishTimed() { if (inGame() && phase === "playing") finish(Date.now()); }
export function afkEligible(id) { const p = players.get(id); return inGame() && phase === "playing" && p?.role === "active"; }
export function afkPosition(id) { const p = players.get(id); return api.getPosition(p?.mounted && p.kart != null ? p.kart : id); }
export function cancelAfk() { if (!inGame() || phase !== "playing") return false; round?.cancel(players.keys()); finish(Date.now(), true, true); return true; }
