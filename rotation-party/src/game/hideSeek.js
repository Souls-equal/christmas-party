import { ROTATION_ROUND_MS } from "../config.js";
/* Hide & Seek : une partie indépendante par lobby de variation.
 * API : bloxd.io/docs/api-reference, /callbacks, /client-options, /item-names.
 * Horloges en millisecondes, traitées par tick ; aucun timer natif. */
import { minigameById } from "../core/portals.js";
import { currentVariation } from "./portals.js";
import { createRound } from "./roundResults.js";
import { C, notice, text, title } from "./ui.js";

const GAME = minigameById("hide_seek");
const WAIT = 0;
const ROUND = ROTATION_ROUND_MS;
const REVEAL_INTERVAL = 60_000;
const REVEAL_DURATION = 4_000;
const CLICK_RANGE = 3;
const CAPTURE_RADIUS = 5;
const CAPTURE_BONUS = 10;
const FREEZE_MS = 10_000;
const ROLE_TEXT_MS = 4_000;
const MARKER_REFRESH_MS = 250;
const PREPARE_RETRY_MS = 1_000;
const players = new Map(); // id -> { role, updraft, snowdash }
const arrows = new Map(); // spectateur -> Set d'identifiants directionArrow
let round = null;
let state = "waiting";
let countdown = null;
let endsAt = 0;
let nextReveal = 0;
let revealUntil = 0;
let nextSidebar = 0;
let nextMarkers = 0;
let captureEnabledAt = 0;
let nextPrepare = 0;
let reported = "";

export function quickPlayState() { return { playing: state === "playing", count: players.size }; }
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
function saveOption(id, option) {
  return safe("getClientOption", () => api.getClientOption(id, option));
}
function restoreOption(id, option, value) {
  if (value === null || value === undefined) {
    safe("reset " + option, () => api.setClientOptionToDefault(id, option));
  } else safe("restore " + option, () => api.setClientOption(id, option, value));
}
function showRole(id, role, now) {
  const p = players.get(id);
  p.previousText = saveOption(id, "middleTextUpper");
  p.textUntil = now + ROLE_TEXT_MS;
  const roleText = [text(role === "seeker" ? "Seeker" : "Hider", role === "seeker" ? C.seeker : C.hider, true)];
  safe("rôle", () => api.setClientOption(id, "middleTextUpper", roleText));
}
function clearRoleText(id, p) {
  if (!p.textUntil) return;
  restoreOption(id, "middleTextUpper", p.previousText);
  p.textUntil = 0;
}
function freeze(id, now) {
  const p = players.get(id);
  p.freeze = { until: now + FREEZE_MS, speed: saveOption(id, "speedMultiplier"), jump: saveOption(id, "jumpAmount") };
  safe("immobilisation", () => api.setClientOption(id, "speedMultiplier", 0));
  safe("saut", () => api.setClientOption(id, "jumpAmount", 0));
  safe("cécité", () => api.applyEffect(id, "Blindness", FREEZE_MS, {}));
}
function unfreeze(id, p, early) {
  if (!p.freeze) return;
  restoreOption(id, "speedMultiplier", p.freeze.speed);
  restoreOption(id, "jumpAmount", p.freeze.jump);
  if (early) safe("fin cécité", () => api.removeEffect(id, "Blindness"));
  p.freeze = null;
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
    const panel = title("HIDE & SEEK", "Frozen");
    if (state === "playing") {
      panel.push(text("Role: ", C.muted), text(player.role === "seeker" ? "Seeker" : "Hider", player.role === "seeker" ? C.seeker : C.hider, true),
        text("\nHiders left: ", C.muted), text(count("hider"), C.mint, true),
        text("\nTime left: ", C.muted), text(timer, C.gold, true));
    } else {
      panel.push(text("Role: ", C.muted), text("Waiting", C.ice, true), text("\n", C.snow));
      if (countdown === null) panel.push(text("Waiting for 2 players", C.muted));
      else panel.push(text("Starts in: ", C.muted), text(Math.max(0, Math.ceil((countdown - now) / 1000)) + "s", C.gold, true));
    }
    safe("sidebar", () => api.setClientOption(id, "RightInfoText", panel));
  }
  nextSidebar = now + 1_000;
}
function begin(now) {
  const ids = [...players.keys()];
  if (ids.length < 2 || now < nextPrepare) return;
  nextPrepare = now + PREPARE_RETRY_MS;
  // Do not start or assign roles until every player's inventory is clean.
  // If any clear fails, repeat the whole preparation so nobody retains a
  // previous round's abilities, even if inventory changed during the retry.
  const prepared = safe("clear round inventories", () => {
    for (const id of ids) api.clearInventory(id);
    return true;
  });
  if (!prepared) return;
  const chosen = ids[Math.floor(Math.random() * ids.length)];
  round = createRound(ids);
  round.reserveLast(chosen);
  state = "playing";
  countdown = null;
  endsAt = now + ROUND;
  nextReveal = now + REVEAL_INTERVAL;
  revealUntil = 0;
  captureEnabledAt = now + FREEZE_MS;
  for (const id of ids) {
    const role = id === chosen ? "seeker" : "hider";
    setRole(id, role, now);
    tp(id);
    showRole(id, role, now);
  }
  freeze(chosen, now);
  refreshMarkers(now);
  updateSidebar(now);
}
function wait(now, movePlayers, winner = null) {
  if (winner) for (const id of players.keys()) safe("result", () => api.sendMessage(id, notice("fa-solid fa-trophy", "ROUND OVER", winner + " win!", C.gold)));
  if (state === "playing") round?.finish(players.keys());
  round = null;
  clearArrows();
  state = "waiting";
  revealUntil = 0;
  countdown = players.size >= 2 ? now + WAIT : null;
  for (const [id, p] of players) {
    clearRoleText(id, p);
    unfreeze(id, p, now < (p.freeze?.until || 0));
    p.role = "waiting";
    setNameTag(id, "waiting");
    if (movePlayers) tp(id);
  }
  updateSidebar(now);
}
// A surviving Hider farther from their nearest Seeker ranks higher.
function finishHiders(now) {
  const hiders = [...players].filter(([,p]) => p.role === "hider").map(([id]) => id);
  const seekers = [...players].filter(([,p]) => p.role === "seeker").map(([id]) => id);
  const metrics = new Map();
  const valid = pos => Array.isArray(pos) && pos.length >= 3 && pos.slice(0,3).every(Number.isFinite);
  const seekerPositions = seekers.map(id => safe("ranking seeker position", () => api.getPosition(id)));
  if (seekerPositions.length && seekerPositions.every(valid)) for (const id of hiders) {
    const pos = safe("ranking hider position", () => api.getPosition(id));
    if (valid(pos)) metrics.set(id, [Math.min(...seekerPositions.map(other => (pos[0]-other[0])**2 + (pos[1]-other[1])**2 + (pos[2]-other[2])**2))]);
  }
  round?.rankByMetrics(hiders, metrics);
  wait(now, true, "Hiders");
}
/* Un marqueur permanent par Seeker pour les Hiders, et des marqueurs
 * temporaires des Hiders pour les Seekers pendant une révélation. */
function refreshMarkers(now) {
  const wanted = new Map();
  for (const [viewer, player] of players) {
    const targets = new Map();
    for (const [target, other] of players) {
      const permanent = player.role === "hider" && other.role === "seeker";
      const reveal = player.role === "seeker" && other.role === "hider" && now < revealUntil;
      if (!permanent && !reveal) continue;
      const pos = safe("position", () => api.getPosition(target));
      if (Array.isArray(pos)) targets.set("hide-seek-" + (permanent ? "seeker-" : "hider-") + String(target), pos);
    }
    wanted.set(viewer, targets);
  }
  for (const [viewer, ids] of arrows) for (const id of ids) {
    if (!wanted.get(viewer)?.has(id)) safe("clearDirectionArrow", () => api.clearDirectionArrow(viewer, id));
  }
  arrows.clear();
  for (const [viewer, targets] of wanted) for (const [id, pos] of targets) {
    safe("setDirectionArrow", () => api.setDirectionArrow(viewer, id, pos, null, false, { color: id.startsWith("hide-seek-seeker-") ? C.seeker : C.hider }));
    if (!arrows.has(viewer)) arrows.set(viewer, new Set());
    arrows.get(viewer).add(id);
  }
  nextMarkers = now + MARKER_REFRESH_MS;
}
function grant(id, name) {
  const display = name === "Updraft" ? "Frosty Leap" : "Snow Dash";
  const description = name === "Updraft" ? "Launch yourself into the air." : "Dash forward in a burst of snow.";
  safe("giveItem", () => api.giveItem(id, name, 1, { customDisplayName: display, customDescription: description }));
}
function capture(seeker, hider, now) {
  if (state !== "playing" || players.get(seeker)?.role !== "seeker" || players.get(hider)?.role !== "hider") return false;
  if (now >= endsAt) { finishHiders(now); return false; }
  if (now < captureEnabledAt) return false;
  round?.eliminate([hider]);
  setRole(hider, "seeker", now);
  const status = round?.bonus(seeker, CAPTURE_BONUS);
  const reward = status === "deferred" ? "+10 points at the end of the round!"
    : status === "paid" ? "+10 points for finding a Hider!"
    : status === "pending" ? "10 points pending — rejoin this lobby to claim them."
    : "Capture points could not be saved.";
  safe("capture reward", () => api.sendMessage(seeker, notice("fa-solid fa-star", "HIDER FOUND", reward, status === "paid" || status === "deferred" ? C.mint : C.coral)));
  safe("capture notice", () => api.sendMessage(hider, notice("fa-solid fa-crosshairs", "FOUND", "You are now a Seeker!", C.coral)));
  tp(hider);
  if (count("hider") === 0) wait(now, true, "Seekers");
  else {
    refreshMarkers(now);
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
  if (now < captureEnabledAt) return;
  const seekers = [...players].filter(([, p]) => p.role === "seeker").map(([id]) => id);
  const hiders = [...players].filter(([, p]) => p.role === "hider").map(([id]) => id);
  for (const a of seekers) for (const b of hiders) {
    if (state !== "playing" || players.get(b)?.role !== "hider") continue;
    const pair = positions(a, b);
    if (!pair) continue;
    const [p, q] = pair;
    const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2];
    if (dx * dx + dy * dy + dz * dz <= CAPTURE_RADIUS * CAPTURE_RADIUS) capture(a, b, now);
  }
}
export function join(id) {
  if (!inGame()) return;
  const now = Date.now();
  players.set(id, { role: "waiting", updraft: 0, snowdash: 0 });
  if (state === "playing") {
    round?.attach(id);
    setRole(id, "seeker", now);
    refreshMarkers(now);
  } else {
    setNameTag(id, "waiting");
    if (players.size >= 2 && countdown === null) countdown = now + WAIT;
  }
  updateSidebar(now);
}
export function leave(id) {
  if (!inGame() || !players.has(id)) return;
  const now = Date.now();
  const player = players.get(id);
  if (state === "playing") {
    if (player.role === "hider") round?.eliminate([id]);
    round?.settle(id);
    round?.detach(id);
  }
  clearRoleText(id, player);
  unfreeze(id, player, now < (player.freeze?.until || 0));
  safe("réinitialisation nametag", () => api.setTargetedPlayerSettingForEveryone(id, "nameTagInfo", null, true));
  players.delete(id);
  if (state === "playing") {
    if (players.size < 2) { wait(now, true); return; }
    if (count("hider") === 0) { wait(now, true, "Seekers"); return; }
    if (count("seeker") === 0) {
      const candidates = [...players].filter(([, p]) => p.role === "hider").map(([pid]) => pid);
      const chosen = candidates[Math.floor(Math.random() * candidates.length)];
      round?.eliminate([chosen]);
      setRole(chosen, "seeker", now);
      tp(chosen);
      if (count("hider") === 0) { wait(now, true); return; }
    }
    refreshMarkers(now);
  } else if (players.size < 2) countdown = null;
  updateSidebar(now);
}
export function tick() {
  if (!inGame()) return;
  const now = Date.now();
  for (const [id, p] of players) {
    if (p.textUntil && now >= p.textUntil) clearRoleText(id, p);
    if (p.freeze && now >= p.freeze.until) unfreeze(id, p, false);
  }
  if (state === "waiting") {
    if (countdown !== null && now >= countdown) begin(now);
  } else {
    if (now >= endsAt) { finishHiders(now); return; }
    if (players.size < 2) { wait(now, true); return; }
    if (count("hider") === 0) { wait(now, true, "Seekers"); return; }
    proximity(now);
    if (state !== "playing") return;
    for (const [id, p] of players) {
      if (p.role !== "seeker") continue;
      if (now >= p.updraft) { grant(id, "Updraft"); p.updraft = now + (p.role === "seeker" ? 15_000 : 30_000); }
      if (now >= p.snowdash) { grant(id, "Snowdash"); p.snowdash = now + (p.role === "seeker" ? 8_000 : 10_000); }
    }
    if (now >= nextReveal) {
      revealUntil = now + REVEAL_DURATION;
      nextReveal = now + REVEAL_INTERVAL;
      for (const [id, p] of players) if (p.role === "hider") {
        safe("alerte révélation", () => api.sendMessage(id, notice("fa-solid fa-eye", "REVEALED", "Seekers can see your position for 4 seconds!", C.coral)));
      }
      refreshMarkers(now);
    } else if (revealUntil && now >= revealUntil) {
      revealUntil = 0;
      refreshMarkers(now);
    } else if (now >= nextMarkers) refreshMarkers(now);
  }
  if (now >= nextSidebar) updateSidebar(now);
}

// Ignore the deliberately frozen Seeker until the game releases them.
export function forfeitAfk(id) { round?.forfeit(id); }
export function afkParticipant(id) { const p = players.get(id); return inGame() && state === "playing" && !!p && (p.role === "hider" || p.role === "seeker"); }
export function finishTimed() { if (inGame() && state === "playing") finishHiders(Date.now()); }
export function afkEligible(id) { const p = players.get(id); return inGame() && state === "playing" && !!p && (p.role === "hider" || p.role === "seeker") && !p.freeze; }
export function cancelAfk() { if (!inGame() || state !== "playing") return false; round?.cancel(players.keys()); wait(Date.now(), true); return true; }
