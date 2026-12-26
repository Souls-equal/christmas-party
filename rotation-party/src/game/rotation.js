/* Central loop. The game modules run in a logical context only: all players
 * stay in the same actual Bloxd lobby and no matchmaking is performed. */
import { MINIGAMES, SPAWN } from "../config.js";
import { drawWinner } from "../core/vote.js";
import { currentVariation, selectGame } from "./portals.js";
import * as spectators from "./spectator.js";
import { C, text } from "./ui.js";

const WAIT = 30_000, ROULETTE_MS = 4000, SPIN_MS = 140, RESULT_MS = 800;
const CATEGORY = "game_vote", RANDOM = "random";
const colors = [C.ice, C.mint, C.gold, C.coral, C.bronze, C.ice, "#75BFFF", "#FF6B6B"];
const icons = ["Snowball", "Updraft", "Ice", "Green Present", "Yellow Present", "Snowdash", "White Kart", "Red Present"];
const options = MINIGAMES.map((game, i) => ({ id: game.id, title: game.title, color: colors[i], image: icons[i] }));
options.push({ id: RANDOM, title: "Random", color: C.silver, image: "Book" });
const byId = new Map(options.map(option => [option.id, option]));
const online = new Set(), voters = new Map(), registered = new Set(), lateSpectators = new Set();
const lobbyPending = new Set(), spectatorPositionPending = new Set();
const previousText = new Map(), reported = new Set();
let games = {}, phase = "intermission", deadline = null, result = null;
let lastFrame = -1, lastHud = 0, dirtyShop = true;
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
    api.configureShopCategoryForPlayer(id, CATEGORY, { customTitle: "Vote for the next game", redDot: open });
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
function startIntermission(now) {
  phase = "intermission"; deadline = online.size >= 2 ? now + WAIT : null;
  result = null; voters.clear(); lastFrame = -1; lastHud = 0; dirtyShop = true;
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
    const msg = deadline === null ? "Waiting for 2 players" : "Vote in the shop! Starts in " + Math.max(0, Math.ceil((deadline-now)/1000)) + "s (voting closes 4s before start)";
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
    if (online.size >= 2 && deadline === null) { deadline = Date.now() + WAIT; voters.clear(); }
  } else if (phase === "preparing") register(id);
  else if (phase === "playing") spectate(id);
  else {
    toLobby(id);
    if (result) { lastFrame = -1; if (deadline - Date.now() <= RESULT_MS) display(id, byId.get(result.winner)); }
  }
  lastHud = 0; publishHud(Date.now()); syncQuickPlay(Date.now());
}
export function leave(id) {
  voters.delete(id); online.delete(id); lobbyPending.delete(id); spectatorPositionPending.delete(id); dirtyShop = true;
  if (registered.has(id)) { safe("game leave", () => games[currentVariation()]?.leave(id)); registered.delete(id); }
  if (lateSpectators.has(id)) { spectators.leave(id); spectators.forget(id); lateSpectators.delete(id); }
  clearDisplay(id);
  if (phase === "intermission" && online.size < 2) { deadline = null; voters.clear(); lastFrame = -1; for (const player of online) clearDisplay(player); }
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
  if (phase === "intermission" || phase === "roulette") for (const id of lobbyPending) toLobby(id);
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
        if (game.quickPlayState().playing) phase = "playing";
      }
    }
  } else if (phase === "playing") {
    const game = games[currentVariation()];
    if (!game?.quickPlayState().playing) cleanup(now);
    else {
      for (const id of lateSpectators) spectate(id);
      safe("game tick", () => game.tick());
      if (!game.quickPlayState().playing) cleanup(now);
    }
  }
  publishHud(now); syncQuickPlay(now);
}
export function close() {
  for (const id of online) clearDisplay(id);
  if (phase === "playing" || phase === "preparing") cleanup(Date.now());
}
