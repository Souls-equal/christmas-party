/* Matchmaking is eventually consistent: this is a soft gate, not a kick. */
const WAITING_SOFT_MAX = 18, HARD_MAX = 20, RETRY_MS = 1000;
let desired = "", applied = "", nextTry = 0, reported = new Set();

function report(error) {
  const message = error?.message || String(error);
  if (reported.has(message)) return;
  reported.add(message);
  try { api.log("[Quick Play] " + message); } catch (_) {}
}

// `games` maps variations to the corresponding round-state readers. The
// non-game lobby is deliberately untouched. During a round the soft limit
// follows the current population, including late arrivals and spectators, so
// a departure cannot create a new Quick Play slot.
export function sync(games) {
  try {
    const variation = api.getVariation();
    const readState = Object.prototype.hasOwnProperty.call(games, variation) ? games[variation] : null;
    if (typeof readState !== "function") { desired = ""; applied = ""; return; }
    const { playing, count } = readState();
    const soft = playing ? Math.min(HARD_MAX, Math.max(0, count)) : WAITING_SOFT_MAX;
    const key = variation + ":" + soft;
    if (key !== desired) { desired = key; nextTry = 0; }
    if (key === applied || Date.now() < nextTry) return;
    nextTry = Date.now() + RETRY_MS;
    api.setMaxPlayers(soft, HARD_MAX);
    applied = key;
  } catch (error) {
    // A failing API call might already have changed the matchmaking state.
    applied = "";
    report(error);
  }
}
