/* Snowball Fight : état local au lobby et résultats ajoutés au score global.
 * Délais traités dans tick ; API et callbacks : bloxd.io/docs. */
import { minigameById } from "../core/portals.js";
import { currentVariation } from "./portals.js";
import { createRound } from "./roundResults.js";
import * as spectators from "./spectator.js";
import { C, notice, text, title } from "./ui.js";

const GAME = minigameById("snowball_fight");
const WAIT = 0;
const LIVES = 3;
const SPAWN_RADIUS = 50, SPAWN_ATTEMPTS = 24, MAX_RISE = 64;
// Five times the previous 3x projectile damage.
const SNOWBALL_DAMAGE_MULTIPLIER = 15;
const players = new Map();
// Empêche un joueur éliminé de revenir en jeu par reconnexion au même lobby.
const roundRecords = new Map();
let round = null;
let phase = "waiting";
let countdown = null;
let nextSidebar = 0;
let reported = "";
let tickNumber = 0;
const warmedChunks = new Map();

export function quickPlayState() { return { playing: phase === "playing", count: players.size }; }
function inGame() { return currentVariation() === GAME.variation; }
function safe(label, fn) {
  try { return fn(); } catch (error) {
    const message = label + ": " + (error?.message || String(error));
    if (message !== reported) {
      reported = message;
      try { api.log("[Snowball Fight] " + message); } catch (_) {}
    }
    return null;
  }
}
function opt(id, name, value) { safe(name, () => api.setClientOption(id, name, value)); }
function previous(id, name) { return safe(name, () => api.getClientOption(id, name)); }
function restore(id, name, value) {
  if (value === null || value === undefined) safe(name, () => api.setClientOptionToDefault(id, name));
  else opt(id, name, value);
}
// Bloxd chunks cover 32 blocks per axis. Request each possible spawn chunk
// before testing it, and never use it in the same tick as the request. A
// failed or unloaded chunk is requested again; it is never treated as Air.
function chunkKey(x, y, z) {
  return [Math.floor(x / 32), Math.floor(y / 32), Math.floor(z / 32)].join(",");
}
function requestChunk(x, y, z) {
  const key = chunkKey(x, y, z);
  if (warmedChunks.get(key) === tickNumber) return;
  try { api.getBlock(x, y, z); warmedChunks.set(key, tickNumber); }
  catch (error) { warmedChunks.delete(key); safe("chunk request", () => { throw error; }); }
}
function readyBlock(x, y, z) {
  const key = chunkKey(x, y, z), requestedAt = warmedChunks.get(key);
  if (requestedAt === undefined) { requestChunk(x, y, z); return false; }
  if (requestedAt >= tickNumber) return false;
  if (!api.isBlockInLoadedChunk(x, y, z)) { requestChunk(x, y, z); return false; }
  return true;
}
function requestSpawnChunks() {
  const minX = Math.floor((GAME.spawn[0] - SPAWN_RADIUS) / 32);
  const maxX = Math.floor((GAME.spawn[0] + SPAWN_RADIUS) / 32);
  const minZ = Math.floor((GAME.spawn[2] - SPAWN_RADIUS) / 32);
  const maxZ = Math.floor((GAME.spawn[2] + SPAWN_RADIUS) / 32);
  const minY = Math.floor(GAME.spawn[1] / 32);
  const maxY = Math.floor((GAME.spawn[1] + MAX_RISE + 1) / 32);
  for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++)
    for (let z = minZ; z <= maxZ; z++) requestChunk(x * 32, y * 32, z * 32);
}
// Choose a random horizontal point in the disk, then move upwards until both
// feet and head have empty, loaded blocks. Never assume an unloaded block is
// safe, and bound the search so a roof or failed API cannot hang a callback.
function spawnPosition() {
  for (let attempt = 0; attempt < SPAWN_ATTEMPTS; attempt++) {
    const radius = attempt < 12 ? SPAWN_RADIUS * Math.sqrt(Math.random()) : SPAWN_RADIUS * (attempt - 11) / 12;
    const angle = attempt < 12 ? Math.random() * 2 * Math.PI : attempt * 2.3999632297;
    const x = Math.floor(GAME.spawn[0] + radius * Math.cos(angle)) + 0.5;
    const z = Math.floor(GAME.spawn[2] + radius * Math.sin(angle)) + 0.5;
    if ((x - GAME.spawn[0]) ** 2 + (z - GAME.spawn[2]) ** 2 > SPAWN_RADIUS ** 2) continue;
    const bx = Math.floor(x), bz = Math.floor(z);
    try {
      for (let dy = 0; dy <= MAX_RISE; dy++) {
        const y = Math.floor(GAME.spawn[1]) + dy;
        if (!readyBlock(bx,y,bz) || !readyBlock(bx,y+1,bz)) break;
        if (api.getBlock(bx,y,bz) === "Air" && api.getBlock(bx,y+1,bz) === "Air") return [x,y,z];
      }
    } catch (error) { safe("spawn search", () => { throw error; }); }
  }
  safe("spawn search", () => { throw new Error("No loaded, empty spawn position; retrying"); });
  return null;
}
function place(id, p) {
  const pos = spawnPosition(); if (!pos) { p.spawnPending = true; p.nextSpawnRetry = Date.now() + 1000; return false; }
  try { api.setPosition(id, ...pos); p.spawnPending = false; p.nextSpawnRetry = 0; return true; }
  catch (error) { p.spawnPending = true; p.nextSpawnRetry = Date.now() + 1000; safe("spawn", () => { throw error; }); return false; }
}
function kit(id) {
  safe("inventaire", () => api.clearInventory(id));
  safe("lanceur", () => api.giveItem(id, "Snowball Launcher", 1));
}
function announce(id, text) { safe("message", () => api.sendMessage(id, text)); }
function living() { return [...players].filter(([, p]) => p.role === "active").map(([id]) => id); }
function sidebar() {
  for (const [id, p] of players) {
    const panel = title("SNOWBALL FIGHT", "Snowball");
    if (p.role === "spectator") panel.push(text("Spectator", C.ice, true));
    else panel.push(text("Lives: ", C.muted), text(p.lives + " / " + LIVES, p.lives === 1 ? C.coral : C.mint, true));
    if (phase === "waiting") {
      panel.push(text("\n", C.snow));
      if (countdown === null) panel.push(text("Waiting for 2 players", C.muted));
      else if (Date.now() >= countdown) panel.push(text("Starting soon", C.gold, true));
      else panel.push(text("Starts in: ", C.muted), text(Math.ceil((countdown - Date.now()) / 1000) + "s", C.gold, true));
    }
    opt(id, "RightInfoText", panel);
  }
  nextSidebar = Date.now() + 1_000;
}
function spectator(id) {
  spectators.enter(id, GAME.spawn, "survivaladventure");
  const [x, y, z] = GAME.spawn;
  if (readyBlock(Math.floor(x), Math.floor(y), Math.floor(z)) &&
      readyBlock(Math.floor(x), Math.floor(y) + 1, Math.floor(z))) spectators.confine(id);
}
function schedule(now) { countdown = players.size >= 2 ? now + WAIT : null; }
function finish(now, canceled = false) {
  const survivors = living();
  if (!canceled && survivors.length === 1) {
    const name = safe("nom", () => api.getEntityName(survivors[0])) || "Player";
    for (const id of players.keys()) announce(id, notice("fa-solid fa-trophy", "WINNER", name + " wins!", C.gold));
  }
  round?.finish(players.keys());
  round = null;
  phase = "waiting";
  roundRecords.clear();
  schedule(now);
  sidebar();
}
function begin(now) {
  if (players.size < 2) { countdown = null; return; }
  // Attendre le respawn réel avant de rendre une arme ou de débuter.
  for (const [id, p] of players) if (p.spawnPending || p.pendingRespawn || !safe("isAlive", () => api.isAlive(id))) return;
  for (const id of players.keys()) if (!spectators.leave(id)) return;
  // Find every spawn before starting, and retry if any teleport fails.
  for (const [id, p] of players) if (!place(id, p)) return;
  round = createRound([...players.keys()]);
  phase = "playing";
  countdown = null;
  roundRecords.clear();
  for (const [id, p] of players) {
    p.role = "active";
    p.lives = LIVES;
    p.dead = false;
    p.deathCounted = false;
    roundRecords.set(p.dbId, p);
    const maxHealth = previous(id, "maxHealth");
    if (typeof maxHealth === "number" && maxHealth > 0) safe("santé", () => api.setHealth(id, maxHealth));
    kit(id);
  }
  sidebar();
}
function isSnowball(item) { return item === "Snowball" || item === "Snowball Launcher"; }

export function join(id) {
  if (!inGame()) return;
  const dbId = safe("identifiant", () => api.getPlayerDbId(id)) || id;
  const record = phase === "playing" ? roundRecords.get(dbId) : null;
  const p = { dbId, role: record?.role || (phase === "playing" ? "spectator" : "waiting"),
    lives: record?.lives ?? LIVES, dead: false, deathCounted: false,
    autoRespawn: previous(id, "autoRespawn"), secsToRespawn: previous(id, "secsToRespawn"),
    canPickUpItems: previous(id, "canPickUpItems"), healthRegenAmount: previous(id, "healthRegenAmount") };
  players.set(id, p);
  requestSpawnChunks();
  p.spawnPending = true; p.nextSpawnRetry = 0;
  if (phase === "playing") { roundRecords.set(dbId, p); round?.attach(id); }
  safe("gamemode", () => api.setPlayerGamemode(id, "survivaladventure"));
  opt(id, "canPickUpItems", false);
  opt(id, "healthRegenAmount", 0);
  opt(id, "autoRespawn", true);
  opt(id, "secsToRespawn", 2);
  if (p.role !== "spectator") kit(id);
  if (phase === "waiting" && players.size >= 2 && countdown === null) schedule(Date.now());
  sidebar();
}
export function leave(id) {
  if (!inGame()) return;
  const p = players.get(id);
  if (!p) return;
  if (phase === "playing") {
    if (p.role === "active") { round?.eliminate([id]); p.role = "spectator"; }
    round?.detach(id);
  }
  spectators.leave(id);
  spectators.forget(id);
  restore(id, "autoRespawn", p.autoRespawn);
  restore(id, "secsToRespawn", p.secsToRespawn);
  restore(id, "canPickUpItems", p.canPickUpItems);
  restore(id, "healthRegenAmount", p.healthRegenAmount);
  safe("sidebar", () => api.setClientOptionToDefault(id, "RightInfoText"));
  players.delete(id);
  if (phase === "playing") {
    if (living().length <= 1) finish(Date.now());
  } else if (players.size < 2) countdown = null;
  sidebar();
}
export function damage(attacker, victim, dmg, item, info) {
  if (!inGame()) return;
  const a = players.get(attacker), v = players.get(victim);
  if (phase !== "playing" || !a || !v || a.role !== "active" || v.role !== "active" || a.dead || v.dead) return "preventDamage";
  // On accepte les deux noms documentés ; un coup de mêlée n'est pas un tir.
  const shot = isSnowball(item) && (!info?.cause || info.cause === "Projectile" || info.cause === "Gun");
  v.lastHit = { attacker, item, shot };
  if (shot) return dmg * SNOWBALL_DAMAGE_MULTIPLIER;
}
export function damageMob(id) {
  if (inGame() && players.get(id)?.role === "spectator") return "preventDamage";
}
export function attemptKill(id) {
  if (!inGame()) return;
  const p = players.get(id);
  if (!p) return;
  if (p.role === "spectator") return "preventDeath";
  p.dead = true;
}
export function killed(attacker, victim, item) {
  if (!inGame()) return;
  const p = players.get(victim);
  if (!p) return;
  p.dead = true;
  const knownMelee = p.lastHit && p.lastHit.attacker === attacker && p.lastHit.item === item && !p.lastHit.shot;
  if (phase === "playing" && p.role === "active" && !p.deathCounted && isSnowball(item) && !knownMelee) {
    p.deathCounted = true;
    p.lives--;
    if (p.lives <= 0) {
      p.role = "spectator";
      round?.eliminate([victim]);
      safe("inventaire spectateur", () => api.clearInventory(victim));
      announce(victim, notice("Frozen", "ELIMINATED", "You are now spectating.", C.coral));
      if (living().length <= 1) finish(Date.now());
    } else announce(victim, notice("Pixelated Heart", "LIFE LOST", p.lives + (p.lives === 1 ? " life left." : " lives left."), C.coral));
    sidebar();
  }
  return "keepInventory";
}
export function respawn(id) {
  if (!inGame() || !players.has(id)) return;
  const p = players.get(id), pos = spawnPosition();
  if (pos) { p.pendingRespawn = false; return pos; }
  // true prevents a fallback respawn at [0,0,0]; retry forceRespawn in tick.
  p.pendingRespawn = true; p.nextSpawnRetry = Date.now() + 1000;
  return true;
}
export function drop(id, item) {
  if (inGame() && players.has(id) && item === "Snowball Launcher") return "preventDrop";
}
export function tick() {
  if (!inGame()) return;
  tickNumber++;
  for (const [id, p] of players) {
    if (p.pendingRespawn && Date.now() >= p.nextSpawnRetry) {
      p.nextSpawnRetry = Date.now() + 1000;
      const pos = spawnPosition();
      if (pos) try { api.forceRespawn(id, pos); p.pendingRespawn = false; }
      catch (error) { safe("force respawn", () => { throw error; }); }
    } else if (p.spawnPending && !p.dead && Date.now() >= p.nextSpawnRetry) place(id, p);
    if (p.dead && !p.pendingRespawn && safe("isAlive", () => api.isAlive(id))) {
      p.dead = false;
      p.deathCounted = false;
      p.lastHit = null;
      if (p.role === "spectator") {
        safe("inventaire spectateur", () => api.clearInventory(id));
        spectator(id);
      } else kit(id);
    }
  }
  for (const [id, p] of players) if (p.role === "spectator" && !p.dead && !p.spawnPending && !p.pendingRespawn) spectator(id);
  if (phase === "waiting" && countdown !== null && Date.now() >= countdown) begin(Date.now());
  if (phase === "waiting" && Date.now() >= nextSidebar) sidebar();
}

export function forfeitAfk(id) { round?.forfeit(id); }
export function afkParticipant(id) { return inGame() && phase === "playing" && players.get(id)?.role === "active"; }
export function finishTimed() {
  if (!inGame() || phase !== "playing") return;
  const ids = living(), health = new Map(), metrics = new Map();
  for (const id of ids) {
    const hp = safe("ranking health", () => api.getHealth(id));
    if (typeof hp === "number" && Number.isFinite(hp)) health.set(id, hp);
  }
  for (const id of ids) metrics.set(id, health.size === ids.length ? [players.get(id).lives, health.get(id)] : [players.get(id).lives]);
  round?.rankByMetrics(ids, metrics); finish(Date.now());
}
export function afkEligible(id) { const p = players.get(id); return inGame() && phase === "playing" && p?.role === "active" && !p.dead && !p.pendingRespawn && !p.spawnPending; }
export function cancelAfk() { if (!inGame() || phase !== "playing") return false; round?.cancel(players.keys()); finish(Date.now(), true); return true; }
