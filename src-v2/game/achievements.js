/* Per-player achievements. Shop tiles are informational: no purchase/reward.
 * Wins are counted only for a unique first place in a completed round. */
import { MINIGAMES, PLAYER_SCORE_KEY } from "../config.js";
import { normalizeScore } from "../core/leaderboard.js";
import { C, text } from "./ui.js";

const CATEGORY = "achievements", PLAYER_KEY = "cp.achievements", PENDING_KEY = "cp.pendingWins";
const RETRY = 1000, GAME_IDS = new Set(MINIGAMES.map(game => game.id));
// Bloxd item/block names, chosen to match each challenge. Snow is the
// official name of the snow block; present names match the existing games.
const GAME_IMAGES = {
  snowball_fight: "Snowball", christmas_parkour: "Updraft", ice_floor: "Ice",
  gift_rain: "Green Present", gift_factory: "Yellow Present", hide_seek: "Snowdash",
  snow_race: "White Kart", present_panic: "Red Present",
};
const online = new Map(), memoryPending = new Map(), reported = new Set();

function report(label, error) {
  const message = label + ": " + (error?.message || String(error));
  if (reported.has(message)) return;
  reported.add(message);
  try { api.log("[Achievements] " + message); } catch (_) {}
}
function number(value) { return Math.min(Number.MAX_SAFE_INTEGER, normalizeScore(value)); }
function identity(id) {
  try {
    const dbId = api.getPlayerDbId(id);
    if (dbId !== null && dbId !== undefined && String(dbId) !== "") return String(dbId);
  } catch (_) {}
  try { return "name:" + String(api.getEntityName(id) || ""); }
  catch (_) { return "name:"; }
}
function readProgress(id) {
  const raw = api.getPlayerDbValue(id, PLAYER_KEY);
  if (raw === null || raw === undefined || raw === "") return { wins: {}, bestScore: 0 };
  const data = JSON.parse(raw);
  if (!data || typeof data !== "object" || Array.isArray(data) || !data.wins || typeof data.wins !== "object" || Array.isArray(data.wins)) throw new Error("Invalid achievement data");
  return data;
}
function writeProgress(id, data) { api.setPlayerDbValue(id, PLAYER_KEY, JSON.stringify(data)); }
function markDirty(id) { const p = online.get(id); if (p) p.dirty = true; }

// Keep achieved score tiers even if the personal score is later reduced.
export function noteScore(id, score) {
  try {
    const data = readProgress(id), best = number(data.bestScore), current = number(score);
    if (current > best) { data.bestScore = current; writeProgress(id, data); }
    markDirty(id);
  } catch (error) { report("score", error); markDirty(id); }
}
function applyWins(id, counts) {
  try {
    const data = readProgress(id);
    for (const [game, amount] of Object.entries(counts)) if (GAME_IDS.has(game)) data.wins[game] = number(number(data.wins[game]) + number(amount));
    writeProgress(id, data); markDirty(id); return true;
  } catch (error) { report("save wins", error); return false; }
}
function readPending() {
  const raw = api.getLobbyDbValue(PENDING_KEY);
  if (raw === null || raw === undefined || raw === "") return Object.create(null);
  const value = JSON.parse(raw);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid pending wins");
  return Object.assign(Object.create(null), value);
}
function addPending(key, counts) {
  try {
    const data = readPending(), old = data[key] && typeof data[key] === "object" ? data[key] : {};
    for (const [game, amount] of Object.entries(counts)) if (GAME_IDS.has(game)) old[game] = number(number(old[game]) + number(amount));
    data[key] = old;
    api.setLobbyDbValue(PENDING_KEY, JSON.stringify(data)); return true;
  } catch (error) { report("queue wins", error); return false; }
}
function flushMemory() {
  for (const [key, counts] of memoryPending) if (addPending(key, counts)) memoryPending.delete(key);
}
function claimPending(id) {
  try {
    const key = identity(id), data = readPending(), counts = data[key];
    if (!counts || typeof counts !== "object" || Array.isArray(counts)) return !memoryPending.has(key);
    // Clear first to avoid duplicate credits on rejoin; restore on failure.
    delete data[key]; api.setLobbyDbValue(PENDING_KEY, JSON.stringify(data));
    if (!applyWins(id, counts)) {
      if (!addPending(key, counts)) {
        const old = memoryPending.get(key) || {};
        for (const [game, amount] of Object.entries(counts)) if (GAME_IDS.has(game)) old[game] = number(number(old[game]) + number(amount));
        memoryPending.set(key, old);
      }
      return false;
    }
    return !memoryPending.has(key);
  } catch (error) { report("recover wins", error); return false; }
}
/** Records once per completed round. Offline or failed writes are queued here. */
export function recordWin(record, game) {
  if (!GAME_IDS.has(game) || !record || !record.key || record.key === "name:") return;
  const counts = { [game]: 1 };
  try {
    if (record.id !== null && identity(record.id) === record.key && applyWins(record.id, counts)) return;
  } catch (error) { report("winner identity", error); }
  if (!addPending(record.key, counts)) {
    const old = memoryPending.get(record.key) || {};
    old[game] = number(number(old[game]) + 1); memoryPending.set(record.key, old);
  }
  const p = online.get(record.id); if (p) p.pending = true;
}
function thresholds(base) { const second = base * base; return [base, second, second * second]; }
function refresh(id) {
  try {
    const data = readProgress(id), score = number(api.getPlayerDbValue(id, PLAYER_SCORE_KEY));
    if (score > number(data.bestScore)) { data.bestScore = score; writeProgress(id, data); }
    const wins = data.wins, totalWins = MINIGAMES.reduce((sum, game) => Math.min(Number.MAX_SAFE_INTEGER, sum + number(wins[game.id])), 0);
    const challenges = [
      { key: "total", title: "Total wins", image: "Snow", progress: totalWins, targets: thresholds(5) },
      ...MINIGAMES.map(game => ({ key: game.id, title: game.title + " wins", image: GAME_IMAGES[game.id] || "Snow", progress: number(wins[game.id]), targets: thresholds(3) })),
      { key: "score", title: "Score", image: "Book", progress: number(data.bestScore), targets: thresholds(10) },
    ];
    let order = 0;
    for (const challenge of challenges) for (let tier = 0; tier < challenge.targets.length; tier++) {
      const target = challenge.targets[tier], done = challenge.progress >= target;
      const key = challenge.key + "-" + (tier + 1);
      const tierColor = [C.bronze, C.silver, C.gold][tier];
      const status = done ? "Completed" : "In progress", statusColor = done ? C.mint : C.gold;
      const item = {
        image: challenge.image,
        customTitle: [text(challenge.title, C.snow, true), text(" - Tier " + (tier + 1), tierColor, true)],
        description: [
          text(Math.min(challenge.progress, target) + " / ", done ? C.mint : C.ice, true),
          text(target, C.snow, true), text("\n", C.snow), text(status, statusColor, true),
        ],
        buyButtonText: [text(status, statusColor, true)], canBuy: false, redDot: false,
        sortPriority: 1000 - order++,
      };
      try { api.createShopItemForPlayer(id, CATEGORY, key, { ...item }); }
      catch (error) {
        // An unavailable seasonal icon must not hide this or later challenges.
        report("shop image " + challenge.image, error);
        api.createShopItemForPlayer(id, CATEGORY, key, { ...item, image: "Book" });
      }
    }
    api.configureShopCategoryForPlayer(id, CATEGORY, { customTitle: "Achievements", redDot: false });
    return true;
  } catch (error) { report("shop", error); return false; }
}
export function join(id) {
  online.set(id, { open: false, dirty: true, initialized: false, pending: false, next: 0 });
  const p = online.get(id);
  p.pending = !claimPending(id);
  p.initialized = refresh(id); p.dirty = !p.initialized; p.next = Date.now() + RETRY;
}
export function leave(id) { online.delete(id); }
export function shopToggle(id, isOpen) {
  const p = online.get(id); if (!p) return;
  p.open = Boolean(isOpen);
  if (p.open) { flushMemory(); p.pending = !claimPending(id); p.initialized = refresh(id); p.dirty = !p.initialized; p.next = Date.now() + RETRY; }
}
let nextRetry = 0;
export function tick() {
  if (Date.now() < nextRetry) return;
  nextRetry = Date.now() + RETRY;
  flushMemory();
  for (const [id, p] of online) {
    if (p.pending) p.pending = !claimPending(id);
    if (p.dirty && (p.open || !p.initialized) && Date.now() >= p.next) {
      p.initialized = refresh(id); p.dirty = !p.initialized; p.next = Date.now() + RETRY;
    }
  }
}
