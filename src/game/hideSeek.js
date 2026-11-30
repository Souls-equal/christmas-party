/* Hide & Seek : une partie indépendante par lobby de variation.
 * API : bloxd.io/docs/api-reference, /callbacks, /client-options, /item-names.
 * Horloges en millisecondes, traitées par tick ; aucun timer natif. */
import { minigameById } from "../core/portals.js";
import { currentVariation } from "./portals.js";

const GAME = minigameById("hide_seek");
const WAIT = 30_000;
const ROUND = 8 * 60_000;
const REVEAL_INTERVAL = 60_000;
const REVEAL_DURATION = 4_000;
const CLICK_RANGE = 3;
const CONTACT_HORIZONTAL = 0.8;
const CONTACT_VERTICAL = 1.8;
const players = new Map(); // id -> { role, updraft, snowdash }
const arrows = new Map(); // seeker -> Set d'identifiants directionArrow
let state = "waiting";
let countdown = null;
let endsAt = 0;
let nextReveal = 0;
let revealUntil = 0;
let nextSidebar = 0;
let reported = "";

function inGame() { return currentVariation() === GAME.variation; }
function safe(label, fn) {
  try { return fn(); } catch (error) {
    const message = label + ": " + (error && error.message ? error.message : String(error));
    if (message !== reported) {
      reported = message;
      try { api.log("[Hide & Seek] " + message); } catch (_) {}
    }
    return null;
  }
}
function tp(id) { safe("spawn", () => api.setPosition(id, ...GAME.spawn)); }

/* nameTagInfo agit seulement sur l'étiquette, pas sur le modèle du joueur.
 * includeNewJoiners garde le bon affichage pour les arrivées tardives. */
function setNameTag(id, role) {
  const tag = role === "seeker"
    ? { content: [{ str: safe("nom", () => api.getEntityName(id)) || String(id), style: { color: "red" } }] }
    : { content: [{ str: "", style: { color: "rgba(0, 0, 0, 0)" } }], backgroundColor: "rgba(0, 0, 0, 0)", healthbar: { display: "never" } };
  safe("nametag", () => api.setTargetedPlayerSettingForEveryone(id, "nameTagInfo", tag, true));
}
function clearArrows() {
  for (const [viewer, ids] of arrows) {
    for (const id of ids) safe("clearDirectionArrow", () => api.clearDirectionArrow(viewer, id));
  }
  arrows.clear();
}
function setRole(id, role, now) {
  const player = players.get(id);
  if (!player) return;
  player.role = role;
  setNameTag(id, role);
  player.updraft = now + (role === "seeker" ? 15_000 : 30_000);
  player.snowdash = now + (role === "seeker" ? 8_000 : 10_000);
}
function count(role) {
  let total = 0;
  for (const p of players.values()) if (p.role === role) total++;
  return total;
}
function updateSidebar(now) {
  const remain = state === "playing" ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : 0;
  const timer = Math.floor(remain / 60) + ":" + String(remain % 60).padStart(2, "0");
  for (const [id, player] of players) {
    let text;
    if (state === "playing") {
      text = "Hide & Seek\nCamp : " + (player.role === "seeker" ? "Seeker" : "Hider") +
        "\nHiders : " + count("hider") + "\n" + timer;
    } else {
      text = "Hide & Seek\nCamp : En attente\n" + (countdown === null ? "2 joueurs minimum" : "Départ : " + Math.max(0, Math.ceil((countdown - now) / 1000)) + "s");
    }
    safe("sidebar", () => api.setClientOption(id, "RightInfoText", text));
  }
  nextSidebar = now + 1_000;
}
function begin(now) {
  const ids = [...players.keys()];
  if (ids.length < 2) return;
  const chosen = ids[Math.floor(Math.random() * ids.length)];
  state = "playing";
  countdown = null;
  endsAt = now + ROUND;
  nextReveal = now + REVEAL_INTERVAL;
  revealUntil = 0;
  for (const id of ids) setRole(id, id === chosen ? "seeker" : "hider", now);
  tp(chosen);
  updateSidebar(now);
}
function wait(now, movePlayers, winner = null) {
  if (winner) for (const id of players.keys()) safe("result", () => api.sendMessage(id, winner + " gagnent."));
  clearArrows();
  state = "waiting";
  revealUntil = 0;
  countdown = players.size >= 2 ? now + WAIT : null;
  for (const [id, p] of players) {
    p.role = "waiting";
    setNameTag(id, "waiting");
    if (movePlayers) tp(id);
  }
  updateSidebar(now);
}
function refreshReveal() {
  const wanted = new Map();
  for (const [viewer, player] of players) {
    if (player.role !== "seeker") continue;
    const targets = new Map();
    for (const [target, other] of players) {
      if (other.role !== "hider") continue;
      const pos = safe("position", () => api.getPosition(target));
      if (Array.isArray(pos)) targets.set("hide-seek-" + String(target), pos);
    }
    wanted.set(viewer, targets);
  }
  for (const [viewer, ids] of arrows) for (const id of ids) {
    if (!wanted.get(viewer)?.has(id)) safe("clearDirectionArrow", () => api.clearDirectionArrow(viewer, id));
  }
  arrows.clear();
  for (const [viewer, targets] of wanted) for (const [id, pos] of targets) {
    safe("setDirectionArrow", () => api.setDirectionArrow(viewer, id, pos, null, false, null));
    if (!arrows.has(viewer)) arrows.set(viewer, new Set());
    arrows.get(viewer).add(id);
  }
}
function grant(id, name) {
  const display = name === "Updraft" ? "Saut givré" : "Ruée de neige";
  const description = name === "Updraft" ? "Propulse-toi en l'air." : "Fonce rapidement.";
  safe("giveItem", () => api.giveItem(id, name, 1, { customDisplayName: display, customDescription: description }));
}
function capture(seeker, hider, now) {
  if (state !== "playing" || players.get(seeker)?.role !== "seeker" || players.get(hider)?.role !== "hider") return false;
  if (now >= endsAt) { wait(now, true, "Hiders"); return false; }
  setRole(hider, "seeker", now);
  tp(hider);
  if (count("hider") === 0) wait(now, true, "Seekers");
  else {
    if (revealUntil > now) refreshReveal();
    updateSidebar(now);
  }
  return true;
}
function positions(a, b) {
  const p = safe("position", () => api.getPosition(a));
  const q = safe("position", () => api.getPosition(b));
  return Array.isArray(p) && Array.isArray(q) ? [p, q] : null;
}
export function click(playerId, targetId) {
  if (!inGame() || state !== "playing" || players.get(playerId)?.role !== "seeker" || players.get(targetId)?.role !== "hider") return;
  const pair = positions(playerId, targetId);
  if (!pair) return;
  const [p, q] = pair;
  const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2];
  if (dx * dx + dy * dy + dz * dz <= CLICK_RANGE * CLICK_RANGE) capture(playerId, targetId, Date.now());
}
export function collision(a, b) {
  if (!inGame()) return;
  const now = Date.now();
  if (!capture(a, b, now)) capture(b, a, now);
}
function proximity(now) {
  const seekers = [...players].filter(([, p]) => p.role === "seeker").map(([id]) => id);
  const hiders = [...players].filter(([, p]) => p.role === "hider").map(([id]) => id);
  for (const a of seekers) for (const b of hiders) {
    if (state !== "playing" || players.get(b)?.role !== "hider") continue;
    const pair = positions(a, b);
    if (!pair) continue;
    const [p, q] = pair;
    const dx = p[0] - q[0], dz = p[2] - q[2];
    if (dx * dx + dz * dz <= CONTACT_HORIZONTAL * CONTACT_HORIZONTAL && Math.abs(p[1] - q[1]) < CONTACT_VERTICAL) capture(a, b, now);
  }
}
export function join(id) {
  if (!inGame()) return;
  const now = Date.now();
  players.set(id, { role: "waiting", updraft: 0, snowdash: 0 });
  if (state === "playing") {
    setRole(id, "seeker", now);
    if (revealUntil > now) refreshReveal();
  } else {
    setNameTag(id, "waiting");
    if (players.size >= 2 && countdown === null) countdown = now + WAIT;
  }
  updateSidebar(now);
}
export function leave(id) {
  if (!inGame() || !players.has(id)) return;
  safe("réinitialisation nametag", () => api.setTargetedPlayerSettingForEveryone(id, "nameTagInfo", null, true));
  players.delete(id);
  const now = Date.now();
  if (state === "playing") {
    if (players.size < 2) { wait(now, true); return; }
    if (count("hider") === 0) { wait(now, true, "Seekers"); return; }
    if (count("seeker") === 0) {
      const candidates = [...players].filter(([, p]) => p.role === "hider").map(([pid]) => pid);
      const chosen = candidates[Math.floor(Math.random() * candidates.length)];
      setRole(chosen, "seeker", now);
      tp(chosen);
      if (count("hider") === 0) { wait(now, true); return; }
    }
    if (revealUntil > now) refreshReveal();
  } else if (players.size < 2) countdown = null;
  updateSidebar(now);
}
export function tick() {
  if (!inGame()) return;
  const now = Date.now();
  if (state === "waiting") {
    if (countdown !== null && now >= countdown) begin(now);
  } else {
    if (now >= endsAt) { wait(now, true, "Hiders"); return; }
    if (players.size < 2) { wait(now, true); return; }
    if (count("hider") === 0) { wait(now, true, "Seekers"); return; }
    proximity(now);
    if (state !== "playing") return;
    for (const [id, p] of players) {
      if (now >= p.updraft) { grant(id, "Updraft"); p.updraft = now + (p.role === "seeker" ? 15_000 : 30_000); }
      if (now >= p.snowdash) { grant(id, "Snowdash"); p.snowdash = now + (p.role === "seeker" ? 8_000 : 10_000); }
    }
    if (now >= nextReveal) {
      revealUntil = now + REVEAL_DURATION;
      nextReveal = now + REVEAL_INTERVAL;
      refreshReveal();
    } else if (revealUntil && now >= revealUntil) {
      clearArrows();
      revealUntil = 0;
    } else if (revealUntil && now >= nextSidebar) refreshReveal();
  }
  if (now >= nextSidebar) updateSidebar(now);
}
