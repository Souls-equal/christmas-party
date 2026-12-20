/* Pure lobby/round coordinator for independent games. No Bloxd API calls.
 * Maps are offered only after the game-specific adapter has validated their
 * complete configuration. A failed preparation must not advance the rotation. */
export const PARTICIPATE = "participate";
export const LOBBY = "lobby";
export const SPECTATE = "spectate";
const choices = new Set([PARTICIPATE, LOBBY, SPECTATE]);

export function createSession(maps, isConfigured, minimumPlayers = 2) {
  if (!Array.isArray(maps) || typeof isConfigured !== "function") throw new TypeError("maps and a map validator are required");
  if (!Number.isInteger(minimumPlayers) || minimumPlayers < 2) throw new RangeError("minimumPlayers must be at least two");
  const ids = new Set();
  for (const map of maps) {
    if (!map || typeof map.id !== "string" || !map.id.trim() || ids.has(map.id)) throw new TypeError("each map needs a unique id");
    ids.add(map.id);
  }
  const members = new Map();
  let activeRound = null, lastMapIndex = -1;

  function nextMap() {
    for (let offset = 1; offset <= maps.length; offset++) {
      const index = (lastMapIndex + offset) % maps.length;
      if (isConfigured(maps[index]) === true) return { map: maps[index], index };
    }
    return null;
  }
  function participants() {
    return [...members].filter(([, member]) => member.choice === PARTICIPATE).map(([id]) => id);
  }
  function snapshot() {
    return {
      playing: activeRound !== null,
      mapId: activeRound?.mapId ?? null,
      contestants: activeRound ? [...activeRound.contestants] : [],
      members: [...members].map(([id, member]) => ({ id, choice: member.choice })),
    };
  }
  return {
    join(id) {
      if (id === null || id === undefined) throw new TypeError("player id is required");
      if (!members.has(id)) members.set(id, { choice: PARTICIPATE });
      return snapshot();
    },
    leave(id) {
      const wasContestant = activeRound?.contestants.has(id) ?? false;
      members.delete(id);
      if (activeRound) activeRound.contestants.delete(id);
      // The game adapter must register the departure in the round results.
      return { wasContestant };
    },
    choose(id, choice) {
      if (!members.has(id)) return { ok: false, reason: "not_joined" };
      if (!choices.has(choice)) return { ok: false, reason: "invalid_choice" };
      if (activeRound?.contestants.has(id)) return { ok: false, reason: "already_playing" };
      members.get(id).choice = choice;
      return { ok: true };
    },
    prepare() {
      if (activeRound) return { ok: false, reason: "round_active" };
      const entrants = participants();
      if (entrants.length < minimumPlayers) return { ok: false, reason: "not_enough_players" };
      const next = nextMap();
      if (!next) return { ok: false, reason: "no_configured_map" };
      // Do not publish an unvalidated map or change rotation state here.
      return { ok: true, map: next.map, entrants };
    },
    start(mapId, entrants) {
      if (activeRound) return { ok: false, reason: "round_active" };
      const next = nextMap(), current = participants();
      if (!next || next.map.id !== mapId) return { ok: false, reason: "map_changed" };
      if (!Array.isArray(entrants) || current.length < minimumPlayers ||
          entrants.length !== current.length || new Set(entrants).size !== current.length ||
          !current.every(id => entrants.includes(id))) return { ok: false, reason: "entrants_changed" };
      activeRound = { mapId, contestants: new Set(entrants) };
      lastMapIndex = next.index;
      return { ok: true, state: snapshot() };
    },
    finish() {
      if (!activeRound) return { ok: false, reason: "no_round" };
      const mapId = activeRound.mapId;
      activeRound = null;
      return { ok: true, mapId, state: snapshot() };
    },
    snapshot,
  };
}
