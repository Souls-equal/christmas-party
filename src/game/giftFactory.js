/* Gift Factory prototype. Block names and orders are provisional; no arena
 * coordinates or terrain edits are assumed. All timing is driven by tick. */
import { minigameById } from "../core/portals.js";
import { createRound } from "./roundResults.js";
import * as spectators from "./spectator.js";
import { C, notice, text, title } from "./ui.js";

const GAME = minigameById("gift_factory");
const CONFIG = {
  items: ["Dirt", "Stone", "Grass Block", "Block of Diamond", "Block of Gold"],
  bin: "Pine Trapdoor", deposit: "Red Concrete", machine: "Red Concrete Slab", submit: "Green Concrete Slab",
  giftItem: "Red Concrete", giftName: "Christmas Gift", carry: 3,
  orders: [
    { name: "Garden basics", items: { "Dirt": 3 } },
    { name: "Builder kit", items: { "Stone": 2, "Grass Block": 1 } },
    { name: "Shiny order", items: { "Block of Gold": 1, "Block of Diamond": 1 } },
    { name: "Mixed crate", items: { "Dirt": 1, "Stone": 1, "Block of Gold": 1 } },
  ],
};
const WAIT = 30_000, MACHINE = 3000, RETRY = 1000, GRACE = 60_000, DEBOUNCE = 300, ALT_GAP = 1500;
const EFFECT = "Factory Order";
const players = new Map(), reported = new Set();
let phase = "waiting", countdown = null, deadline = null, round = null, finishCount = 0, nextHud = 0, nextStart = 0, serial = 0;
function inGame() { try { return api.getVariation() === GAME.variation; } catch (_) { return false; } }
function log(key, error) {
  if (reported.has(key)) return;
  reported.add(key);
  try { api.log("[Gift Factory] " + key + ": " + (error?.message || String(error))); } catch (_) {}
}
function safe(key, fn) { try { return fn(); } catch (error) { log(key, error); return null; } }
function say(id, heading, message, color = C.ice) { safe("message", () => api.sendMessage(id, notice("fa-solid fa-gift", heading, message, color))); }
function sound(id, name, rate = 1) { safe("sound " + name, () => api.playSound(id, name, 0.7, rate, { playerIdOrPos: id })); }
function announce(heading, message, color = C.gold) { for (const id of players.keys()) say(id, heading, message, color); }
function active() { return [...players].filter(([, p]) => p.role === "active").map(([id]) => id); }
function reset(p) { p.box = {}; p.machine = null; p.gifts = new Map(); p.done = new Set(); p.points = 0; p.clicks = new Map(); p.altAt = null; }
function itemLabel(name) { return ({ "Block of Gold": "Gold Block", "Block of Diamond": "Diamond Block" })[name] || name; }
function contents(box) { return CONFIG.items.filter(name => box[name] > 0).map(name => itemLabel(name) + " x" + box[name]).join(", ") || "nothing"; }
function same(a, b) { return CONFIG.items.every(name => (a[name] || 0) === (b[name] || 0)); }
function orderFor(box, p) {
  let used = -1;
  for (let i = 0; i < CONFIG.orders.length; i++) if (same(box, CONFIG.orders[i].items)) {
    if (!p.done.has(i)) return i;
    if (used < 0) used = i;
  }
  return used;
}
function updateEffect(id, p) {
  const next = CONFIG.orders.findIndex((_, i) => !p.done.has(i));
  const value = p.role === "active" ? (next < 0 ? "All orders packed!" : "Order " + (next + 1) + ": " + contents(CONFIG.orders[next].items)) : "";
  if (p.effect === value) return;
  try {
    api.removeEffect(id, EFFECT);
    if (value) {
      const order = CONFIG.orders[next];
      const icon = order ? CONFIG.items.find(name => order.items[name]) : CONFIG.giftItem;
      api.applyEffect(id, EFFECT, null, { icon, displayName: value });
    }
    p.effect = value;
  } catch (error) { log("order effect", error); }
}
function sidebar(now) {
  for (const [id, p] of players) {
    const panel = title("GIFT FACTORY", "fa-solid fa-gift");
    if (phase === "waiting") panel.push(text(countdown === null ? "Waiting for 2 players" : "Starts in: " + Math.max(0, Math.ceil((countdown - now) / 1000)) + "s", C.gold, true));
    else if (p.role !== "active") panel.push(text(p.role === "finished" ? "Finished!" : "Spectator", C.mint, true));
    else {
      panel.push(text("Factory points: ", C.muted), text(p.points, C.gold, true), text(p.machine ? "  |  Packing..." : "", C.coral));
      for (let i = 0; i < CONFIG.orders.length; i++) panel.push(text("\n" + (i + 1) + ". " + contents(CONFIG.orders[i].items) + (p.done.has(i) ? " ✓" : ""), p.done.has(i) ? C.mint : C.snow));
      panel.push(text("\nBox: " + contents(p.box), C.ice));
    }
    if (phase === "playing" && deadline !== null) panel.push(text("\nTime left: " + Math.max(0, Math.ceil((deadline - now) / 1000)) + "s", C.coral, true));
    safe("sidebar", () => api.setClientOption(id, "RightInfoText", panel));
    updateEffect(id, p);
  }
  nextHud = now + 1000;
}
function anchor(id, p) {
  if (p.anchor) return p.anchor;
  const pos = safe("spectator position", () => api.getPosition(id));
  if (Array.isArray(pos) && pos.length >= 3 && pos.slice(0, 3).every(Number.isFinite)) p.anchor = pos.slice(0, 3);
  return p.anchor || null;
}
function spectate(id, p) {
  const pos = anchor(id, p);
  if (pos) { spectators.enter(id, pos, "peacefuladventure"); spectators.confine(id); }
}
function schedule(now) { countdown = players.size >= 2 ? now + WAIT : null; }
function start(now) {
  if (players.size < 2) { countdown = null; return; }
  if (now < nextStart) return;
  nextStart = now + RETRY;
  for (const [id] of players) if (!safe("alive", () => api.isAlive(id)) || !spectators.leave(id)) return;
  // Retry failed preparation instead of starting a round with stale inventory.
  try { for (const [id] of players) api.clearInventory(id); }
  catch (error) { log("prepare inventory", error); return; }
  round = createRound([...players.keys()]);
  phase = "playing"; countdown = null; deadline = null; finishCount = 0;
  for (const [id, p] of players) { reset(p); p.role = "active"; p.anchor = null; say(id, "GO", "Pack all four orders as fast as you can!", C.gold); }
  sidebar(now);
}
function finish(now, canceled = false) {
  if (phase !== "playing") return;
  if (canceled) announce("FACTORY CANCELED", "No one completed all orders.", C.coral);
  else round?.finishRace(players.keys());
  round = null; phase = "waiting"; deadline = null;
  for (const [id, p] of players) {
    safe("clear inventory", () => api.clearInventory(id));
    spectators.leave(id); reset(p); p.role = "waiting"; p.anchor = null;
  }
  schedule(now); sidebar(now);
}
export function join(id) {
  if (!inGame() || players.has(id)) return;
  const p = { role: phase === "playing" ? "spectator" : "waiting", anchor: null, effect: "" };
  reset(p); players.set(id, p);
  if (phase === "playing") { round?.attach(id); spectate(id, p); }
  else if (players.size >= 2 && countdown === null) schedule(Date.now());
  say(id, "HOW TO PLAY", "Click production blocks, deposit at Red Concrete, pack at the red slab, then submit at the green slab.", C.gold);
  sidebar(Date.now());
}
export function leave(id) {
  if (!inGame()) return;
  const p = players.get(id); if (!p) return;
  if (phase === "playing") {
    if (p.role === "active" && (finishCount > 0 || active().length > 1)) round?.eliminate([id]);
    round?.detach(id);
  }
  safe("remove effect", () => api.removeEffect(id, EFFECT));
  spectators.leave(id); spectators.forget(id); players.delete(id);
  safe("clear sidebar", () => api.setClientOptionToDefault(id, "RightInfoText"));
  if (phase === "playing" && active().length === 0) finish(Date.now(), finishCount === 0);
  if (phase === "waiting" && players.size < 2) countdown = null;
  sidebar(Date.now());
}
export function close() {
  for (const [id] of players) { safe("remove effect", () => api.removeEffect(id, EFFECT)); spectators.leave(id); }
}
export function damage() { if (inGame()) return 0; }
export function drop() { if (inGame()) return "preventDrop"; }
function held(id) {
  const slot = api.getSelectedInventorySlotI(id);
  const item = api.getItemSlot(id, slot);
  return item ? { slot, item } : null;
}
function removeHeld(id, h, count) {
  const amount = h.item.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < count) return false;
  api.setItemSlot(id, h.slot, amount === count ? "Air" : h.item.name, amount === count ? null : amount - count, amount === count ? undefined : h.item.attributes, true);
  return true;
}
function production(id, p, name) {
  const amount = api.getInventoryItemAmount(id, name);
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount >= CONFIG.carry) { say(id, "FULL", "You can carry at most 3 of each material.", C.coral); return; }
  if (api.giveItem(id, name, 1) !== 1) { say(id, "FULL", "Make room in your inventory.", C.coral); return; }
  say(id, "MATERIAL", "+1 " + itemLabel(name) + " (" + (amount + 1) + "/3)", C.mint);
  sound(id, "pickUp", 1.1);
}
function giftToken(p, item) {
  if (item.name !== CONFIG.giftItem || item.attributes?.customDisplayName !== CONFIG.giftName) return null;
  const token = item.attributes?.customAttributes?.christmasFactoryToken;
  return typeof token === "string" && p.gifts.has(token) ? token : null;
}
function bin(id, p) {
  const h = held(id); if (!h) return;
  const token = giftToken(p, h.item);
  if (!CONFIG.items.includes(h.item.name) && !token) { say(id, "BIN", "Hold a factory material or your Christmas Gift.", C.muted); return; }
  if (!removeHeld(id, h, h.item.amount)) return;
  if (token) p.gifts.delete(token);
  say(id, "BIN", "Stack discarded.", C.gold);
  sound(id, "trapdoorOpen", 0.85);
}
function deposit(id, p) {
  const h = held(id);
  if (!h || !CONFIG.items.includes(h.item.name)) { say(id, "BOX", "Hold a factory material to deposit it.", C.muted); return; }
  if (!removeHeld(id, h, 1)) return;
  p.box[h.item.name] = (p.box[h.item.name] || 0) + 1;
  say(id, "BOX", contents(p.box), C.mint);
  sound(id, "chestOpen", 1.1);
}
function machine(id, p, now) {
  if (p.machine) { say(id, "MACHINE", "The machines are still running.", C.gold); return; }
  if (!Object.keys(p.box).length) { say(id, "MACHINE", "The box is empty.", C.coral); return; }
  // Transfer the snapshot immediately; new deposits belong to the next box.
  p.machine = { contents: p.box, at: now + MACHINE }; p.box = {};
  say(id, "MACHINE", "Running the machines...", C.gold);
  sound(id, "rpgMetalPot1", 0.8);
}
function finishMachine(id, p, now) {
  const job = p.machine;
  if (!job || now < job.at) return;
  const token = "cp-factory-" + (++serial);
  const attrs = { customDisplayName: CONFIG.giftName, customDescription: "Contains: " + contents(job.contents), customAttributes: { christmasFactoryToken: token } };
  try {
    if (api.giveItem(id, CONFIG.giftItem, 1, attrs) !== 1) throw new Error("inventory full or item not granted");
    p.gifts.set(token, job.contents); p.machine = null;
    say(id, "PACKED", contents(job.contents) + " — deliver at the green slab!", C.mint);
    sound(id, "levelup", 1.15);
    sidebar(now);
  } catch (error) { log("give gift", error); job.at = now + RETRY; say(id, "MACHINE", "Make room for your gift; the machine will retry.", C.coral); }
}
function submit(id, p, now) {
  const h = held(id); if (!h) { say(id, "DELIVERY", "Hold your Christmas Gift.", C.muted); return; }
  const token = giftToken(p, h.item);
  if (!token) { say(id, "DELIVERY", "Hold a gift packed by you this round.", C.coral); return; }
  const box = p.gifts.get(token), index = orderFor(box, p);
  if (index < 0) { p.points = Math.max(0, p.points - 1); say(id, "WRONG ORDER", "That gift does not match an order. -1 factory point.", C.coral); return; }
  if (!removeHeld(id, h, 1)) return;
  p.gifts.delete(token); p.done.add(index); p.points += 3;
  say(id, "ORDER FILLED", CONFIG.orders[index].name + "  +3 factory points", C.mint);
  sound(id, "levelup");
  if (p.done.size === CONFIG.orders.length) {
    p.role = "finished"; finishCount++; round?.recordFinish(id, now); spectate(id, p);
    if (deadline === null) {
      deadline = now + GRACE;
      const name = safe("name", () => api.getEntityName(id)) || "Player";
      announce("FIRST FINISH", name + " packed every order! 60 seconds left.");
    }
    if (active().length === 0) { finish(now); return; }
  }
}
function blockName(id, x, y, z, block, target) {
  if (target !== null && target !== undefined) return "";
  let name = block;
  if (!name || name === "Air") {
    const targetInfo = safe("target", () => api.getPlayerTargetInfo(id));
    const pos = targetInfo?.position || [x, y, z];
    if (Array.isArray(pos) && pos.length >= 3 && pos.slice(0, 3).every(Number.isFinite)) name = safe("block", () => api.getBlock(...pos));
  }
  return typeof name === "string" ? name.split("|")[0] : "";
}
function recognized(name) { return CONFIG.items.includes(name) || [CONFIG.bin, CONFIG.deposit, CONFIG.machine, CONFIG.submit].includes(name); }
function route(id, x, y, z, block, target, isAlt) {
  if (!inGame()) return false;
  const p = players.get(id); if (!p) return false;
  const name = blockName(id, x, y, z, block, target);
  if (!recognized(name)) return false;
  const now = Date.now();
  if (phase === "playing" && deadline !== null && now >= deadline) finish(now);
  if (isAlt) {
    const held = p.altAt !== null && now - p.altAt < ALT_GAP;
    p.altAt = now; // continuously held input never automatically retriggers
    if (held) return true;
  }
  if (phase !== "playing" || p.role !== "active") return true;
  const key = name;
  if (p.clicks.has(key) && now - p.clicks.get(key) < DEBOUNCE) return true;
  p.clicks.set(key, now);
  if (CONFIG.items.includes(name)) production(id, p, name);
  else if (name === CONFIG.bin) bin(id, p);
  else if (name === CONFIG.deposit) deposit(id, p);
  else if (name === CONFIG.machine) machine(id, p, now);
  else if (name === CONFIG.submit) submit(id, p, now);
  sidebar(now);
  return true;
}
export function click(id, alt, x, y, z, block, target) { return route(id, x, y, z, block, target, alt); }
export function alt(id, x, y, z, block, target) { return route(id, x, y, z, block, target, true); }
export function release(id) { const p = players.get(id); if (p) p.altAt = null; }
export function chat(id, message) {
  if (!inGame() || !players.has(id)) return;
  const p = players.get(id), command = String(message || "").trim().toLowerCase();
  if (!["!orders", "!order", "!box", "!points", "!score", "!reset", "!factory", "!help"].includes(command)) return;
  if (command === "!reset") {
    if (phase !== "playing" || p.role !== "active") { say(id, "RESET", "You can reset during your active round.", C.muted); return false; }
    try { api.clearInventory(id); reset(p); say(id, "RESET", "Your factory progress was reset.", C.ice); }
    catch (error) { log("reset inventory", error); say(id, "RESET", "Could not reset your inventory; try again.", C.coral); }
  } else if (command === "!box") say(id, "BOX", contents(p.box), C.ice);
  else if (command === "!points" || command === "!score") say(id, "FACTORY POINTS", String(p.points), C.gold);
  else if (command === "!orders" || command === "!order") {
    for (let i = 0; i < CONFIG.orders.length; i++) say(id, "ORDER " + (i + 1), CONFIG.orders[i].name + ": " + contents(CONFIG.orders[i].items) + (p.done.has(i) ? " ✓" : ""), p.done.has(i) ? C.mint : C.ice);
  } else say(id, "FACTORY", "Collect materials, deposit at Red Concrete, pack at the red slab and deliver at the green slab. Pine Trapdoor discards a stack.", C.gold);
  sidebar(Date.now()); return false;
}
export function tick() {
  if (!inGame()) return;
  const now = Date.now();
  for (const [id, p] of players) {
    if (p.role === "spectator" || p.role === "finished") spectate(id, p);
    else if (phase === "waiting") spectators.leave(id);
  }
  if (phase === "waiting") { if (countdown !== null && now >= countdown) start(now); }
  else {
    if (deadline !== null && now >= deadline) { finish(now); return; }
    for (const [id, p] of players) if (p.role === "active") safe("finish machine", () => finishMachine(id, p, now));
  }
  if (now >= nextHud) sidebar(now);
}
