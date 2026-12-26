import { currentVariation } from "./portals.js";
/* Round placements are fixed as players finish, so departing players can be
 * credited while their PlayerId is still available. Ties split the occupied
 * places' points evenly (always an integer with the 10-point scale). */
import { noteScore, recordWin } from "./achievements.js";
import { PLAYER_SCORE_KEY } from "../config.js";
import { normalizeScore } from "../core/leaderboard.js";
import { playerKey, playerName, syncPlayer } from "./virus.js";
import { C, icon, text } from "./ui.js";

const PENDING_KEY = "cp.pendingScores";
let reported = false;
function report(error) {
  if (reported) return;
  reported = true;
  try { api.log("[Round results] " + (error?.message || String(error))); } catch (_) {}
}
function pending() {
  try {
    const value = JSON.parse(api.getLobbyDbValue(PENDING_KEY) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch (error) { report(error); return null; }
}
function savePending(data) {
  try { api.setLobbyDbValue(PENDING_KEY, JSON.stringify(data)); return true; }
  catch (error) { report(error); return false; }
}
function credit(id, amount) {
  try {
    const score = normalizeScore(api.getPlayerDbValue(id, PLAYER_SCORE_KEY));
    api.setPlayerDbValue(id, PLAYER_SCORE_KEY, score + amount);
    noteScore(id, score + amount);
  } catch (error) { report(error); return false; }
  syncPlayer(id);
  return true;
}
function defer(key, points) {
  const data = pending();
  if (!data) return false;
  data[key] = normalizeScore(data[key]) + points;
  return savePending(data);
}
/** Retry credits that could not be written at departure, in this lobby. */
export function claimPending(id) {
  const data = pending();
  if (!data) return;
  const key = playerKey(id), amount = normalizeScore(data[key]);
  if (!amount) return;
  // Do not pay unless the queue was cleared successfully: otherwise every
  // join could pay the same pending credit again. Restore it if credit fails.
  delete data[key];
  if (!savePending(data)) return;
  if (!credit(id, amount)) { data[key] = amount; savePending(data); return; }
  try { api.sendMessage(id, [text("Recovered ", C.muted), text(amount + " points", C.mint, true), text(" from a previous round.", C.muted)]); } catch (error) { report(error); }
}
function award(record, points) {
  if (record.id !== null) {
    // The leave callback does not guarantee the PlayerId remains usable.
    try {
      const dbId = api.getPlayerDbId(record.id);
      const matches = dbId !== null && dbId !== undefined && String(dbId) === record.key;
      const nameMatches = record.key.startsWith("name:") && playerName(record.id) && "name:" + playerName(record.id) === record.key;
      if ((matches || nameMatches) && credit(record.id, points)) return "paid";
    } catch (error) { report(error); }
  }
  return defer(record.key, points) ? "pending" : "failed";
}
export function createRound(ids, bonusLabel = "capture bonus") {
  const records = new Map();
  let winnerRecorded = false;
  let game = null;
  try { game = currentVariation(); } catch (error) { report(error); }
  const byEntity = new Map();
  for (const id of ids) {
    const key = playerKey(id);
    if (!records.has(key)) records.set(key, { key, id, name: playerName(id) || "Player", rank: 0, points: 0, bonus: 0, paid: false });
    byEntity.set(id, records.get(key));
  }
  const total = records.size;
  function get(id) { return byEntity.get(id); }
  function settle(r) {
    if (!r || !r.rank || r.paid) return;
    r.paid = true;
    const status = award(r, r.points);
    const label = status === "paid" ? "+" + r.points + " points" : status === "pending" ? r.points + " points pending (rejoin this lobby)" : "Points could not be saved";
    if (r.id !== null) try { api.sendMessage(r.id, [icon("fa-solid fa-star", C.gold), text("  Place #" + r.rank + "  ", C.gold, true), text(label, status === "paid" ? C.mint : C.coral, true)]); } catch (error) { report(error); }
  }
  function place(group) {
    const remaining = [...records.values()].filter((r) => !r.rank).length;
    const unique = [...new Set(group)].filter((r) => r && !r.rank);
    if (!unique.length) return;
    const rank = remaining - unique.length + 1;
    const points = 10 * (total - rank + 1 - (unique.length - 1) / 2);
    for (const r of unique) {
      r.rank = rank; r.points = points;
      settle(r);
    }
  }
  return {
    eliminate(ids) { place(ids.map(get)); },
    bonus(id, points) {
      const r = get(id);
      // Late Seekers can earn capture bonuses even though they are not ranked.
      const recipient = r || { id, key: playerKey(id) };
      const status = award(recipient, points);
      if (r && status !== "failed") r.bonus += points;
      return status;
    },
    reserveLast(id) { const r = get(id); if (r && !r.rank) { r.rank = total; r.points = 10; } },
    settle(id) { settle(get(id)); },
    attach(id) { const r = records.get(playerKey(id)); if (r) { r.id = id; byEntity.set(id, r); } },
    detach(id) { const r = get(id); if (r && r.id === id) r.id = null; byEntity.delete(id); },
    recordFinish(id, time) {
      const r = get(id);
      if (r && !r.rank && r.finishTime === undefined) r.finishTime = time;
    },
    finishRace(viewers) {
      const remaining = [...records.values()].filter((r) => !r.rank);
      // Unfinished players tie behind finishers; later finishers settle first.
      place(remaining.filter((r) => r.finishTime === undefined));
      const groups = new Map();
      for (const r of remaining) if (r.finishTime !== undefined) {
        if (!groups.has(r.finishTime)) groups.set(r.finishTime, []);
        groups.get(r.finishTime).push(r);
      }
      for (const time of [...groups.keys()].sort((a, b) => b - a)) place(groups.get(time));
      this.finish(viewers);
    },
    finishByScores(scores, viewers) {
      const groups = new Map();
      for (const r of records.values()) {
        if (r.rank) continue;
        const score = normalizeScore(scores.get(r.id));
        if (!groups.has(score)) groups.set(score, []);
        groups.get(score).push(r);
      }
      for (const score of [...groups.keys()].sort((a, b) => a - b)) place(groups.get(score));
      this.finish(viewers);
    },
    finish(viewers) {
      place([...records.values()].filter((r) => !r.rank));
      for (const r of records.values()) settle(r);
      if (!winnerRecorded) {
        winnerRecorded = true;
        const winners = [...records.values()].filter(r => r.rank === 1);
        if (winners.length === 1) recordWin(winners[0], game);
      }
      const list = [...records.values()].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
      for (const id of viewers) try {
        api.sendMessage(id, [icon("fa-solid fa-trophy", C.gold), text("  ROUND RESULTS", C.gold, true)]);
        for (const r of list) {
          const line = [text("#" + r.rank + " ", C.ice, true), text(r.name, C.snow, true), text("  +" + r.points + " points", C.mint, true)];
          if (r.bonus) line.push(text("  (+" + r.bonus + " " + bonusLabel + ")", C.gold, true));
          api.sendMessage(id, line);
        }
      } catch (error) { report(error); }
    },
  };
}
