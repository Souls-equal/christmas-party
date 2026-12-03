/* Present Panic: one ticking gift, passed by melee; no terrain or timer APIs. */
import { minigameById } from "../core/portals.js";
import { createRound } from "./roundResults.js";
import * as spectators from "./spectator.js";
import { C, notice, text, title } from "./ui.js";

const GAME = minigameById("present_panic");
const WAIT = 30_000, MOVE_TIME = 10_000, FUSE = 20_000, PASS_COOLDOWN = 750, PARTICLE_INTERVAL = 400;
// Native gift model used elsewhere in the project; availability as a held
// inventory item needs verification in Bloxd.
const GIFT = "Red Present", SLOT = 0;
const players = new Map(), reported = new Set();
let phase = "waiting", countdown = null, round = null, holder = null, releaseAt = 0, deadline = 0, passAt = 0, nextParticle = 0, nextHud = 0;
function inGame() { try { return api.getVariation() === GAME.variation; } catch (_) { return false; } }
function log(label, error) { if (reported.has(label)) return; reported.add(label); try { api.log("[Present Panic] " + label + ": " + (error?.message || String(error))); } catch (_) {} }
function safe(label, fn) { try { return fn(); } catch (error) { log(label, error); return null; } }
function active() { return [...players].filter(([, p]) => p.role === "active").map(([id]) => id); }
function say(id, heading, message, color = C.gold) { safe("message", () => api.sendMessage(id, notice("fa-solid fa-gift", heading, message, color))); }
function all(heading, message, color) { for (const id of players.keys()) say(id, heading, message, color); }
function setGift(id, present) {
  api.setItemSlot(id, SLOT, present ? GIFT : "Air", present ? 1 : null, present ? { customDisplayName: "Explosive Present" } : undefined, true);
  if (present) api.setSelectedInventorySlotI(id, SLOT);
}
function particle(id, preset) {
  const pos = safe("position", () => api.getPosition(id));
  if (!Array.isArray(pos) || pos.length < 3 || !pos.slice(0, 3).every(Number.isFinite)) return;
  safe("particles", () => api.playParticleEffect({ presetId: preset, pos1: [pos[0] - 0.3, pos[1] + 0.5, pos[2] - 0.3], pos2: [pos[0] + 0.3, pos[1] + 1.5, pos[2] + 0.3] }));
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
function finish(now) {
  const left = active();
  if (left.length === 1) all("WINNER", (safe("name", () => api.getEntityName(left[0])) || "Player") + " wins!", C.mint);
  round?.finish(players.keys()); round = null; phase = "waiting"; holder = null; releaseAt = 0; deadline = 0;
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
  sidebar(now);
}
function begin(now) {
  if (players.size < 2) { countdown = null; return; }
  for (const [id] of players) if (!safe("alive", () => api.isAlive(id)) || !spectators.leave(id)) return;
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
  particle(id, "redFirecrackerLarge");
  safe("remove gift", () => setGift(id, false));
  if (p && p.role === "active") {
    p.role = "spectator"; p.anchor = anchor(id); round?.eliminate([id]);
    say(id, "BOOM!", "The present exploded. You are eliminated!", C.coral); spectate(id);
    all("BOOM!", (safe("name", () => api.getEntityName(id)) || "Player") + " was eliminated!", C.coral);
  }
  if (active().length <= 1) finish(now); else assign(now);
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
  safe("clear inventory", () => api.clearInventory(id)); spectators.leave(id); spectators.forget(id);
  safe("pickup restore", () => p.canPickUpItems == null ? api.setClientOptionToDefault(id, "canPickUpItems") : api.setClientOption(id, "canPickUpItems", p.canPickUpItems));
  safe("sidebar restore", () => api.setClientOptionToDefault(id, "RightInfoText")); players.delete(id);
  if (phase === "playing") { if (active().length <= 1) finish(Date.now()); else if (!holder) assign(Date.now()); }
  else if (players.size < 2) countdown = null;
  sidebar(Date.now());
}
export function damage(attacker, victim, info) {
  if (!inGame()) return;
  const now = Date.now();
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
    say(victim, "TICK TOCK", "Pass the present before it explodes!", C.coral); sidebar(now);
  } catch (error) { log("pass gift", error); }
  return 0;
}
export function drop(id) { if (inGame() && players.has(id)) return "preventDrop"; }
export function move(id) { if (inGame() && players.has(id)) return "preventChange"; }
export function close() {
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
  if (phase === "waiting") {
    for (const [id] of players) spectators.leave(id);
    if (countdown !== null && now >= countdown) begin(now);
  }
  if (phase === "playing") {
    if (holder && now >= deadline) explode(now);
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
      if (holder && now >= nextParticle) { particle(holder, "redFirecrackerSmall"); nextParticle = now + PARTICLE_INTERVAL; }
    }
  }
  if (now >= nextHud) sidebar(now);
}
