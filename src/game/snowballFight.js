/* Snowball Fight : état local au lobby, aucune donnée du classement modifiée.
 * Délais traités dans tick ; API et callbacks : bloxd.io/docs. */
import { minigameById } from "../core/portals.js";
import { currentVariation } from "./portals.js";
import { C, notice, text, title } from "./ui.js";

const GAME = minigameById("snowball_fight");
const WAIT = 30_000;
const LIVES = 3;
const players = new Map();
// Empêche un joueur éliminé de revenir en jeu par reconnexion au même lobby.
const roundRecords = new Map();
let phase = "waiting";
let countdown = null;
let nextSidebar = 0;
let reported = "";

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
function tp(id) { safe("spawn", () => api.setPosition(id, ...GAME.spawn)); }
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
function spectator(id, p) {
  if (!p.spectating) {
    p.spectating = {
      speed: previous(id, "speedMultiplier"), jump: previous(id, "jumpAmount"),
      camera: previous(id, "gameCamera"),
    };
    opt(id, "speedMultiplier", 0);
    opt(id, "jumpAmount", 0);
    safe("cacher spectateur", () => api.setTargetedPlayerSettingForEveryone(id, "canSee", false, true));
    safe("inventaire spectateur", () => api.clearInventory(id));
  }
  const target = living().find((targetId) => targetId !== id);
  if (target && p.target !== target) {
    opt(id, "gameCamera", { mode: "follow", target, offset: [0, 3, -6], offsetSpace: "target", avoidTerrain: true });
    p.target = target;
  }
}
function unspectate(id, p) {
  if (!p.spectating) return;
  restore(id, "speedMultiplier", p.spectating.speed);
  restore(id, "jumpAmount", p.spectating.jump);
  restore(id, "gameCamera", p.spectating.camera);
  safe("afficher joueur", () => api.setTargetedPlayerSettingForEveryone(id, "canSee", true, true));
  p.spectating = null;
  p.target = null;
}
function refreshSpectators() {
  for (const [id, p] of players) if (p.role === "spectator") spectator(id, p);
}
function schedule(now) { countdown = players.size >= 2 ? now + WAIT : null; }
function finish(now) {
  const survivors = living();
  if (survivors.length === 1) {
    const name = safe("nom", () => api.getEntityName(survivors[0])) || "Player";
    for (const id of players.keys()) announce(id, notice("fa-solid fa-trophy", "WINNER", name + " wins!", C.gold));
  }
  phase = "waiting";
  roundRecords.clear();
  schedule(now);
  sidebar();
}
function begin(now) {
  if (players.size < 2) { countdown = null; return; }
  // Attendre le respawn réel avant de rendre une arme ou de débuter.
  for (const id of players.keys()) if (!safe("isAlive", () => api.isAlive(id))) return;
  phase = "playing";
  countdown = null;
  roundRecords.clear();
  for (const [id, p] of players) {
    unspectate(id, p);
    p.role = "active";
    p.lives = LIVES;
    p.dead = false;
    p.deathCounted = false;
    roundRecords.set(p.dbId, p);
    tp(id);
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
    lives: record?.lives ?? LIVES, dead: false, deathCounted: false, spectating: null, target: null,
    autoRespawn: previous(id, "autoRespawn"), secsToRespawn: previous(id, "secsToRespawn"),
    canPickUpItems: previous(id, "canPickUpItems") };
  players.set(id, p);
  if (phase === "playing") roundRecords.set(dbId, p);
  safe("gamemode", () => api.setPlayerGamemode(id, "survivaladventure"));
  opt(id, "canPickUpItems", false);
  opt(id, "autoRespawn", true);
  opt(id, "secsToRespawn", 2);
  if (p.role === "spectator") spectator(id, p); else kit(id);
  if (phase === "waiting" && players.size >= 2 && countdown === null) schedule(Date.now());
  sidebar();
}
export function leave(id) {
  if (!inGame()) return;
  const p = players.get(id);
  if (!p) return;
  unspectate(id, p);
  restore(id, "autoRespawn", p.autoRespawn);
  restore(id, "secsToRespawn", p.secsToRespawn);
  restore(id, "canPickUpItems", p.canPickUpItems);
  safe("sidebar", () => api.setClientOptionToDefault(id, "RightInfoText"));
  players.delete(id);
  if (phase === "playing") {
    if (living().length <= 1) finish(Date.now());
    else refreshSpectators();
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
  if (shot) return dmg * 3;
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
      announce(victim, notice("Frozen", "ELIMINATED", "You are now spectating.", C.coral));
      if (living().length <= 1) finish(Date.now());
    } else announce(victim, notice("Pixelated Heart", "LIFE LOST", p.lives + (p.lives === 1 ? " life left." : " lives left."), C.coral));
    sidebar();
  }
  return "keepInventory";
}
export function respawn(id) {
  if (!inGame() || !players.has(id)) return;
  // Le moteur réalise lui-même le respawn. tick vérifie isAlive ensuite.
  return GAME.spawn.slice();
}
export function drop(id, item) {
  if (inGame() && players.has(id) && item === "Snowball Launcher") return "preventDrop";
}
export function tick() {
  if (!inGame()) return;
  for (const [id, p] of players) {
    if (p.dead && safe("isAlive", () => api.isAlive(id))) {
      p.dead = false;
      p.deathCounted = false;
      p.lastHit = null;
      if (p.role === "spectator") {
        safe("inventaire spectateur", () => api.clearInventory(id));
        spectator(id, p);
      } else kit(id);
    }
  }
  refreshSpectators();
  if (phase === "waiting" && countdown !== null && Date.now() >= countdown) begin(Date.now());
  if (phase === "waiting" && Date.now() >= nextSidebar) sidebar();
}
