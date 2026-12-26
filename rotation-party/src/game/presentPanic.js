import { currentVariation } from "./portals.js";
/* Present Panic: one ticking gift, passed by melee; no terrain or timer APIs. */
import { minigameById } from "../core/portals.js";
import { createRound } from "./roundResults.js";
import * as spectators from "./spectator.js";
import { C, notice, text, title } from "./ui.js";

const GAME = minigameById("present_panic");
const WAIT = 0, MOVE_TIME = 10_000, FUSE = 20_000, PASS_COOLDOWN = 750, PARTICLE_INTERVAL = 400, MARKER_INTERVAL = 250, SPEED_INTERVAL = 1000;
// Native gift model used elsewhere in the project; availability as a held
// inventory item needs verification in Bloxd.
const GIFT = "Red Present", SLOT = 0, MARKER = "present-panic-target";
const FALL_Y = GAME.spawn[1] - 5;
const players = new Map(), reported = new Set(), markerViewers = new Set(), speedOwned = new Set();
const customParticleRetryAt = { sparks: 0, explosion: 0 };
let phase = "waiting", countdown = null, round = null, holder = null, releaseAt = 0, deadline = 0, passAt = 0, nextParticle = 0, nextHud = 0, nextMarkers = 0, nextSpeed = 0;
export function quickPlayState() { return { playing: phase === "playing", count: players.size }; }
function inGame() { return currentVariation() === GAME.variation; }
function log(label, error) { if (reported.has(label)) return; reported.add(label); try { api.log("[Present Panic] " + label + ": " + (error?.message || String(error))); } catch (_) {} }
function safe(label, fn) { try { return fn(); } catch (error) { log(label, error); return null; } }
function active() { return [...players].filter(([, p]) => p.role === "active").map(([id]) => id); }
function say(id, heading, message, color = C.gold) { safe("message", () => api.sendMessage(id, notice("fa-solid fa-gift", heading, message, color))); }
function all(heading, message, color) { for (const id of players.keys()) say(id, heading, message, color); }
function setGift(id, present) {
  api.setItemSlot(id, SLOT, present ? GIFT : "Air", present ? 1 : null, present ? { customDisplayName: "Explosive Present" } : undefined, true);
  if (present) api.setSelectedInventorySlotI(id, SLOT);
}
function particlePosition(id) {
  const pos = safe("position", () => api.getPosition(id));
  return Array.isArray(pos) && pos.length >= 3 && pos.slice(0, 3).every(Number.isFinite) ? pos : null;
}
// Each player sees one private marker. Failed removals remain tracked for
// retry, and the same ID can be updated in place when the gift changes hands.
function clearMarker(id) {
  if (!markerViewers.has(id)) return;
  try { api.clearDirectionArrow(id, MARKER); markerViewers.delete(id); }
  catch (error) { log("clear marker", error); }
}
function refreshMarkers(now) {
  const eligible = new Map();
  if (phase === "playing" && holder) for (const [id, p] of players) {
    if (p.role !== "active" || safe("marker gamemode", () => api.getPlayerGamemode(id)) !== "survivaladventure" || !safe("marker alive", () => api.isAlive(id))) continue;
    eligible.set(id, particlePosition(id));
  }
  const bombPos = eligible.get(holder);
  let nearest = null, best = Infinity;
  if (bombPos) for (const [id, pos] of eligible) {
    if (id === holder || !pos) continue;
    const dist = (pos[0] - bombPos[0]) ** 2 + (pos[1] - bombPos[1]) ** 2 + (pos[2] - bombPos[2]) ** 2;
    if (dist < best) { nearest = pos; best = dist; }
  }
  const wanted = new Map();
  if (bombPos) for (const [id] of eligible) {
    const pos = id === holder ? nearest : bombPos;
    if (pos) wanted.set(id, { pos, label: id === holder ? "Nearest player" : "Explosive present", color: id === holder ? C.ice : C.coral });
  }
  for (const id of markerViewers) if (!wanted.has(id)) clearMarker(id);
  for (const [id, target] of wanted) {
    markerViewers.add(id);
    try { api.setDirectionArrow(id, MARKER, target.pos, target.label, false, { color: target.color }); }
    catch (error) { log("set marker", error); clearMarker(id); }
  }
  nextMarkers = now + MARKER_INTERVAL;
}
// Only remove Speed that this game applied; pre-existing Speed is left alone.
// The finite duration is bounded by the fuse in case a player disconnects.
function clearSpeed(id) {
  if (!speedOwned.has(id)) return;
  try { api.removeEffect(id, "Speed"); speedOwned.delete(id); }
  catch (error) { log("remove Speed", error); }
}
function refreshSpeed(now) {
  const wanted = phase === "playing" && holder && players.get(holder)?.role === "active" ? holder : null;
  for (const id of speedOwned) if (id !== wanted) clearSpeed(id);
  if (wanted && deadline > now) {
    const level = safe("read Speed", () => api.getEffectLevel(wanted, "Speed"));
    if (typeof level === "number" && Number.isFinite(level) && level <= 0) {
      try {
        speedOwned.add(wanted);
        api.applyEffect(wanted, "Speed", deadline - now, { inbuiltLevel: 1 });
      } catch (error) { log("apply Speed", error); }
    }
  }
  nextSpeed = now + SPEED_INTERVAL;
}
// If a custom system is rejected by a runtime, use documented native
// firecracker presets instead; record the original error once for diagnosis.
function emitParticles(kind, opts, preset) {
  if (Date.now() >= customParticleRetryAt[kind]) {
    try { api.playParticleEffect(opts, null); customParticleRetryAt[kind] = 0; return; }
    catch (error) { customParticleRetryAt[kind] = Date.now() + 30_000; log("particles " + kind + " custom", error); }
  }
  safe("particles " + kind + " fallback", () => api.playParticleEffect({ presetId: preset, pos1: opts.pos1, pos2: opts.pos2 }, null));
}
// Custom systems allow explicit particle sizes; firecracker presets do not.
function sparks(id) {
  const p = particlePosition(id); if (!p) return;
  emitParticles("sparks", {
    texture: "glint", pos1: [p[0] - 0.25, p[1] + 0.5, p[2] - 0.25], pos2: [p[0] + 0.25, p[1] + 1.5, p[2] + 0.25],
    dir1: [-0.4, 0.2, -0.4], dir2: [0.4, 1, 0.4], minLifeTime: 0.25, maxLifeTime: 0.5,
    minEmitPower: 0.4, maxEmitPower: 1, minSize: 0.07, maxSize: 0.14, manualEmitCount: 5,
    gravity: [0, -1, 0], velocityGradients: [{ timeFraction: 0, factor: 1, factor2: 1 }],
    colorGradients: [{ timeFraction: 0, minColor: [255, 60, 20, 1], maxColor: [255, 190, 45, 1] }, { timeFraction: 1, minColor: [255, 60, 20, 0], maxColor: [255, 190, 45, 0] }],
    blendMode: 1, hideDist: 100,
  }, "redFirecrackerSmall");
}
function explosion(id) {
  const p = particlePosition(id); if (!p) return;
  // Separate bursts ensure all four colours are present at once. Standard
  // alpha blending keeps the black smoke visible rather than additive black.
  for (const [rgb, preset] of [
    [[255, 225, 20], "yellowFirecrackerLarge"], [[255, 100, 0], "orangeFirecrackerLarge"],
    [[230, 25, 10], "redFirecrackerLarge"], [[0, 0, 0], "blackFirecrackerLarge"],
  ]) {
    emitParticles("explosion", {
      texture: "square_particle", pos1: [p[0] - 0.25, p[1] + 0.7, p[2] - 0.25], pos2: [p[0] + 0.25, p[1] + 1.2, p[2] + 0.25],
      dir1: [-1, -0.4, -1], dir2: [1, 1, 1], minLifeTime: 0.6, maxLifeTime: 1.2,
      minEmitPower: 2.5, maxEmitPower: 6, minSize: 0.65, maxSize: 1.3, manualEmitCount: 20,
      gravity: [0, -2, 0], velocityGradients: [{ timeFraction: 0, factor: 1, factor2: 1 }],
      colorGradients: [{ timeFraction: 0, minColor: [...rgb, 1], maxColor: [...rgb, 1] }, { timeFraction: 1, minColor: [...rgb, 0], maxColor: [...rgb, 0] }],
      blendMode: 1, hideDist: 100,
    }, preset);
  }
}
function sidebar(now) {
  for (const [id, p] of players) {
    const panel = title("PRESENT PANIC", "fa-solid fa-gift");
    if (phase === "waiting") panel.push(text(countdown === null ? "Waiting for 2 players" : "Starts in: " + Math.max(0, Math.ceil((countdown - now) / 1000)) + "s", C.gold, true));
    else if (p.role !== "active") panel.push(text("Spectator", C.ice, true));
    else if (!holder) {
      panel.push(text(now < releaseAt ? "Move! Gift in: " + Math.ceil((releaseAt - now) / 1000) + "s" : "Preparing gift...", C.gold, true));
    } else {
      const name = safe("name", () => api.getEntityName(holder)) || "Player";
      panel.push(text(holder === id ? "YOU HAVE THE GIFT!" : "Gift: " + name, C.coral, true), text("\nExplosion in: " + Math.max(0, Math.ceil((deadline - now) / 1000)) + "s", C.gold, true));
    }
    safe("sidebar", () => api.setClientOption(id, "RightInfoText", panel));
  }
  nextHud = now + 1000;
}
function schedule(now) { countdown = players.size >= 2 ? now + WAIT : null; }
function anchor(id) { const pos = safe("position", () => api.getPosition(id)); return Array.isArray(pos) && pos.length >= 3 && pos.slice(0, 3).every(Number.isFinite) ? pos.slice(0, 3) : null; }
function spectate(id) { const p = players.get(id); if (!p) return; if (!p.anchor) p.anchor = anchor(id); if (p.anchor) spectators.enter(id, p.anchor, "survivaladventure"); }
function finish(now, canceled = false) {
  const left = active();
  if (!canceled && left.length === 1) all("WINNER", (safe("name", () => api.getEntityName(left[0])) || "Player") + " wins!", C.mint);
  round?.finish(players.keys()); round = null; phase = "waiting"; holder = null; releaseAt = 0; deadline = 0;
  refreshMarkers(now); refreshSpeed(now);
  for (const [id, p] of players) {
    safe("clear inventory", () => api.clearInventory(id)); spectators.leave(id); p.role = "waiting"; p.anchor = null;
  }
  schedule(now); sidebar(now);
}
function assign(now) {
  if (now < releaseAt) return;
  const choices = active(); if (choices.length <= 1) { finish(now); return; }
  const id = choices[Math.floor(Math.random() * choices.length)];
  try { setGift(id, true); }
  catch (error) { log("give gift", error); safe("rollback gift", () => setGift(id, false)); return; }
  holder = id; releaseAt = 0; deadline = now + FUSE; passAt = now; nextParticle = 0;
  all("TICK TOCK", (safe("name", () => api.getEntityName(id)) || "Player") + " has the explosive present!");
  refreshMarkers(now); refreshSpeed(now); sidebar(now);
}
function begin(now) {
  if (players.size < 2) { countdown = null; return; }
  for (const [id, p] of players) if (p.fallRescue || !safe("alive", () => api.isAlive(id)) || !spectators.leave(id)) return;
  try { for (const id of players.keys()) {
    api.setPlayerGamemode(id, "survivaladventure"); api.clearInventory(id);
    api.setPosition(id, ...GAME.spawn); api.setVelocity(id, 0, 0, 0);
  } }
  catch (error) { log("prepare", error); return; }
  round = createRound([...players.keys()]); phase = "playing"; countdown = null;
  for (const p of players.values()) p.role = "active";
  releaseAt = now + MOVE_TIME;
  all("GET READY", "Move around! The explosive present arrives in 10 seconds.");
  sidebar(now);
}
function explode(now) {
  if (!holder) return;
  const id = holder, p = players.get(id); holder = null;
  refreshMarkers(now); refreshSpeed(now); // Clear old targets and Speed even if reassignment fails.
  explosion(id);
  safe("remove gift", () => setGift(id, false));
  if (p && p.role === "active") {
    p.role = "spectator"; p.anchor = anchor(id); round?.eliminate([id]);
    say(id, "BOOM!", "The present exploded. You are eliminated!", C.coral); spectate(id);
    all("BOOM!", (safe("name", () => api.getEntityName(id)) || "Player") + " was eliminated!", C.coral);
  }
  if (active().length <= 1) finish(now); else assign(now);
}
// Rescue waiting or eliminated players from the void without changing the map.
// Retry a failed teleport on later ticks, including after a round ends.
function rescueFall(id, p) {
  if (!p.fallRescue) return;
  try {
    api.setPosition(id, ...GAME.spawn); api.setVelocity(id, 0, 0, 0);
    p.fallRescue = false;
  } catch (error) { log("fall rescue", error); }
}
function checkFalls(now) {
  if (phase !== "playing") return;
  const fallen = [];
  for (const [id, p] of players) {
    if (p.role !== "active") continue;
    const pos = safe("fall position", () => api.getPosition(id));
    if (Array.isArray(pos) && Number.isFinite(pos[1]) && pos[1] <= FALL_Y) fallen.push(id);
  }
  if (!fallen.length) return;
  const lostGift = fallen.includes(holder);
  if (lostGift) {
    safe("remove fallen gift", () => setGift(holder, false));
    holder = null; refreshSpeed(now);
  }
  for (const id of fallen) {
    const p = players.get(id); p.role = "spectator"; p.anchor = GAME.spawn.slice(); p.fallRescue = true;
    spectate(id); rescueFall(id, p);
  }
  // Resolve falls from the same tick together so simultaneous falls tie.
  round?.eliminate(fallen);
  for (const id of fallen) {
    say(id, "ELIMINATED", "You fell off the map!", C.coral);
    all("FALL", (safe("name", () => api.getEntityName(id)) || "Player") + " fell off the map!", C.coral);
  }
  if (active().length <= 1) finish(now);
  else if (lostGift) { refreshMarkers(now); assign(now); }
  else { refreshMarkers(now); sidebar(now); }
}
export function join(id) {
  if (!inGame() || players.has(id)) return;
  const p = { role: phase === "playing" ? "spectator" : "waiting", anchor: null, canPickUpItems: safe("pickup option", () => api.getClientOption(id, "canPickUpItems")) };
  players.set(id, p); safe("gamemode", () => api.setPlayerGamemode(id, "survivaladventure"));
  safe("pickup option", () => api.setClientOption(id, "canPickUpItems", false));
  if (p.role === "spectator") spectate(id);
  if (phase === "waiting" && players.size >= 2 && countdown === null) schedule(Date.now());
  say(id, "HOW TO PLAY", "Pass the explosive present by hitting another player. The fuse lasts 20 seconds!"); sidebar(Date.now());
}
export function leave(id) {
  if (!inGame()) return;
  const p = players.get(id); if (!p) return;
  if (phase === "playing") { if (p.role === "active") round?.eliminate([id]); round?.detach(id); }
  if (holder === id) holder = null;
  refreshSpeed(Date.now());
  safe("clear inventory", () => api.clearInventory(id)); spectators.leave(id); spectators.forget(id);
  safe("pickup restore", () => p.canPickUpItems == null ? api.setClientOptionToDefault(id, "canPickUpItems") : api.setClientOption(id, "canPickUpItems", p.canPickUpItems));
  clearMarker(id);
  safe("sidebar restore", () => api.setClientOptionToDefault(id, "RightInfoText")); players.delete(id);
  if (phase === "playing") { if (active().length <= 1) finish(Date.now()); else if (!holder) assign(Date.now()); }
  else if (players.size < 2) countdown = null;
  refreshMarkers(Date.now()); sidebar(Date.now());
}
export function damage(attacker, victim, info) {
  if (!inGame()) return;
  const now = Date.now();
  checkFalls(now);
  if (phase === "playing" && holder && now >= deadline) { explode(now); return 0; }
  if (phase !== "playing" || holder !== attacker || attacker === victim || players.get(victim)?.role !== "active" || players.get(attacker)?.role !== "active" || now < passAt + PASS_COOLDOWN || (info?.cause && info.cause !== "Melee")) return 0;
  const a = safe("attacker mode", () => api.getPlayerGamemode(attacker)), v = safe("victim mode", () => api.getPlayerGamemode(victim));
  if (a !== "survivaladventure" || v !== "survivaladventure") return 0;
  try {
    // Install the new item first; on a failed removal, undo the new copy and
    // keep the original owner/fuse. Reconciliation handles a failed rollback.
    try { setGift(victim, true); } catch (error) { safe("rollback gift", () => setGift(victim, false)); throw error; }
    try { setGift(attacker, false); } catch (error) { safe("rollback gift", () => setGift(victim, false)); throw error; }
    holder = victim; passAt = now; nextParticle = 0;
    say(victim, "TICK TOCK", "Pass the present before it explodes!", C.coral); refreshMarkers(now); refreshSpeed(now); sidebar(now);
  } catch (error) { log("pass gift", error); }
  return 0;
}
export function drop(id) { if (inGame() && players.has(id)) return "preventDrop"; }
export function move(id) { if (inGame() && players.has(id)) return "preventChange"; }
export function close() {
  for (const id of speedOwned) clearSpeed(id);
  for (const id of markerViewers) clearMarker(id);
  for (const [id, p] of players) {
    safe("clear inventory", () => api.clearInventory(id)); spectators.leave(id); spectators.forget(id);
    safe("pickup restore", () => p.canPickUpItems == null ? api.setClientOptionToDefault(id, "canPickUpItems") : api.setClientOption(id, "canPickUpItems", p.canPickUpItems));
    safe("sidebar restore", () => api.setClientOptionToDefault(id, "RightInfoText"));
  }
  players.clear(); phase = "waiting"; holder = null; releaseAt = 0; round = null; countdown = null;
}
export function tick() {
  if (!inGame()) return;
  const now = Date.now();
  for (const [id, p] of players) rescueFall(id, p);
  if (phase === "waiting") {
    for (const [id, p] of players) {
      spectators.leave(id);
      // Falling before the round starts is only a reset, not elimination.
      // A pending rescue is retried above and blocks round start on failure.
      if (p.fallRescue) continue;
      const pos = safe("fall position", () => api.getPosition(id));
      if (Array.isArray(pos) && Number.isFinite(pos[1]) && pos[1] <= FALL_Y) {
        p.fallRescue = true; rescueFall(id, p);
      }
    }
    if (countdown !== null && now >= countdown) begin(now);
  }
  if (phase === "playing") {
    checkFalls(now);
    if (phase === "playing" && holder && now >= deadline) explode(now);
    if (phase === "playing" && !holder) assign(now);
    if (phase === "playing") {
      for (const [id, p] of players) {
        if (p.role === "spectator") spectate(id);
        const item = safe("read item", () => api.getItemSlot(id, SLOT));
        if (id === holder) {
          if (item?.name !== GIFT) safe("restore gift", () => setGift(id, true));
          else if (safe("selected slot", () => api.getSelectedInventorySlotI(id)) !== SLOT) safe("select gift", () => api.setSelectedInventorySlotI(id, SLOT));
        } else if (item?.name === GIFT) safe("remove stray gift", () => setGift(id, false));
      }
      if (holder && now >= nextParticle) { sparks(holder); nextParticle = now + PARTICLE_INTERVAL; }
    }
  }
  if (now >= nextMarkers) refreshMarkers(now);
  if (now >= nextSpeed) refreshSpeed(now);
  if (now >= nextHud) sidebar(now);
}

export function forfeitAfk(id) { round?.forfeit(id); }
export function afkParticipant(id) { return inGame() && phase === "playing" && players.get(id)?.role === "active"; }
export function finishTimed() {
  if (!inGame() || phase !== "playing") return;
  const ids = active(), metrics = new Map(ids.map(id => [id, [holder && id === holder ? 0 : 1]]));
  round?.rankByMetrics(ids, metrics); finish(Date.now());
}
export function afkEligible(id) { const p = players.get(id); return inGame() && phase === "playing" && p?.role === "active"; }
export function cancelAfk() { if (!inGame() || phase !== "playing") return false; round?.cancel(players.keys()); finish(Date.now(), true); return true; }
