import { ROTATION_ROUND_MS } from "../config.js";
/* Gift Rain: tick-driven Present Drop, using the existing arena unchanged. */
import { minigameById } from "../core/portals.js";
import { currentVariation } from "./portals.js";
import { createRound } from "./roundResults.js";
import { createScoreTags } from "./scoreTags.js";
import * as spectators from "./spectator.js";
import { C, notice, text, title } from "./ui.js";

const GAME = minigameById("gift_rain");
const CENTER = GAME.spawn;
const RADIUS = 18, WAIT = 0, ROUND_MS = ROTATION_ROUND_MS, DROP_HEIGHT = 30;
const SMALL = [0.5, 0.75, 0.9, 1];
// Keep the existing 3–6 point rewards while shrinking the larger models.
const BIG = [{ size: 3, points: 3 }, { size: 3.75, points: 4 }, { size: 4.25, points: 5 }, { size: 4.75, points: 6 }];
const SQUASH_MS = 4000;
// The in-game present model appears to lift its base with Y scale. This
// estimated half-height correction is visual only; gameplay keeps gift.y at
// the logical bottom. Adjust after checking the real model pivot in Bloxd.
const PRESENT_BASE_LIFT = 0.5;
const GIFT_BLOCKS = ["Yellow Present", "Red Present", "Blue Present", "Green Present"];
// Dimensions are independent of color. Each base size can be a cube, a tall
// parcel, or a parcel stretched horizontally along either axis.
const SHAPES = [[1, 1, 1], [1, 1.35, 1], [1.35, 0.8, 1], [1, 0.8, 1.35]];
const NODES = ["TorsoNode", "HeadMesh", "ArmRightMesh", "ArmLeftMesh", "LegLeftMesh", "LegRightMesh"];
const players = new Map(), trash = new Set(), reported = new Set();
let phase = "waiting", countdown = null, round = null, endsAt = 0;
let gifts = [], queue = [], level = 0, waves = 0, nextWave = 0, nextHud = 0, lastTick = 0, total = 0;
export function quickPlayState() { return { playing: phase === "playing", count: players.size }; }
function inGame() { return currentVariation() === GAME.variation; }
function log(label, error) {
  if (reported.has(label)) return;
  reported.add(label);
  try { api.log("[Gift Rain] " + label + ": " + (error?.message || String(error))); } catch (_) {}
}
function safe(label, fn) { try { return fn(); } catch (error) { log(label, error); return null; } }
const scoreTags = createScoreTags("Gift points", log);
function active() { return [...players].filter(([, p]) => p.role === "active").map(([id]) => id); }
function canInteract(id, p) {
  if (!p || p.role !== "active") return false;
  try {
    const mode = api.getPlayerGamemode(id);
    // A player can enter native spectator mode independently of our role.
    // An unreadable/invalid mode is not proof they are eligible.
    return typeof mode === "string" && mode.length > 0 && mode !== "spectator";
  } catch (error) { log("read gamemode", error); return false; }
}
function say(id, msg) { safe("message", () => api.sendMessage(id, msg)); }
function everyone(msg) { for (const id of players.keys()) say(id, msg); }
function sound(name, rate, pos) { safe("sound " + name, () => api.broadcastSound(name, 0.8, rate, { playerIdOrPos: pos, maxHearDist: 40, refDistance: 6 })); }
function teleport(id) {
  safe("teleport", () => api.setPosition(id, ...CENTER));
  safe("velocity", () => api.setVelocity(id, 0, 0, 0));
}
function sidebar(now) {
  scoreTags.retryClears();
  if (phase === "playing") for (const [id, p] of players) {
    if (p.role === "active") scoreTags.show(id, p.score, players.keys());
  }
  for (const [id, p] of players) {
    const panel = title("GIFT RAIN", "fa-solid fa-gift");
    if (phase === "playing") {
      panel.push(text(p.role === "active" ? "Gift points: " : "Spectator\nGift points: ", C.muted),
        text(p.role === "active" ? p.score : "—", C.gold, true),
        text("\nTime left: ", C.muted), text(Math.max(0, Math.ceil((endsAt - now) / 1000)) + "s", C.ice, true),
        text("\nLevel: ", C.muted), text(level, C.coral, true), text("\nTotal collected: " + total, C.mint));
    } else if (countdown === null) panel.push(text("Waiting for 2 players", C.muted));
    else panel.push(text("Starts in: ", C.muted), text(Math.max(0, Math.ceil((countdown - now) / 1000)) + "s", C.gold, true));
    safe("sidebar", () => api.setClientOption(id, "RightInfoText", panel));
  }
  nextHud = now + 500;
}
function schedule(now) { countdown = players.size >= 2 ? now + WAIT : null; }
function cleanupId(id) { if (id !== null && id !== undefined) trash.add(id); }
function flushTrash() {
  for (const id of trash) {
    try {
      if (api.deleteMeshEntity(id)) trash.delete(id);
      else log("mesh cleanup", "deletion refused; retrying");
    } catch (error) { log("mesh cleanup", error); }
  }
}
function removeGift(gift) {
  cleanupId(gift.mesh);
  cleanupId(gift.marker);
  gift.mesh = null; gift.marker = null;
}
function clearGifts() {
  for (const gift of gifts) removeGift(gift);
  gifts = []; queue = []; flushTrash();
}
function unsquash(id, p) {
  if (!p.squash) return true;
  const saved = p.squash;
  let ok = true;
  if (saved.scaled) {
    try { api.scalePlayerMeshNodes(id, saved.mesh); }
    catch (error) { log("restore mesh", error); ok = false; }
    // Scaling is an other-entity setting: preserve each existing viewer's
    // individual override as well as the target's own baseline.
    for (const [viewer, value] of saved.viewers) if (players.has(viewer)) {
      try { api.setOtherEntitySetting(viewer, id, "meshScaling", value); }
      catch (error) { log("restore viewer mesh", error); ok = false; }
    }
  }
  if (ok) p.squash = null;
  return ok;
}
function squash(id, p, now) {
  // The cooldown is authoritative even if applying the visual/effect fails.
  // Every new hit renews the four-second window and reapplies Slowness.
  safe("Slowness", () => api.applyEffect(id, "Slowness", SQUASH_MS, { inbuiltLevel: 1 }));
  if (p.squash) { p.squash.until = now + SQUASH_MS; return; }
  const mesh = safe("read mesh scaling", () => api.getOtherEntitySetting(id, id, "meshScaling"));
  const viewers = new Map();
  let meshReadable = mesh && typeof mesh === "object" && !Array.isArray(mesh);
  if (meshReadable) for (const viewer of players.keys()) {
    const value = safe("read viewer mesh", () => api.getOtherEntitySetting(viewer, id, "meshScaling"));
    if (!value || typeof value !== "object" || Array.isArray(value)) { meshReadable = false; break; }
    viewers.set(viewer, value);
  }
  if (!meshReadable) log("read mesh scaling", "unavailable; skipping visual squash to preserve settings");
  const saved = { mesh, viewers, scaled: false, until: now + SQUASH_MS };
  p.squash = saved;
  // Do not overwrite a custom scaling if it cannot be read for restoration.
  if (meshReadable) {
    const map = {};
    for (const node of NODES) map[node] = [1.15, 0.25, 1.15];
    saved.scaled = true; // Restore even if the API throws after applying it.
    try { api.scalePlayerMeshNodes(id, map); }
    catch (error) { log("squash mesh", error); }
  }
}
function finish(now, canceled = false) {
  if (phase !== "playing") return;
  const metrics = new Map();
  for (const [id, p] of players) if (p.role === "active") {
    metrics.set(id, [p.score, p.collected]);
    const bonus = Math.floor(p.score / 3);
    if (!canceled && bonus) round?.bonus(id, bonus);
  }
  if (!canceled) { round?.rankByMetrics([...metrics.keys()], metrics); round?.finish(players.keys()); }
  round = null; phase = "waiting";
  clearGifts(); scoreTags.clearAll();
  for (const [id, p] of players) {
    unsquash(id, p);
    spectators.leave(id);
    p.role = "waiting"; p.score = 0;
    teleport(id);
  }
  schedule(now);
  sidebar(now);
}
function begin(now) {
  if (players.size < 2) { countdown = null; return; }
  for (const [id, p] of players) {
    if (!safe("alive", () => api.isAlive(id)) || !unsquash(id, p) || !spectators.leave(id)) return;
  }
  round = createRound([...players.keys()], "gift bonus");
  phase = "playing"; countdown = null; endsAt = now + ROUND_MS;
  level = 0; waves = 0; total = 0; nextWave = now + 2000; lastTick = now;
  for (const [id, p] of players) {
    p.role = "active"; p.score = 0; p.collected = 0; teleport(id);
    say(id, notice("fa-solid fa-gift", "GO", "Collect presents and dodge the giant ones!", C.gold));
  }
  sidebar(now);
}
export function join(id) {
  if (!inGame()) return;
  if (players.has(id)) return;
  const p = { role: phase === "playing" ? "spectator" : "waiting", score: 0, collected: 0, squash: null };
  players.set(id, p);
  if (phase === "playing") {
    round?.attach(id);
    spectators.enter(id, CENTER, "peacefuladventure");
  }
  if (phase === "waiting" && players.size >= 2 && countdown === null) schedule(Date.now());
  sidebar(Date.now());
}
export function leave(id) {
  if (!inGame()) return;
  const p = players.get(id);
  if (!p) return;
  if (phase === "playing") {
    if (p.role === "active") {
      const bonus = Math.floor(p.score / 3);
      if (bonus) round?.bonus(id, bonus);
      round?.eliminate([id]);
    }
    round?.detach(id);
  }
  scoreTags.clear(id); scoreTags.forgetTarget(id); scoreTags.forgetViewer(id);
  unsquash(id, p);
  spectators.leave(id); spectators.forget(id);
  players.delete(id);
  safe("clear sidebar", () => api.setClientOptionToDefault(id, "RightInfoText"));
  if (phase === "playing" && active().length <= 1) finish(Date.now());
  if (phase === "waiting" && players.size < 2) countdown = null;
  sidebar(Date.now());
}
export function damage() { if (inGame()) return 0; }
export function close() {
  scoreTags.clearAll();
  clearGifts();
  for (const [id, p] of players) unsquash(id, p);
}
function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
// Pick a block-centred column whose entire rectangular footprint fits inside the circle.
function column(width, depth) {
  const radius = RADIUS - Math.hypot(width, depth) / 2;
  const columns = [];
  for (let x = Math.floor(CENTER[0] - radius); x <= Math.floor(CENTER[0] + radius); x++) {
    for (let z = Math.floor(CENTER[2] - radius); z <= Math.floor(CENTER[2] + radius); z++) {
      if ((x + 0.5 - CENTER[0]) ** 2 + (z + 0.5 - CENTER[2]) ** 2 <= radius ** 2) columns.push([x, z]);
    }
  }
  return pick(columns);
}
function validColumn(x, z, width, depth) {
  const radius = RADIUS - Math.hypot(width, depth) / 2;
  return (x + 0.5 - CENTER[0]) ** 2 + (z + 0.5 - CENTER[2]) ** 2 <= radius ** 2;
}
function ground(x, z) {
  for (let y = Math.floor(CENTER[1] + 28); y >= Math.floor(CENTER[1] - 48); y--) {
    const block = api.getBlock(x, y, z);
    if (block === "Unloaded") return null;
    if (block !== "Air" && api.getBlockSolidity(x, y, z)) return y;
  }
  return null;
}
function makeMesh(type, opts, pos) {
  const id = api.attemptCreateMeshEntity(type, opts, "");
  if (id === null || id === undefined) return null;
  // Queue immediately: even a failed placement must not leak a mesh.
  trash.add(id);
  api.setPosition(id, ...pos);
  return id;
}
function spawn(now) {
  if (gifts.length >= Math.min(8 + level, 14) || trash.size) return;
  const big = Math.random() < Math.min(0.28 + 0.035 * level, 0.6);
  const selected = pick(big ? BIG : SMALL), size = big ? selected.size : selected;
  const shape = pick(SHAPES), blockName = pick(GIFT_BLOCKS);
  const [width, height, depth] = shape.map((factor) => factor * size);
  let [bx, bz] = column(width, depth);
  if (big && level >= 3 && Math.random() < Math.min(0.35 + 0.05 * (level - 3), 0.75)) {
    const candidates = active().map((id) => safe("target position", () => api.getPosition(id))).filter((pos) =>
      Array.isArray(pos) && pos.slice(0, 3).every(Number.isFinite) && validColumn(Math.floor(pos[0]), Math.floor(pos[2]), width, depth));
    if (candidates.length) { const pos = pick(candidates); bx = Math.floor(pos[0]); bz = Math.floor(pos[2]); }
  }
  const floor = ground(bx, bz);
  if (floor === null) return;
  const x = bx + 0.5, z = bz + 0.5, restY = floor + 1, y = restY + DROP_HEIGHT;
  const gift = { mesh: null, marker: null, x, y, z, restY, floor, size, big,
    width, height, depth, points: big ? selected.points : 1,
    speed: (big ? 22 : 10) * (1 + 0.07 * level), restMs: Math.max(9000, 30000 - 1500 * level),
    landedAt: null, crushed: new Set() };
  try {
    // Keep the falling/landing bounds at gift.y, but lower the mesh to offset
    // its scale-dependent pivot. The marker remains at the actual floor.
    gift.mesh = makeMesh("BloxdBlock", { blockName, size: [width, height, depth] }, [x, y - height * PRESENT_BASE_LIFT, z]);
    if (gift.mesh === null) throw new Error("gift mesh unavailable");
    if (big) {
      gift.marker = makeMesh("Box", { width, height: 0.12, depth, texture: "Red Glass" }, [x, restY + 0.07, z]);
      if (gift.marker === null) throw new Error("warning marker unavailable");
    }
    trash.delete(gift.mesh);
    if (gift.marker !== null) trash.delete(gift.marker);
    gifts.push(gift);
  } catch (error) { log("create gift", error); flushTrash(); }
}
function move(gift) { api.setPosition(gift.mesh, gift.x, gift.y - gift.height * PRESENT_BASE_LIFT, gift.z); }
function crush(gift, previousY, now) {
  const rx = gift.width / 2, rz = gift.depth / 2;
  const ids = api.getEntitiesInRect([gift.x - rx, gift.y - 0.1, gift.z - rz], [gift.x + rx, previousY + gift.height, gift.z + rz]);
  for (const id of ids) {
    const p = players.get(id);
    if (gift.crushed.has(id) || !canInteract(id, p)) continue;
    gift.crushed.add(id);
    const lost = Math.min(3, p.score); p.score -= lost;
    scoreTags.show(id, p.score, players.keys());
    squash(id, p, now);
    say(id, notice("fa-solid fa-gift", "SQUASHED", "You lost " + lost + " gift points! No collecting for 4s.", C.coral));
    sound("gravel1", 0.7, [gift.x, gift.y, gift.z]);
  }
}
function collect(gift, now) {
  const rx = gift.width / 2 + 0.55, rz = gift.depth / 2 + 0.55;
  const ids = api.getEntitiesInRect([gift.x - rx, gift.y - 0.6, gift.z - rz], [gift.x + rx, gift.y + gift.height + 0.2, gift.z + rz]);
  for (const id of ids) {
    const p = players.get(id);
    if ((p?.squash && now < p.squash.until) || !canInteract(id, p)) continue;
    p.score += gift.points; p.collected++; total += gift.points;
    scoreTags.show(id, p.score, players.keys());
    say(id, notice("fa-solid fa-gift", "COLLECTED", "+" + gift.points + " gift points!", C.mint));
    sound("pickUp", 1.25, [gift.x, gift.y, gift.z]);
    return true;
  }
  return false;
}
function wave(now) {
  if (waves++ > 0) {
    level = Math.min(level + 1, 12);
    everyone(notice("fa-solid fa-gift", "LEVEL " + level, "More gifts, faster falls!", C.coral));
  }
  queue = [];
  for (let i = 0; i < Math.min(4 + level, 8); i++) queue.push(now + i * 500);
  nextWave = now + 12_000;
}
function spawnDue(now) {
  // If a removed mesh cannot yet be deleted, keep due gifts queued instead
  // of silently losing the first spawn of the next wave.
  while (!trash.size && queue.length && queue[0] <= now) { queue.shift(); safe("spawn", () => spawn(now)); }
}
export function tick() {
  if (!inGame()) return;
  const now = Date.now();
  flushTrash();
  for (const [id, p] of players) {
    if (p.squash && (phase !== "playing" || now >= p.squash.until)) unsquash(id, p);
    if (p.role === "spectator") { spectators.enter(id, CENTER, "peacefuladventure"); spectators.confine(id); }
    else if (phase === "waiting") spectators.leave(id);
  }
  if (phase === "waiting") {
    if (countdown !== null && now >= countdown) begin(now);
  } else {
    if (now >= endsAt) { finish(now); return; }
    if (now >= nextWave) wave(now);
    spawnDue(now);
    const dt = Math.min(100, Math.max(0, now - lastTick)) / 1000;
    lastTick = now;
    for (let i = gifts.length - 1; i >= 0; i--) {
      const gift = gifts[i];
      try {
        if (!api.isBlockInLoadedChunk(Math.floor(gift.x), gift.floor, Math.floor(gift.z))) {
          removeGift(gift); gifts.splice(i, 1); continue;
        }
        if (gift.landedAt === null) {
          const previousY = gift.y;
          gift.y = Math.max(gift.restY, gift.y - gift.speed * dt);
          move(gift);
          if (gift.big) crush(gift, previousY, now);
          if (gift.y === gift.restY) {
            gift.landedAt = now;
            cleanupId(gift.marker); gift.marker = null;
            sound("cloth1", gift.big ? 0.6 : 1, [gift.x, gift.y, gift.z]);
          }
        }
      } catch (error) {
        log("advance gift", error); removeGift(gift); gifts.splice(i, 1);
      }
    }
    // Resolve every falling giant before collection, so a hit in this tick
    // blocks pickup regardless of gift array order.
    let collected = false;
    for (let i = gifts.length - 1; i >= 0; i--) {
      const gift = gifts[i];
      try {
        const expired = gift.landedAt !== null && now - gift.landedAt >= gift.restMs;
        const caught = gift.landedAt !== null && !expired && collect(gift, now);
        if (expired || caught) {
          if (caught) collected = true;
          removeGift(gift); gifts.splice(i, 1);
        }
      } catch (error) {
        log("collect gift", error); removeGift(gift); gifts.splice(i, 1);
      }
    }
    flushTrash();
    // Start the next wave in this same tick, but only after all queued and
    // existing presents are gone, never merely because a spawn failed.
    if (collected && !gifts.length && !queue.length) { wave(now); spawnDue(now); }
  }
  if (now >= nextHud) sidebar(now);
}

export function maintenance() { if (!inGame()) { flushTrash(); scoreTags.retryClears(); } }

export function forfeitAfk(id) { round?.forfeit(id); }
export function afkParticipant(id) { return inGame() && phase === "playing" && players.get(id)?.role === "active"; }
export function finishTimed() { if (inGame() && phase === "playing") finish(Date.now()); }
export function afkEligible(id) { const p = players.get(id); return inGame() && phase === "playing" && p?.role === "active"; }
export function cancelAfk() { if (!inGame() || phase !== "playing") return false; round?.cancel(players.keys()); finish(Date.now(), true); return true; }
