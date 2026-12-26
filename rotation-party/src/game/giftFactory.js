import { ROTATION_ROUND_MS } from "../config.js";
import { currentVariation } from "./portals.js";
/* Gift Factory: independent player orders on shared, visual conveyor paths.
 * Time and animations are driven by tick; no map blocks are changed. */
import { minigameById } from "../core/portals.js";
import { createRound } from "./roundResults.js";
import { createScoreTags } from "./scoreTags.js";
import * as spectators from "./spectator.js";
import { C, notice, text, title } from "./ui.js";

const GAME = minigameById("gift_factory");
const SPAWNS = [[33,4,19], [11,4,23], [45,4,41], [33,4,52]];
const INPUT = [[13,4,20], [13,4,24], [21,4,24], [21,4,35], [11,4,35], [11,4,41], [21,4,41]];
const OUTPUT = [[34,4,41], [41,4,41], [41,4,33], [33,4,33], [33,4,26], [41,4,26], [41,4,18]];
const DELIVERY_MIN = [35,4,11], DELIVERY_MAX = [46,12,20];
const CATEGORIES = {
  box: ["Green Planks", "Red Planks", "Yellow Planks", "Blue Planks"],
  ribbon: ["Green Carpet", "Red Carpet", "Yellow Carpet", "Blue Carpet"],
  toy: ["Pink Ceramic", "Red Ceramic", "Yellow Ceramic", "Blue Ceramic", "Block of Moonstone", "Block of Gold", "Block of Diamond", "Ancient Maple Log", "Bowling Alley Floor", "Crystal Block", "Ice Bricks", "Green Ceramic"],
};
// Names shown to players are themed, but gameplay and icons keep the real
// Bloxd item names. Colors are UI text colors, not tints on the block icons.
const ITEMS = {
  "Green Planks": ["Green Gift Box", "#79E49C"], "Red Planks": ["Red Gift Box", "#FF8686"],
  "Yellow Planks": ["Yellow Gift Box", "#FFD76A"], "Blue Planks": ["Blue Gift Box", "#80C5FF"],
  "Green Carpet": ["Green Ribbon", "#79E49C"], "Red Carpet": ["Red Ribbon", "#FF8686"],
  "Yellow Carpet": ["Yellow Ribbon", "#FFD76A"], "Blue Carpet": ["Blue Ribbon", "#80C5FF"],
  "Pink Ceramic": ["Pink Toy", "#FF9AD2"], "Red Ceramic": ["Red Toy", "#FF8686"],
  "Yellow Ceramic": ["Yellow Toy", "#FFD76A"], "Blue Ceramic": ["Blue Toy", "#80C5FF"],
  "Block of Moonstone": ["Moonstone Toy", "#B7E8FF"], "Block of Gold": ["Gold Toy", "#FFD76A"],
  "Block of Diamond": ["Diamond Toy", "#8BFFF1"], "Ancient Maple Log": ["Ancient Maple Toy", "#D79B78"],
  "Green Ceramic": ["Green Toy", "#79E49C"],
  "Bowling Alley Floor": ["Bowling Toy", "#EDC999"], "Crystal Block": ["Crystal Toy", "#D6B3FF"],
  "Ice Bricks": ["Ice Toy", "#A4EBFF"],
};
const KINDS = ["box", "ribbon", "toy"], ALL_ITEMS = KINDS.flatMap(kind => CATEGORIES[kind]);
const PRESENTS = ["Green Present", "Red Present", "Yellow Present", "Blue Present"];
const SPEED = 4, WAIT = 0, MACHINE = 4000, RETRY = 1000, ROUND_MS = ROTATION_ROUND_MS, DEBOUNCE = 300, ALT_GAP = 1500;
// Box colours and toys have individual stations; ribbons share one station.
const SOURCE_POSITIONS = {
  "Blue Planks": [23,5,55], "Yellow Planks": [21,5,55],
  "Red Planks": [18,5,55], "Green Planks": [15,5,55],
  "Pink Ceramic": [26,5,5], "Red Ceramic": [30,5,5],
  "Yellow Ceramic": [17,8,5], "Blue Ceramic": [16,10,5],
  "Green Ceramic": [22,7,19], "Block of Moonstone": [16,4,5],
  "Block of Gold": [16,6,5], "Block of Diamond": [12,7,29],
  "Ancient Maple Log": [42,9,59], "Bowling Alley Floor": [42,7,59],
  "Ice Bricks": [42,5,59], "Crystal Block": [28,7,25],
};
const RIBBON_SOURCE = [37,5,46];
const INPUT_ARROW = "gift-factory-input", DELIVERY_ARROW = "gift-factory-delivery";
const SOURCE_ARROWS = Object.fromEntries(KINDS.map(kind => [kind, "gift-factory-source-" + kind]));
// Two blocks beyond the end of the output conveyor, inside the delivery area.
const DELIVERY_TARGET = [41.5, 4.5, 16.5];
const MAX_CARRY = 3, MAX_ORDERS = 1, MAX_PENDING = 12, EFFECT = "Factory Order";
const players = new Map(), reported = new Set(), trash = new Set();
let phase = "waiting", countdown = null, deadline = null, round = null, nextHud = 0, nextStart = 0, spawnSerial = 0;
export function quickPlayState() { return { playing: phase === "playing", count: players.size }; }
function inGame() { return currentVariation() === GAME.variation; }
function log(key, error) {
  if (reported.has(key)) return;
  reported.add(key);
  try { api.log("[Gift Factory] " + key + ": " + (error?.message || String(error))); } catch (_) {}
}
function safe(key, fn) { try { return fn(); } catch (error) { log(key, error); return null; } }
const scoreTags = createScoreTags("Factory points", log);
function say(id, heading, message, color = C.ice) { safe("message", () => api.sendMessage(id, notice("fa-solid fa-gift", heading, message, color))); }
function sound(id, name, rate = 1) { safe("sound " + name, () => api.playSound(id, name, 0.7, rate, { playerIdOrPos: id })); }
function active() { return [...players].filter(([, p]) => p.role === "active").map(([id]) => id); }
function teleport(id, p) {
  safe("teleport", () => api.setPosition(id, ...p.spawn));
  safe("stop velocity", () => api.setVelocity(id, 0, 0, 0));
}
function randomItem(items) { return items[Math.floor(Math.random() * items.length)]; }
function nextOrder(p) { return { id: ++p.orderSerial, box: randomItem(CATEGORIES.box), ribbon: randomItem(CATEGORIES.ribbon), toy: randomItem(CATEGORIES.toy) }; }
function ensureOrders(p) { while (p.orders.length < MAX_ORDERS) p.orders.push(nextOrder(p)); }
function itemName(name) { return ITEMS[name]?.[0] || name || "—"; }
function recipeText(recipe) { return KINDS.map(kind => itemName(recipe[kind])).join(" / "); }
function itemRow(panel, label, name) {
  panel.push(text("\n" + label + ": ", C.muted));
  if (!name) { panel.push(text("—", C.muted)); return; }
  // StyledIcon accepts real Bloxd block names; don't tint the native icon.
  panel.push({ icon: name }, text("  " + itemName(name), ITEMS[name]?.[1] || C.snow, true));
}
function same(a, b) { return KINDS.every(kind => a[kind] === b[kind]); }
function category(name) { return KINDS.find(kind => CATEGORIES[kind].includes(name)); }

// Failed deletions are retained and retried until the engine confirms them.
function discard(mesh) { if (mesh !== null && mesh !== undefined) trash.add(mesh); }
function flushTrash() {
  for (const id of trash) try {
    if (api.deleteMeshEntity(id)) trash.delete(id);
    else log("mesh cleanup", "deletion refused; retrying");
  } catch (error) { log("mesh cleanup", error); }
}
// Center and raise conveyor visuals without changing the block click paths.
function meshPosition(position) { return position.map(value => value + 0.5); }
// Finished presents ride 0.275 blocks lower than the material meshes.
function giftPosition(position) { const [x, y, z] = meshPosition(position); return [x, y - 0.275, z]; }
function makeMesh(name, size, position, positionForMesh = meshPosition) {
  const id = api.attemptCreateMeshEntity("BloxdBlock", { blockName: name, size }, "");
  if (id === null || id === undefined) throw new Error("mesh limit reached or invalid block: " + name);
  discard(id); // Even a failed position must be cleaned up.
  api.setPosition(id, ...positionForMesh(position));
  trash.delete(id);
  return id;
}
function setArrow(id, p, key, visible, position, label, color) {
  // A new order may keep the same arrow visible but change its destination,
  // label and colour. Compare all rendered properties, not just visibility.
  const state = visible ? JSON.stringify([position, label, color]) : false;
  if (p.arrows[key] === state) return;
  try {
    if (visible) api.setDirectionArrow(id, key, position, label, true, { color });
    else api.clearDirectionArrow(id, key);
    p.arrows[key] = state;
  } catch (error) { log("arrow " + key, error); }
}
function clearArrows(id, p) {
  for (const key of [INPUT_ARROW, DELIVERY_ARROW, ...Object.values(SOURCE_ARROWS)]) {
    try { api.clearDirectionArrow(id, key); p.arrows[key] = false; }
    catch (error) { log("clear arrow " + key, error); }
  }
}
function updateArrows(id, p) {
  let eligible = phase === "playing" && p.role === "active";
  if (eligible) {
    const mode = safe("arrow gamemode", () => api.getPlayerGamemode(id));
    eligible = typeof mode === "string" && !!mode && mode !== "spectator";
  }
  let hasMaterials = false;
  if (eligible && KINDS.some(kind => !p.batch[kind])) {
    try {
      // A category already on the belt counts, so guidance stays visible
      // while the player deposits the remaining components.
      hasMaterials = KINDS.every(kind => p.batch[kind] || CATEGORIES[kind].some(name => {
        const amount = api.getInventoryItemAmount(id, name);
        return typeof amount === "number" && Number.isFinite(amount) && amount !== 0;
      }));
    } catch (error) { log("arrow inventory", error); }
  }
  setArrow(id, p, INPUT_ARROW, eligible && hasMaterials, meshPosition(INPUT[0]), "Deposit materials", C.ice);
  setArrow(id, p, DELIVERY_ARROW, eligible && p.ready.length > 0, DELIVERY_TARGET, "Deliver your gift", C.gold);
  const order = eligible ? p.orders[0] : null;
  // Do not send the player back to collect the same ingredients while a
  // matching gift is already travelling or waiting to be delivered.
  const pending = order && (p.transit.some(gift => same(gift.recipe, order)) || p.ready.some(gift => same(gift, order)));
  for (const kind of KINDS) {
    const name = order?.[kind];
    const pos = kind === "ribbon" ? RIBBON_SOURCE : SOURCE_POSITIONS[name];
    let missing = !!name && !!pos && !pending;
    if (missing && p.batch[kind]?.name === name) missing = false;
    if (missing) try {
      const amount = api.getInventoryItemAmount(id, name);
      // Do not guess on an invalid read; retry the next update.
      missing = typeof amount === "number" && Number.isFinite(amount) && amount === 0;
    } catch (error) { log("source arrow inventory", error); missing = false; }
    setArrow(id, p, SOURCE_ARROWS[kind], missing, pos, name ? "Collect " + itemName(name) : "", ITEMS[name]?.[1] || C.ice);
  }
}
function reset(id, p) {
  clearArrows(id, p);
  for (const piece of Object.values(p.batch || {})) discard(piece.mesh);
  for (const gift of p.transit || []) discard(gift.mesh);
  p.batch = {}; p.transit = []; p.ready = []; p.orders = []; p.orderSerial = 0; p.packed = 0; p.points = 0;
  p.clicks = new Map(); p.altAt = null; p.outputRetry = 0;
  flushTrash();
}
function pathLength(path) {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += Math.hypot(...path[i].map((v, n) => v - path[i - 1][n]));
  return total;
}
const INPUT_LENGTH = pathLength(INPUT), OUTPUT_MS = pathLength(OUTPUT) / SPEED * 1000;
function positionAlong(path, elapsed, startDistance = 0) {
  let distance = startDistance + Math.max(0, elapsed) * SPEED / 1000;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], length = Math.hypot(...b.map((v, n) => v - a[n]));
    if (distance <= length) return a.map((v, n) => v + (b[n] - v) * distance / length);
    distance -= length;
  }
  return path[path.length - 1].slice();
}
function updateEffect(id, p) {
  const order = p.role === "active" && phase === "playing" ? p.orders[0] : null;
  const value = order ? "Order: " + recipeText(order) : "";
  if (p.effect === value) return;
  try {
    api.removeEffect(id, EFFECT);
    if (value) api.applyEffect(id, EFFECT, null, { icon: order.box, displayName: value });
    p.effect = value;
  } catch (error) { log("order effect", error); }
}
function sidebar(now) {
  scoreTags.retryClears();
  if (phase === "playing") for (const [id, p] of players) {
    if (p.role === "active") scoreTags.show(id, p.points, players.keys());
  }
  for (const [id, p] of players) {
    const panel = title("GIFT FACTORY", "fa-solid fa-gift");
    if (phase === "waiting") panel.push(text(countdown === null ? "Waiting for 2 players" : "Starts in: " + Math.max(0, Math.ceil((countdown - now) / 1000)) + "s", C.gold, true));
    else if (p.role !== "active") panel.push(text("Spectator", C.mint, true));
    else {
      panel.push(text("Factory points: ", C.muted), text(p.points, C.gold, true), text("\nPacked: " + p.packed, C.muted));
      const order = p.orders[0];
      if (order) {
        panel.push(text("\n\nORDER #" + order.id, C.gold, true));
        itemRow(panel, "Box", order.box); itemRow(panel, "Ribbon", order.ribbon); itemRow(panel, "Toy", order.toy);
      }
      panel.push(text("\n\nON THE BELT", C.ice, true));
      itemRow(panel, "Box", p.batch.box?.name); itemRow(panel, "Ribbon", p.batch.ribbon?.name); itemRow(panel, "Toy", p.batch.toy?.name);
      panel.push(text("\nReady to deliver: " + p.ready.length, C.mint));
    }
    if (phase === "playing") panel.push(text("\nTime left: " + Math.max(0, Math.ceil((deadline - now) / 1000)) + "s", C.coral, true));
    safe("sidebar", () => api.setClientOption(id, "RightInfoText", panel));
    updateEffect(id, p);
  }
  nextHud = now + 1000;
}
function schedule(now) { countdown = players.size >= 2 ? now + WAIT : null; }
function spectate(id, p) { spectators.enter(id, p.spawn, "peacefuladventure"); } // No factory boundary.
function start(now) {
  if (players.size < 2) { countdown = null; return; }
  if (now < nextStart) return;
  nextStart = now + RETRY;
  for (const [id] of players) if (!safe("alive", () => api.isAlive(id)) || !spectators.leave(id)) return;
  try { for (const [id] of players) api.clearInventory(id); }
  catch (error) { log("prepare inventory", error); return; }
  round = createRound([...players.keys()]); phase = "playing"; countdown = null; deadline = now + ROUND_MS;
  for (const [id, p] of players) {
    reset(id, p); ensureOrders(p); p.role = "active"; teleport(id, p);
    say(id, "GO", "Send one box, ribbon and toy down the conveyor for each order!", C.gold);
    updateArrows(id, p);
  }
  sidebar(now);
}
function finish(now, canceled = false) {
  if (phase !== "playing") return;
  const metrics = new Map();
  for (const [id, p] of players) if (p.role === "active") metrics.set(id, [p.points, p.packed]);
  if (!canceled) { round?.rankByMetrics([...metrics.keys()], metrics); round?.finish(players.keys()); }
  round = null; phase = "waiting"; deadline = null;
  scoreTags.clearAll();
  for (const [id, p] of players) {
    safe("clear inventory", () => api.clearInventory(id));
    spectators.leave(id); reset(id, p); p.role = "waiting"; teleport(id, p);
  }
  schedule(now); sidebar(now);
}
export function join(id) {
  if (!inGame() || players.has(id)) return;
  if (phase === "playing" && Date.now() >= deadline) finish(Date.now());
  const p = { role: phase === "playing" ? "spectator" : "waiting", spawn: SPAWNS[spawnSerial++ % SPAWNS.length].slice(), effect: "", arrows: {} };
  reset(id, p); players.set(id, p); teleport(id, p);
  if (phase === "playing") { round?.attach(id); spectate(id, p); }
  else if (players.size >= 2 && countdown === null) schedule(Date.now());
  say(id, "HOW TO PLAY", "Click materials to collect them. Hold each one and click the first conveyor, then click a Present in the delivery area.", C.gold);
  sidebar(Date.now());
}
export function leave(id) {
  if (!inGame()) return;
  const p = players.get(id); if (!p) return;
  if (phase === "playing" && Date.now() >= deadline) finish(Date.now());
  if (phase === "playing") { if (p.role === "active") round?.eliminate([id]); round?.detach(id); }
  scoreTags.clear(id); scoreTags.forgetTarget(id); scoreTags.forgetViewer(id);
  safe("remove effect", () => api.removeEffect(id, EFFECT));
  reset(id, p); spectators.leave(id); spectators.forget(id); players.delete(id);
  safe("clear sidebar", () => api.setClientOptionToDefault(id, "RightInfoText"));
  if (phase === "playing" && active().length <= 1) finish(Date.now());
  if (phase === "waiting" && players.size < 2) countdown = null;
  sidebar(Date.now());
}
export function close() {
  scoreTags.clearAll();
  for (const [id, p] of players) { reset(id, p); safe("remove effect", () => api.removeEffect(id, EFFECT)); spectators.leave(id); }
  flushTrash();
}
export function damage() { if (inGame()) return 0; }
export function drop() { if (inGame()) return "preventDrop"; }
function held(id) {
  const slot = api.getSelectedInventorySlotI(id), item = api.getItemSlot(id, slot);
  return item ? { slot, item } : null;
}
function removeHeld(id, h) {
  const amount = h.item.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 1) return false;
  api.setItemSlot(id, h.slot, amount === 1 ? "Air" : h.item.name, amount === 1 ? null : amount - 1, amount === 1 ? undefined : h.item.attributes, true);
  return true;
}
function production(id, name) {
  const amount = api.getInventoryItemAmount(id, name);
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount >= MAX_CARRY) { say(id, "FULL", "You can carry at most 3 of each material.", C.coral); return; }
  if (api.giveItem(id, name, 1, { customDisplayName: itemName(name) }) !== 1) { say(id, "FULL", "Make room in your inventory.", C.coral); return; }
  say(id, "MATERIAL", "+1 " + itemName(name) + " (" + (amount + 1) + "/3)", C.mint); sound(id, "pickUp", 1.1);
}
function deposit(id, p, now, position, startDistance) {
  const h = held(id), kind = h && category(h.item.name);
  if (!kind) { say(id, "CONVEYOR", "Hold a box, ribbon or toy material.", C.muted); return; }
  if (p.batch[kind]) { say(id, "CONVEYOR", "Already sent a " + kind + " for this gift.", C.coral); return; }
  if (p.ready.length + p.transit.length >= MAX_PENDING) { say(id, "CONVEYOR", "Deliver your finished gifts first.", C.coral); return; }
  let mesh;
  try {
    mesh = makeMesh(h.item.name, 0.5, position);
    if (!removeHeld(id, h)) throw new Error("invalid held item amount");
    p.batch[kind] = { name: h.item.name, mesh, at: now, startDistance, arrivesAt: now + (INPUT_LENGTH - startDistance) / SPEED * 1000 };
    say(id, "CONVEYOR", itemName(h.item.name) + " is on its way.", C.mint); sound(id, "chestOpen", 1.1);
  } catch (error) { discard(mesh); flushTrash(); log("deposit", error); say(id, "CONVEYOR", "Could not send the material; try again.", C.coral); }
}
// Each material has its own journey. The machine begins only after all three
// have arrived; a player's next batch opens once the output mesh is created.
function advancePlayer(id, p, now) {
  let changed = false;
  for (const kind of KINDS) {
    const piece = p.batch[kind];
    if (!piece || piece.mesh === null) continue;
    if (now >= piece.arrivesAt) { discard(piece.mesh); piece.mesh = null; }
    else safe("move material", () => api.setPosition(piece.mesh, ...meshPosition(positionAlong(INPUT, now - piece.at, piece.startDistance))));
  }
  if (KINDS.every(kind => p.batch[kind]) && now >= p.outputRetry) {
    const completeAt = Math.max(...KINDS.map(kind => p.batch[kind].arrivesAt)) + MACHINE;
    if (now >= completeAt) {
      const recipe = Object.fromEntries(KINDS.map(kind => [kind, p.batch[kind].name]));
      const present = recipe.box.replace(" Planks", " Present");
      try {
        const mesh = makeMesh(present, 0.8, OUTPUT[0], giftPosition);
        // A delayed tick catches up to the scheduled time. After a failed
        // creation, begin the visible output journey when creation succeeds.
        const at = p.outputRetry ? now : completeAt;
        p.transit.push({ mesh, recipe, at }); p.batch = {}; p.outputRetry = 0; changed = true;
        say(id, "PACKED", "Your gift is travelling to the delivery area.", C.mint); sound(id, "levelup", 1.15);
      } catch (error) { log("create gift mesh", error); p.outputRetry = now + RETRY; }
    }
  }
  const travelling = [];
  for (const gift of p.transit) {
    if (now >= gift.at + OUTPUT_MS) { discard(gift.mesh); p.ready.push(gift.recipe); changed = true; say(id, "READY", "Your gift is ready to deliver!", C.gold); }
    else { safe("move gift", () => api.setPosition(gift.mesh, ...giftPosition(positionAlong(OUTPUT, now - gift.at)))); travelling.push(gift); }
  }
  p.transit = travelling;
  flushTrash();
  return changed;
}
function submit(id, p) {
  if (!p.ready.length) { say(id, "DELIVERY", "No gift has reached the end of your conveyor yet.", C.muted); return; }
  const recipe = p.ready.shift(), index = p.orders.findIndex(order => same(order, recipe));
  if (index < 0) {
    p.points = Math.max(0, p.points - 1);
    scoreTags.show(id, p.points, players.keys());
    say(id, "WRONG ORDER", "That gift does not match an order. -1 factory point.", C.coral); sound(id, "error"); return;
  }
  const filled = p.orders[index]; p.points += 3; p.packed++; p.orders[index] = nextOrder(p);
  scoreTags.show(id, p.points, players.keys());
  say(id, "ORDER FILLED", "Order #" + filled.id + "  +3 factory points", C.mint);
  say(id, "NEW ORDER", "Order #" + p.orders[index].id + ": " + recipeText(p.orders[index]), C.ice);
  sound(id, "levelup");
  if (p.packed % 10 === 0) for (const viewer of players.keys()) say(viewer, "FACTORY MILESTONE", (safe("name", () => api.getEntityName(id)) || "Player") + " packed " + p.packed + " orders!", C.gold);
}
function inBox(pos, min, max) { return pos.every((v, i) => Number.isFinite(v) && v >= min[i] && v <= max[i]); }
function inputDistance(pos) {
  if (!pos.every(Number.isFinite) || pos[1] !== INPUT[0][1]) return null;
  let distance = 0;
  for (let i = 1; i < INPUT.length; i++) {
    const a = INPUT[i - 1], b = INPUT[i];
    const length = Math.hypot(...b.map((v, n) => v - a[n]));
    if (pos[0] >= Math.min(a[0], b[0]) && pos[0] <= Math.max(a[0], b[0]) &&
        pos[2] >= Math.min(a[2], b[2]) && pos[2] <= Math.max(a[2], b[2])) {
      return distance + Math.hypot(...pos.map((v, n) => v - a[n]));
    }
    distance += length;
  }
  return null;
}
function targetBlock(id, x, y, z, block, target) {
  if (target !== null && target !== undefined) return null;
  let pos = [x, y, z], name = block;
  if (!name || name === "Air") {
    const info = safe("target", () => api.getPlayerTargetInfo(id));
    if (Array.isArray(info?.position)) pos = info.position.slice(0, 3);
    if (pos.length === 3 && pos.every(Number.isFinite)) name = safe("block", () => api.getBlock(...pos));
  }
  if (pos.length !== 3 || !pos.every(Number.isFinite)) return null;
  const cleanName = typeof name === "string" ? name.split("|")[0] : "";
  if (!cleanName || cleanName === "Air" || cleanName === "Unloaded") return null;
  return { pos: pos.map(Math.floor), name: cleanName };
}
function route(id, x, y, z, block, target, isAlt) {
  if (!inGame()) return false;
  const p = players.get(id); if (!p) return false;
  const clicked = targetBlock(id, x, y, z, block, target); if (!clicked) return false;
  const { pos, name } = clicked;
  const startDistance = inputDistance(pos);
  const action = startDistance !== null ? "conveyor" : inBox(pos, DELIVERY_MIN, DELIVERY_MAX) && PRESENTS.includes(name) ? "delivery" : ALL_ITEMS.includes(name) ? "source:" + name : "";
  if (!action) return false;
  const now = Date.now();
  if (phase === "playing" && now >= deadline) finish(now);
  if (isAlt) {
    const pressed = p.altAt !== null && now - p.altAt < ALT_GAP;
    p.altAt = now;
    if (pressed) return true;
  }
  if (phase !== "playing" || p.role !== "active") return true;
  const mode = safe("read gamemode", () => api.getPlayerGamemode(id));
  if (typeof mode !== "string" || !mode || mode === "spectator") return true;
  if (p.clicks.has(action) && now - p.clicks.get(action) < DEBOUNCE) return true;
  p.clicks.set(action, now);
  advancePlayer(id, p, now);
  if (action === "conveyor") deposit(id, p, now, pos, startDistance);
  else if (action === "delivery") submit(id, p);
  else production(id, name);
  updateArrows(id, p); sidebar(now); return true;
}
export function click(id, alt, x, y, z, block, target) { return route(id, x, y, z, block, target, alt); }
export function alt(id, x, y, z, block, target) { return route(id, x, y, z, block, target, true); }
export function release(id) { const p = players.get(id); if (p) p.altAt = null; }
export function chat(id, message) {
  if (!inGame() || !players.has(id)) return;
  const p = players.get(id), command = String(message || "").trim().toLowerCase();
  if (phase === "playing" && Date.now() >= deadline) finish(Date.now());
  if (!["!orders", "!order", "!box", "!points", "!score", "!reset", "!bin", "!factory", "!help"].includes(command)) return;
  if (command === "!reset") {
    if (phase !== "playing" || p.role !== "active") { say(id, "RESET", "You can reset during your active round.", C.muted); return false; }
    try { api.clearInventory(id); reset(id, p); ensureOrders(p); scoreTags.show(id, p.points, players.keys()); say(id, "RESET", "Your factory progress was reset.", C.ice); }
    catch (error) { log("reset inventory", error); say(id, "RESET", "Could not reset your inventory; try again.", C.coral); }
  } else if (command === "!bin") {
    const mode = safe("read gamemode", () => api.getPlayerGamemode(id));
    if (phase !== "playing" || p.role !== "active" || typeof mode !== "string" || !mode || mode === "spectator") {
      say(id, "BIN", "You can discard materials during your active round.", C.muted);
    } else {
      try {
        const h = held(id);
        if (!h || !category(h.item.name)) say(id, "BIN", "Hold a factory material to discard its stack.", C.muted);
        else { api.setItemSlot(id, h.slot, "Air", null, undefined, true); say(id, "BIN", "Material stack discarded.", C.ice); }
      } catch (error) { log("discard material", error); say(id, "BIN", "Could not discard the material; try again.", C.coral); }
    }
  } else if (command === "!box") say(id, "CURRENT GIFT", recipeText(Object.fromEntries(KINDS.map(kind => [kind, p.batch[kind]?.name]))), C.ice);
  else if (command === "!points" || command === "!score") say(id, "FACTORY POINTS", String(p.points), C.gold);
  else if (command === "!orders" || command === "!order") {
    for (const order of p.orders) say(id, "ORDER " + order.id, recipeText(order), C.ice);
  } else say(id, "FACTORY", "Click material blocks, send one box, ribbon and toy on the first conveyor, then click a Present in the delivery area.", C.gold);
  updateArrows(id, p); sidebar(Date.now()); return false;
}
export function tick() {
  if (!inGame()) return;
  const now = Date.now(); flushTrash();
  for (const [id, p] of players) {
    if (p.role === "spectator") spectate(id, p);
    else if (phase === "waiting") spectators.leave(id);
  }
  if (phase === "waiting") { if (countdown !== null && now >= countdown) start(now); }
  else {
    if (now >= deadline) { finish(now); return; }
    let changed = false;
    for (const [id, p] of players) if (p.role === "active" && safe("advance conveyors", () => advancePlayer(id, p, now))) changed = true;
    if (changed) {
      for (const [id, p] of players) updateArrows(id, p);
      sidebar(now);
    }
  }
  if (now >= nextHud) {
    for (const [id, p] of players) updateArrows(id, p);
    sidebar(now);
  }
}

export function maintenance() { if (!inGame()) { flushTrash(); scoreTags.retryClears(); } }

export function forfeitAfk(id) { round?.forfeit(id); }
export function afkParticipant(id) { return inGame() && phase === "playing" && players.get(id)?.role === "active"; }
export function finishTimed() { if (inGame() && phase === "playing") finish(Date.now()); }
export function afkEligible(id) { const p = players.get(id); return inGame() && phase === "playing" && p?.role === "active"; }
export function cancelAfk() { if (!inGame() || phase !== "playing") return false; round?.cancel(players.keys()); finish(Date.now(), true); return true; }
