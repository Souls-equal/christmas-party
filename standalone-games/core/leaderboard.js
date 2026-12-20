/* Helpers only: the adapter still has to persist and synchronize entries.
 * Cumulative statistics are monotonic; a tie for first is not a win. */
const LIMIT = 20;
function natural(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}
export function storageKeys(gameId) {
  if (typeof gameId !== "string" || !/^[a-z][a-z0-9_]{0,31}$/.test(gameId)) throw new TypeError("invalid game id");
  const prefix = "standalone." + gameId;
  return { score: prefix + ".score", wins: prefix + ".wins", carried: prefix + ".top", lobby: prefix + ".top20" };
}
export function mergeTop(...lists) {
  const byId = new Map();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (!entry || typeof entry.id !== "string" || !entry.id || typeof entry.name !== "string" || !entry.name.trim()) continue;
      const current = { id: entry.id, name: entry.name.trim().slice(0, 32), score: natural(entry.score), wins: natural(entry.wins) };
      if (!current.score && !current.wins) continue;
      const old = byId.get(current.id);
      if (old) { current.score = Math.max(old.score, current.score); current.wins = Math.max(old.wins, current.wins); }
      byId.set(current.id, current);
    }
  }
  return [...byId.values()].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).slice(0, LIMIT);
}
export function uniqueWinner(results) {
  if (!Array.isArray(results)) return null;
  const first = results.filter(r => r && r.rank === 1 && typeof r.id === "string" && r.id);
  return first.length === 1 ? first[0].id : null;
}
