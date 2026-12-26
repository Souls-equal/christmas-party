import { currentVariation } from "./portals.js";
/* Background music uses Dungeon Break's client-option check, augmented with
 * explicit per-player restarts: the option alone does not loop the audio. */
import { SPAWN_VARIATION } from "../config.js";

// Durations in the official Bloxd music catalogue, rounded to whole seconds.
const TRACKS = new Map([
  [SPAWN_VARIATION, { name: "TownTheme", duration: 97_000 }],
  ["hide_seek", { name: "snowflake-Ethereal-Space", duration: 76_000 }],
  ["ice_floor", { name: "LonePeakMusic-Highway-1", duration: 147_000 }],
  ["snowball_fight", { name: "Tower of Doom", duration: 153_000 }],
  ["christmas_parkour", { name: "happy", duration: 181_000 }],
  ["gift_factory", { name: "Heroic-Demise-New", duration: 302_000 }],
  ["gift_rain", { name: "Awkward Comedy Quirky", duration: 29_000 }],
  ["snow_race", { name: "Epic2", duration: 143_000 }],
]);
const MANAGED_TRACKS = new Set([...TRACKS.values()].map((track) => track.name));
const CHECK_MS = 5_000;
const active = new Map();
const checkedUnmanaged = new Map();
const reported = new Set();
let nextCheck = 0;

function report(label, error) {
  if (reported.has(label)) return;
  reported.add(label);
  try { api.log("[Music] " + label + ": " + (error?.message || String(error))); } catch (_) {}
}
function variation() {
  try {
    const value = currentVariation();
    if (typeof value !== "string" || !value) throw new Error("Invalid variation");
    return value;
  } catch (error) { report("variation", error); return null; }
}
function start(id, state, now) {
  try {
    api.setClientOption(id, "music", state.track.name);
    state.phase = "playing";
    state.due = now + state.track.duration;
  } catch (error) {
    report("write", error);
    state.phase = "start";
    state.nextAttempt = now + CHECK_MS;
  }
}
function stop(id, state, now) {
  try {
    // Setting the same option does not send a change. Stop first, then set
    // the track in a later tick so the client receives both changes.
    api.setClientOption(id, "music", null);
    state.phase = "start";
    state.nextAttempt = now;
  } catch (error) {
    report("write", error);
    state.phase = "stop";
    state.nextAttempt = now + CHECK_MS;
  }
}
function apply(id, where, now) {
  const track = TRACKS.get(where);
  if (!track && checkedUnmanaged.get(id) === where) return;
  if (track) checkedUnmanaged.delete(id);
  else active.delete(id);

  let current;
  let read = true;
  try { current = api.getClientOption(id, "music"); }
  catch (error) { report("read", error); read = false; }
  if (!track) {
    if (!read) return;
    try {
      if (MANAGED_TRACKS.has(current)) api.setClientOptionToDefault(id, "music");
      checkedUnmanaged.set(id, where);
    } catch (error) { report("write", error); }
    return;
  }

  let state = active.get(id);
  if (!state || state.where !== where) {
    state = { where, track, phase: "", due: 0, nextAttempt: 0 };
    active.set(id, state);
    // An existing option may refer to audio that has already ended. Restart
    // when its playback start time is unknown (join or World Code reload).
    if (!read || current === track.name) stop(id, state, now);
    else start(id, state, now);
  } else if (state.phase === "playing" && read && current !== track.name) {
    // Restore an externally changed option, and start a fresh duration.
    start(id, state, now);
  }
}
export function join(id) {
  checkedUnmanaged.delete(id);
  active.delete(id);
  const where = variation();
  if (where !== null) apply(id, where, Date.now());
}
export function leave(id) {
  checkedUnmanaged.delete(id);
  active.delete(id);
}
export function tick() {
  const now = Date.now();
  const scan = now >= nextCheck;
  const due = [...active.values()].some((state) =>
    state.phase === "playing" ? now >= state.due : now >= state.nextAttempt);
  if (!scan && !due) return;
  const where = variation();
  if (where === null) return;
  // Process pending restarts before the scan; a stop and a start never happen
  // in the same tick, avoiding coalesced client-option updates.
  for (const [id, state] of active) {
    if (state.where !== where) { active.delete(id); continue; }
    if (state.phase === "playing" && now >= state.due) stop(id, state, now);
    else if (state.phase === "stop" && now >= state.nextAttempt) stop(id, state, now);
    else if (state.phase === "start" && now >= state.nextAttempt) start(id, state, now);
  }
  if (!scan) return;
  nextCheck = now + CHECK_MS;
  let ids;
  try { ids = api.getPlayerIds(); }
  catch (error) { report("players", error); return; }
  for (const id of ids) apply(id, where, now);
}
