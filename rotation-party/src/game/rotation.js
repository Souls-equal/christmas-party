/* Central loop. The game modules run in a logical context only: all players
 * stay in the same actual Bloxd lobby and no matchmaking is performed. */
import { MINIGAMES, SPAWN, ROTATION_ROUND_MS } from "../config.js";
import { drawWinner } from "../core/vote.js";
import { currentVariation, selectGame } from "./portals.js";
import * as spectators from "./spectator.js";
import { C, text } from "./ui.js";

const WAIT = 30_000, ROULETTE_MS = 4000, SPIN_MS = 140, RESULT_MS = 800;
const AFK_MS = 60_000, AFK_WARN_MS = 50_000, AFK_DISTANCE = 0.1, KICK_RETRY_MS = 5000;
const CATEGORY = "game_vote", RANDOM = "random";
const colors = [C.ice, C.mint, C.gold, C.coral, C.bronze, C.ice, "#75BFFF", "#FF6B6B"];
const icons = ["Snowball", "Updraft", "Ice", "Green Present", "Yellow Present", "Snowdash", "White Kart", "Red Present"];
const options = MINIGAMES.map((game, i) => ({ id: game.id, title: game.title, color: colors[i], image: icons[i] }));
options.push({ id: RANDOM, title: "Random", color: C.silver, image: "Book" });
const byId = new Map(options.map(option => [option.id, option]));
const online = new Set(), voters = new Map(), registered = new Set(), lateSpectators = new Set();
const lobbyPending = new Set(), spectatorPositionPending = new Set();
const previousText = new Map(), reported = new Set();
const afk = new Map(), pendingKicks = new Map();
let games = {}, phase = "intermission", deadline = null, result = null;
let lastFrame = -1, lastHud = 0, dirtyShop = true, roundEndsAt = 0;
let appliedLimit = "", nextLimitRetry = 0;
function syncQuickPlay(now) {
  // As in Christmas Party, close Quick Play during a round, without kicking
  // anyone. Direct/friend joins can still arrive and spectate, up to 20.
  const soft = phase === "playing" ? Math.min(20, online.size) : 18;
  const desired = soft + ":20";
  if (desired === appliedLimit || now < nextLimitRetry) return;
  try { api.setMaxPlayers(soft, 20); appliedLimit = desired; nextLimitRetry = 0; }
  catch (error) { appliedLimit = ""; nextLimitRetry = now + 1000; log("quick play", error); }
}
function log(key, error) { if (reported.has(key)) return; reported.add(key); try { api.log("[Rotation] " + key + ": " + (error?.message || String(error))); } catch (_) {} }
function safe(key, fn) { try { return fn(); } catch (error) { log(key, error); return null; } }
function say(id, msg) { safe("message", () => api.sendMessage(id, msg)); }
function toLobby(id) {
  lobbyPending.add(id);
  try {
    if (!spectators.leave(id)) return false;
    api.clearInventory(id);
    api.setPlayerGamemode(id, "peacefuladventure");
    if (api.getPlayerGamemode(id) !== "peacefuladventure") throw new Error("lobby mode did not change");
    api.setPosition(id, ...SPAWN.spawn); api.setVelocity(id, 0, 0, 0);
    spectators.forget(id); lobbyPending.delete(id); return true;
  } catch (error) { log("return to lobby", error); return false; }
}
function display(id, option) {
  if (!previousText.has(id)) {
    try { previousText.set(id, { known: true, value: api.getClientOption(id, "middleTextUpper") }); }
    catch (error) { log("read middle text", error); return; }
  }
  safe("middle text", () => api.setClientOption(id, "middleTextUpper", [text(option.title, option.color, true)]));
}
function clearDisplay(id) {
  const previous = previousText.get(id); if (!previous) return;
  try {
    if (previous.known && previous.value !== undefined && previous.value !== null) api.setClientOption(id, "middleTextUpper", previous.value);
    else api.setClientOptionToDefault(id, "middleTextUpper");
    previousText.delete(id);
  } catch (error) { log("restore middle text", error); }
}
function show(option) { for (const id of online) display(id, option); }
function shop(id) {
  const open = phase === "intermission" && deadline !== null && Date.now() < deadline - ROULETTE_MS;
  const counts = new Map(options.map(option => [option.id, 0]));
  for (const value of voters.values()) counts.set(value, (counts.get(value) || 0) + 1);
  try {
    api.configureShopCategoryForPlayer(id, CATEGORY, { customTitle: "Vote", redDot: open });
    for (const [i, option] of options.entries()) {
      const selected = voters.get(id) === option.id;
      const item = { image: option.image, cost: 0, canBuy: open, sortPriority: 1000-i,
        customTitle: [text(option.title, option.color, true)],
        description: [text(counts.get(option.id) + " vote(s)\n", C.ice), text(option.id === RANDOM ? "If chosen, every game has an equal chance." : "One vote = one ticket. You may change your vote.", C.snow)],
        buyButtonText: [text(selected ? "Your vote" : (open ? "Vote" : "Voting closed"), selected ? C.mint : C.gold, true)], redDot: false };
      try { api.createShopItemForPlayer(id, CATEGORY, option.id, { ...item }); }
      catch (error) { log("shop image " + option.id, error); api.createShopItemForPlayer(id, CATEGORY, option.id, { ...item, image: "Book" }); }
    }
    return true;
  } catch (error) { log("shop", error); return false; }
}
function refreshShops() { let ok = true; for (const id of online) if (!shop(id)) ok = false; dirtyShop = !ok; }
// Compare with the position at the start of each idle interval. Tiny physics
// jitter is ignored; the position of a mounted kart is used for Snow Race.
function sampleAfk(game, now) {
  const inactive = [];
  for (const id of registered) {
    let eligible, pos;
    try {
      eligible = game.afkEligible(id);
      if (eligible) pos = game.afkPosition ? game.afkPosition(id) : api.getPosition(id);
    } catch (error) { log("AFK position", error); afk.delete(id); continue; }
    if (!eligible || !Array.isArray(pos) || pos.length < 3 || !pos.slice(0, 3).every(Number.isFinite)) { afk.delete(id); continue; }
    const record = afk.get(id);
    if (!record || (pos[0]-record.pos[0])**2 + (pos[1]-record.pos[1])**2 + (pos[2]-record.pos[2])**2 >= AFK_DISTANCE**2) {
      afk.set(id, { pos: pos.slice(0,3), since: now, warned: false }); continue;
    }
    if (now - record.since >= AFK_MS) inactive.push(id);
    else if (!record.warned && now - record.since >= AFK_WARN_MS) {
      record.warned = true; say(id, "Move now! You will be kicked for inactivity in " + Math.ceil((AFK_MS - (now - record.since)) / 1000) + "s.");
    }
  }
  return inactive;
}
function resumeAfterKicks(now) {
  if (phase === "intermission" && pendingKicks.size === 0 && deadline === null && online.size >= 2) {
    deadline = now + WAIT; voters.clear(); dirtyShop = true; lastHud = 0;
  }
}
function attemptKick(id, now) {
  if (!online.has(id)) { pendingKicks.delete(id); return; }
  // A successful call does not guarantee removal (owners/co-owners are
  // protected by Bloxd). Wait for onPlayerLeave before allowing another game.
  pendingKicks.set(id, now + KICK_RETRY_MS);
  try { api.kickPlayer(id, "Kicked for being inactive for 60 seconds during a round."); }
  catch (error) { log("AFK kick", error); }
}
function cancelForAfk(game, ids, now) {
  try {
    if (game.cancelAfk() !== true) return false;
  } catch (error) { log("AFK cancellation", error); return false; }
  for (const id of lateSpectators) say(id, "Round canceled due to inactivity. No points or wins were awarded.");
  cleanup(now);
  for (const id of ids) if (online.has(id)) pendingKicks.set(id, now);
  if (pendingKicks.size) { deadline = null; voters.clear(); dirtyShop = true; lastHud = 0; }
  for (const id of ids) attemptKick(id, now);
  resumeAfterKicks(now);
  return true;
}
function handleAfk(game, ids, now) {
  // Count active participants, including temporarily frozen or respawning
  // players, but never spectators. Process simultaneous detections together.
  const activeCount = [...registered].filter(id => game.afkParticipant(id)).length;
  if (activeCount - ids.length < 2) { cancelForAfk(game, ids, now); return; }
  for (const id of ids) if (online.has(id)) pendingKicks.set(id, now);
  // A single removal can itself finish a mode (e.g. the last hider leaves).
  // Mark the entire batch before that happens, so no simultaneous AFK earns.
  for (const id of ids) safe("AFK forfeit", () => game.forfeitAfk(id));
  for (const id of ids) {
    if (!registered.has(id)) continue;
    // Remove the player from game logic even if Bloxd rejects the kick.
    try { game.leave(id); }
    catch (error) { log("AFK game leave", error); continue; }
    registered.delete(id); afk.delete(id);
    if (online.has(id) && game.quickPlayState().playing) spectate(id);
  }
  for (const id of ids) attemptKick(id, now);
  if (!game.quickPlayState().playing) cleanup(now);
}
function startIntermission(now) {
  phase = "intermission"; deadline = !pendingKicks.size && online.size >= 2 ? now + WAIT : null; roundEndsAt = 0;
  result = null; voters.clear(); afk.clear(); lastFrame = -1; lastHud = 0; dirtyShop = true;
  selectGame(null);
  for (const id of online) { clearDisplay(id); toLobby(id); }
}
function register(id) {
  if (registered.has(id)) return;
  const game = games[currentVariation()]; if (!game) return;
  try { game.join(id); registered.add(id); }
  catch (error) { log("game join", error); }
}
function spectate(id) {
  if (!lateSpectators.has(id)) {
    lateSpectators.add(id); spectatorPositionPending.add(id);
    say(id, "Round in progress. You will join the next game.");
  }
  const config = MINIGAMES.find(game => game.id === currentVariation());
  const pos = config?.spawn || [33, 4, 19]; // Gift Factory's first spawn.
  if (spectatorPositionPending.has(id)) try {
    api.setPosition(id, ...pos); api.setVelocity(id, 0, 0, 0); spectatorPositionPending.delete(id);
  } catch (error) { log("spectator position", error); }
  spectators.enter(id, pos, "peacefuladventure");
  spectators.confine(id);
}
function cleanup(now) {
  const game = games[currentVariation()];
  for (const id of registered) safe("game leave", () => game?.leave(id));
  registered.clear();
  safe("game close", () => game?.close?.());
  for (const id of lateSpectators) { spectators.leave(id); spectators.forget(id); }
  lateSpectators.clear(); spectatorPositionPending.clear();
  startIntermission(now);
}
function prepare(now) {
  phase = "preparing";
  for (const id of online) clearDisplay(id);
  selectGame(result.winner); dirtyShop = true;
  for (const id of online) register(id);
}
function publishHud(now) {
  if (now < lastHud) return;
  lastHud = now + 1000;
  if (phase === "intermission") for (const id of online) {
    const msg = pendingKicks.size ? "Waiting for inactive players to leave." : deadline === null ? "Waiting for 2 players" : "Starts in: " + Math.max(0, Math.ceil((deadline-now)/1000)) + "s\nVote in the shop!\nVoting closes 4s before start.";
    safe("intermission sidebar", () => api.setClientOption(id, "RightInfoText", [text("CHRISTMAS PARTY\n", C.gold, true), text(msg, C.ice)]));
  }
  if (dirtyShop) refreshShops();
}
export function init(registry) { games = registry; }
export function join(id) {
  if (online.has(id)) return;
  online.add(id); dirtyShop = true;
  if (phase === "intermission") {
    toLobby(id);
    if (online.size >= 2 && deadline === null && !pendingKicks.size) { deadline = Date.now() + WAIT; voters.clear(); }
  } else if (phase === "preparing") register(id);
  else if (phase === "playing") spectate(id);
  else {
    toLobby(id);
    if (result) { lastFrame = -1; if (deadline - Date.now() <= RESULT_MS) display(id, byId.get(result.winner)); }
  }
  lastHud = 0; publishHud(Date.now()); syncQuickPlay(Date.now());
}
export function leave(id) {
  voters.delete(id); online.delete(id); lobbyPending.delete(id); spectatorPositionPending.delete(id); afk.delete(id); pendingKicks.delete(id); dirtyShop = true;
  if (registered.has(id)) { safe("game leave", () => games[currentVariation()]?.leave(id)); registered.delete(id); }
  if (lateSpectators.has(id)) { spectators.leave(id); spectators.forget(id); lateSpectators.delete(id); }
  clearDisplay(id);
  if (phase === "intermission" && online.size < 2) { deadline = null; voters.clear(); lastFrame = -1; for (const player of online) clearDisplay(player); }
  resumeAfterKicks(Date.now());
  syncQuickPlay(Date.now());
}
export function vote(id, category, choice) {
  if (category !== CATEGORY || !online.has(id) || !byId.has(choice)) return false;
  if (phase !== "intermission" || deadline === null || Date.now() >= deadline - ROULETTE_MS) { say(id, "Voting is closed."); return false; }
  voters.set(id, choice); dirtyShop = true; say(id, "Your vote: " + byId.get(choice).title); return true;
}
export function shopOpened(id) { if (online.has(id)) shop(id); }
export function state() { return { phase, deadline, game: currentVariation(), players: online.size, voters: voters.size, result }; }
export function returnToLobby(id) {
  if (!online.has(id)) return false;
  if (phase !== "intermission" && phase !== "roulette") { say(id, "You can return to the lobby after the round."); return false; }
  return toLobby(id);
}
export function tick() {
  const now = Date.now();
  for (const [id, retryAt] of pendingKicks) if (now >= retryAt) attemptKick(id, now);
  if (phase === "intermission" || phase === "roulette") {
    for (const id of lobbyPending) toLobby(id);
    resumeAfterKicks(now);
  }
  if (phase === "intermission" && deadline !== null && now >= deadline - ROULETTE_MS) {
    result = drawWinner(MINIGAMES.map(game => game.id), voters);
    phase = "roulette"; lastFrame = -1; dirtyShop = true;
  }
  if (phase === "roulette") {
    const remaining = deadline - now;
    if (remaining <= 0) {
      if (online.size < 2) startIntermission(now); else if (!lobbyPending.size) prepare(now);
    } else {
      const frame = Math.floor((ROULETTE_MS - remaining) / SPIN_MS);
      let selected;
      if (remaining <= RESULT_MS) selected = byId.get(result.winner);
      else if (result.drawn === RANDOM && remaining <= 3200 && remaining > 2400) selected = byId.get(RANDOM);
      else if (result.drawn === RANDOM && remaining <= 2400) selected = options[frame % MINIGAMES.length];
      else selected = options[frame % options.length];
      const key = selected.id + ":" + frame;
      if (key !== lastFrame) { lastFrame = key; show(selected); }
    }
  } else if (phase === "preparing") {
    if (online.size < 2) cleanup(now);
    else {
      for (const id of online) register(id);
      const game = games[currentVariation()];
      if (game && registered.size === online.size) {
        safe("game tick", () => game.tick());
        if (game.quickPlayState().playing) { phase = "playing"; roundEndsAt = now + ROTATION_ROUND_MS; afk.clear(); sampleAfk(game, now); }
      }
    }
  } else if (phase === "playing") {
    const game = games[currentVariation()];
    if (!game?.quickPlayState().playing) cleanup(now);
    else {
      const inactive = sampleAfk(game, now);
      if (inactive.length) handleAfk(game, inactive, now);
      if (phase === "playing" && game.quickPlayState().playing) {
        for (const id of lateSpectators) spectate(id);
        if (now >= roundEndsAt) safe("round time limit", () => game.finishTimed());
        else safe("game tick", () => game.tick());
        if (!game.quickPlayState().playing) cleanup(now);
      }
    }
  }
  publishHud(now); syncQuickPlay(now);
}
export function close() {
  for (const id of online) clearDisplay(id);
  if (phase === "playing" || phase === "preparing") cleanup(Date.now());
}
