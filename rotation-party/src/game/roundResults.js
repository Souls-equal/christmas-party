import { currentVariation } from "./portals.js";
/* Rotation rounds stage all points and bonuses until successful completion.
 * This lets an AFK cancellation discard every reward, including bonuses and
 * placements fixed earlier. Offline payouts use the existing lobby queue. */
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
  if (record.id === null) try {
    const ids = api.getPlayerIds();
    if (Array.isArray(ids)) for (const id of ids) if (playerKey(id) === record.key) { record.id = id; break; }
  } catch (error) { report(error); }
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
  let winnerRecorded = false, canceled = false, completed = false;
  const extraBonuses = new Map();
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
    if (!completed || canceled || !r || r.paid || r.forfeited || (!r.rank && !r.bonus)) return;
    r.paid = true;
    const amount = r.points + r.bonus;
    const status = award(r, amount);
    const label = status === "paid" ? "+" + amount + " points" : status === "pending" ? amount + " points pending (rejoin this lobby)" : "Points could not be saved";
    if (r.id !== null) try { api.sendMessage(r.id, [icon("fa-solid fa-star", C.gold), text(r.rank ? "  Place #" + r.rank + "  " : "  Bonus  ", C.gold, true), text(label, status === "paid" ? C.mint : C.coral, true)]); } catch (error) { report(error); }
  }
  function place(group) {
    const remaining = [...records.values()].filter((r) => !r.rank).length;
    const unique = [...new Set(group)].filter((r) => r && !r.rank);
    if (!unique.length) return;
    const rank = remaining - unique.length + 1;
    const points = 10 * (total - rank + 1 - (unique.length - 1) / 2);
    for (const r of unique) {
      r.rank = rank; r.points = points;
    }
  }
  // Higher lexicographic numeric tuples rank ahead. Unknown or invalid data
  // leaves the whole affected group tied instead of inventing a winner.
  function placeByMetrics(group, metrics) {
    if (!group.length) return;
    const tuples = group.map(r => metrics?.get(r.id));
    const length = tuples[0]?.length;
    if (!length || tuples.some(t => !Array.isArray(t) || t.length !== length || !t.every(Number.isFinite))) { place(group); return; }
    const compare = (a,b) => { for (let i=0;i<length;i++) if (a.t[i] !== b.t[i]) return a.t[i] < b.t[i] ? -1 : 1; return 0; };
    const entries = group.map((r,i) => ({ r, t: tuples[i] })).sort(compare);
    for (let i=0;i<entries.length;) {
      let j=i+1; while (j<entries.length && compare(entries[i],entries[j]) === 0) j++;
      place(entries.slice(i,j).map(entry => entry.r)); i=j;
    }
  }
  return {
    eliminate(ids) { place(ids.map(get)); },
    rankByMetrics(ids, metrics) { placeByMetrics(ids.map(get).filter(r => r && !r.rank), metrics); },
    // Keep the placement occupied for the other players, but never pay an AFK
    // removal, including bonuses already earned before the disqualification.
    forfeit(id) { const r = get(id); if (r) { r.forfeited = true; r.bonus = 0; } },
    bonus(id, points) {
      if (canceled || completed) return "failed";
      let r = get(id);
      if (r?.forfeited) return "forfeited";
      if (!r) {
        const key = playerKey(id);
        r = extraBonuses.get(key);
        if (!r) { r = { id, key, name: playerName(id) || "Player", rank: 0, points: 0, bonus: 0, paid: false }; extraBonuses.set(key, r); }
      }
      r.bonus += normalizeScore(points);
      return "deferred";
    },
    cancel(viewers) {
      if (canceled || completed) return;
      canceled = true;
      for (const id of viewers) try { api.sendMessage(id, "Round canceled due to inactivity. No points or wins were awarded."); } catch (error) { report(error); }
    },
    reserveLast(id) { const r = get(id); if (r && !r.rank) { r.rank = total; r.points = 10; } },
    settle(id) { settle(get(id)); },
    attach(id) { const r = records.get(playerKey(id)); if (r) { r.id = id; byEntity.set(id, r); } },
    detach(id) {
      const r = get(id); if (r && r.id === id) r.id = null; byEntity.delete(id);
      for (const extra of extraBonuses.values()) if (extra.id === id) extra.id = null;
    },
    recordFinish(id, time) {
      const r = get(id);
      if (r && !r.rank && r.finishTime === undefined) r.finishTime = time;
    },
    finishRace(viewers, allowWinner = true) {
      const remaining = [...records.values()].filter((r) => !r.rank);
      // Travel distance can increase while driving in circles: it is not
      // reliable progress. Keep unfinished racers tied behind finishers.
      place(remaining.filter((r) => r.finishTime === undefined));
      const groups = new Map();
      for (const r of remaining) if (r.finishTime !== undefined) {
        if (!groups.has(r.finishTime)) groups.set(r.finishTime, []);
        groups.get(r.finishTime).push(r);
      }
      for (const time of [...groups.keys()].sort((a, b) => b - a)) place(groups.get(time));
      this.finish(viewers, allowWinner);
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
    finish(viewers, allowWinner = true) {
      if (canceled || completed) return;
      place([...records.values()].filter((r) => !r.rank));
      completed = true;
      for (const r of records.values()) settle(r);
      for (const r of extraBonuses.values()) settle(r);
      if (!winnerRecorded) {
        winnerRecorded = true;
        const winners = [...records.values()].filter(r => r.rank === 1);
        if (allowWinner && winners.length === 1 && !winners[0].forfeited) recordWin(winners[0], game);
      }
      const list = [...records.values()].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
      for (const id of viewers) try {
        api.sendMessage(id, [icon("fa-solid fa-trophy", C.gold), text("  ROUND RESULTS", C.gold, true)]);
        for (const r of list) {
          const line = [text("#" + r.rank + " ", C.ice, true), text(r.name, C.snow, true), r.forfeited ? text("  AFK — no points", C.coral, true) : text("  +" + r.points + " points", C.mint, true)];
          if (r.bonus) line.push(text("  (+" + r.bonus + " " + bonusLabel + ")", C.gold, true));
          api.sendMessage(id, line);
        }
      } catch (error) { report(error); }
    },
  };
}
