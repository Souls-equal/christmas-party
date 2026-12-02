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
  ordersAtOnce: 3, minKinds: 1, maxKinds: 3, minAmount: 1, maxAmount: 3, maxTotal: 5,
  orderNames: ["Garden basics", "Builder kit", "Shiny order", "Mixed crate", "Corner shop", "Big build", "Odd request", "Stock up", "Last minute", "Elf special"],
};
const WAIT = 30_000, MACHINE = 3000, RETRY = 1000, ROUND_MS = 180_000, DEBOUNCE = 300, ALT_GAP = 1500;
const EFFECT = "Factory Order";
const players = new Map(), reported = new Set();
let phase = "waiting", countdown = null, deadline = null, round = null, nextHud = 0, nextStart = 0, serial = 0;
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
function reset(p) { p.box = {}; p.machine = null; p.gifts = new Map(); p.orders = []; p.orderSerial = 0; p.packed = 0; p.points = 0; p.clicks = new Map(); p.altAt = null; }
function randInt(min, max) { return min + Math.floor(Math.random() * (max - min + 1)); }
function nextOrder(p) {
  const pool = CONFIG.items.slice(), items = {};
  const kinds = Math.min(randInt(CONFIG.minKinds, CONFIG.maxKinds), pool.length, Math.floor(CONFIG.maxTotal / CONFIG.minAmount));
  let remaining = CONFIG.maxTotal;
  for (let i = 0; i < kinds; i++) {
    const name = pool.splice(randInt(0, pool.length - 1), 1)[0];
    const max = Math.min(CONFIG.maxAmount, remaining - (kinds - i - 1) * CONFIG.minAmount);
    items[name] = randInt(CONFIG.minAmount, max); remaining -= items[name];
  }
  return { id: ++p.orderSerial, name: CONFIG.orderNames[randInt(0, CONFIG.orderNames.length - 1)], items };
}
function ensureOrders(p) { while (p.orders.length < CONFIG.ordersAtOnce) p.orders.push(nextOrder(p)); }
function itemLabel(name) { return ({ "Block of Gold": "Gold Block", "Block of Diamond": "Diamond Block" })[name] || name; }
function contents(box) { return CONFIG.items.filter(name => box[name] > 0).map(name => itemLabel(name) + " x" + box[name]).join(", ") || "nothing"; }
function same(a, b) { return CONFIG.items.every(name => (a[name] || 0) === (b[name] || 0)); }
function orderFor(box, p) { return p.orders.findIndex(order => same(box, order.items)); }
function updateEffect(id, p) {
  const order = p.role === "active" && phase === "playing" ? p.orders[0] : null;
  const value = order ? "Order: " + contents(order.items) : "";
  if (p.effect === value) return;
  try {
    api.removeEffect(id, EFFECT);
    if (value) api.applyEffect(id, EFFECT, null, { icon: CONFIG.items.find(name => order.items[name]), displayName: value });
    p.effect = value;
  } catch (error) { log("order effect", error); }
}
function sidebar(now) {
  for (const [id, p] of players) {
    const panel = title("GIFT FACTORY", "fa-solid fa-gift");
    if (phase === "waiting") panel.push(text(countdown === null ? "Waiting for 2 players" : "Starts in: " + Math.max(0, Math.ceil((countdown - now) / 1000)) + "s", C.gold, true));
    else if (p.role !== "active") panel.push(text("Spectator", C.mint, true));
    else {
      panel.push(text("Factory points: ", C.muted), text(p.points, C.gold, true), text(p.machine ? "  |  Packing..." : "", C.coral));
      panel.push(text("  |  Packed: " + p.packed, C.muted));
      for (let i = 0; i < p.orders.length; i++) panel.push(text("\n" + (i + 1) + ". " + contents(p.orders[i].items), C.snow));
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
  phase = "playing"; countdown = null; deadline = now + ROUND_MS;
  for (const [id, p] of players) { reset(p); ensureOrders(p); p.role = "active"; p.anchor = null; say(id, "GO", "Pack as many orders as you can in 3 minutes!", C.gold); }
  sidebar(now);
}
function finish(now) {
  if (phase !== "playing") return;
  const scores = new Map();
  for (const [id, p] of players) if (p.role === "active") scores.set(id, p.points);
  round?.finishByScores(scores, players.keys());
  round = null; phase = "waiting"; deadline = null;
  for (const [id, p] of players) {
    safe("clear inventory", () => api.clearInventory(id));
    spectators.leave(id); reset(p); p.role = "waiting"; p.anchor = null;
  }
  schedule(now); sidebar(now);
}
export function join(id) {
  if (!inGame() || players.has(id)) return;
  if (phase === "playing" && Date.now() >= deadline) finish(Date.now());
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
  // A leave callback can arrive after the deadline but before tick. Score the
  // round first, while the departing player's identity is still available.
  if (phase === "playing" && Date.now() >= deadline) finish(Date.now());
  if (phase === "playing") {
    if (p.role === "active") round?.eliminate([id]);
    round?.detach(id);
  }
  safe("remove effect", () => api.removeEffect(id, EFFECT));
  spectators.leave(id); spectators.forget(id); players.delete(id);
  safe("clear sidebar", () => api.setClientOptionToDefault(id, "RightInfoText"));
  if (phase === "playing" && active().length <= 1) finish(Date.now());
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
function submit(id, p) {
  const h = held(id); if (!h) { say(id, "DELIVERY", "Hold an item to deposit.", C.muted); return; }
  const token = giftToken(p, h.item);
  // The green slab is a deposit: even non-gifts are consumed, but untrusted
  // items never receive points. Update the score only after a successful write.
  if (!token) {
    if (!removeHeld(id, h, 1)) return;
    say(id, "DELIVERY", "Item deposited; only your packed gifts can score.", C.muted);
    return;
  }
  const box = p.gifts.get(token), index = orderFor(box, p);
  if (!removeHeld(id, h, 1)) return;
  p.gifts.delete(token);
  if (index < 0) {
    p.points = Math.max(0, p.points - 1);
    say(id, "WRONG ORDER", "That gift does not match an order. -1 factory point.", C.coral);
    sound(id, "error"); return;
  }
  const filled = p.orders[index];
  p.points += 3; p.packed++;
  p.orders[index] = nextOrder(p);
  say(id, "ORDER FILLED", filled.name + " #" + filled.id + "  +3 factory points", C.mint);
  say(id, "NEW ORDER", p.orders[index].name + " #" + p.orders[index].id + ": " + contents(p.orders[index].items), C.ice);
  sound(id, "levelup");
  if (p.packed % 10 === 0) {
    const name = safe("name", () => api.getEntityName(id)) || "Player";
    announce("FACTORY MILESTONE", name + " packed " + p.packed + " orders!");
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
  const mode = safe("read gamemode", () => api.getPlayerGamemode(id));
  if (typeof mode !== "string" || !mode || mode === "spectator") return true;
  const key = name;
  if (p.clicks.has(key) && now - p.clicks.get(key) < DEBOUNCE) return true;
  p.clicks.set(key, now);
  if (CONFIG.items.includes(name)) production(id, p, name);
  else if (name === CONFIG.bin) bin(id, p);
  else if (name === CONFIG.deposit) deposit(id, p);
  else if (name === CONFIG.machine) machine(id, p, now);
  else if (name === CONFIG.submit) submit(id, p);
  sidebar(now);
  return true;
}
export function click(id, alt, x, y, z, block, target) { return route(id, x, y, z, block, target, alt); }
export function alt(id, x, y, z, block, target) { return route(id, x, y, z, block, target, true); }
export function release(id) { const p = players.get(id); if (p) p.altAt = null; }
export function chat(id, message) {
  if (!inGame() || !players.has(id)) return;
  const p = players.get(id), command = String(message || "").trim().toLowerCase();
  if (phase === "playing" && Date.now() >= deadline) finish(Date.now());
  if (!["!orders", "!order", "!box", "!points", "!score", "!reset", "!factory", "!help"].includes(command)) return;
  if (command === "!reset") {
    if (phase !== "playing" || p.role !== "active") { say(id, "RESET", "You can reset during your active round.", C.muted); return false; }
    try { api.clearInventory(id); reset(p); ensureOrders(p); say(id, "RESET", "Your factory progress was reset.", C.ice); }
    catch (error) { log("reset inventory", error); say(id, "RESET", "Could not reset your inventory; try again.", C.coral); }
  } else if (command === "!box") say(id, "BOX", contents(p.box), C.ice);
  else if (command === "!points" || command === "!score") say(id, "FACTORY POINTS", String(p.points), C.gold);
  else if (command === "!orders" || command === "!order") {
    for (let i = 0; i < p.orders.length; i++) say(id, "ORDER " + (i + 1), p.orders[i].name + " #" + p.orders[i].id + ": " + contents(p.orders[i].items), C.ice);
  } else say(id, "FACTORY", "Collect materials, deposit at Red Concrete, pack at the red slab and deliver at the green slab. Pine Trapdoor discards a stack.", C.gold);
  sidebar(Date.now()); return false;
}
export function tick() {
  if (!inGame()) return;
  const now = Date.now();
  for (const [id, p] of players) {
    if (p.role === "spectator") spectate(id, p);
    else if (phase === "waiting") spectators.leave(id);
  }
  if (phase === "waiting") { if (countdown !== null && now >= countdown) start(now); }
  else {
    if (deadline !== null && now >= deadline) { finish(now); return; }
    for (const [id, p] of players) if (p.role === "active") safe("finish machine", () => finishMachine(id, p, now));
  }
  if (now >= nextHud) sidebar(now);
}
