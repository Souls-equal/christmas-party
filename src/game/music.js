/* Background music by variation, using the same client-option mechanism as
 * Dungeon Break. Checking the current option avoids restarting a correct song. */
import { SPAWN_VARIATION } from "../config.js";

const TRACKS = new Map([
  [SPAWN_VARIATION, "TownTheme"],
  ["hide_seek", "snowflake-Ethereal-Space"],
  ["ice_floor", "LonePeakMusic-Highway-1"],
  ["snowball_fight", "Tower of Doom"],
]);
const MANAGED_TRACKS = new Set(TRACKS.values());
const CHECK_MS = 5_000;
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
    const value = api.getVariation();
    if (typeof value !== "string" || !value) throw new Error("Invalid variation");
    return value;
  } catch (error) { report("variation", error); return null; }
}
function apply(id, where) {
  const desired = TRACKS.get(where);
  if (!desired && checkedUnmanaged.get(id) === where) return;
  if (desired) checkedUnmanaged.delete(id);
  let current;
  try { current = api.getClientOption(id, "music"); }
  catch (error) {
    report("read", error);
    // As in Dungeon Break, attempt the desired setting even if reading fails.
    // For unmanaged variations, never reset without knowing the current track.
    if (!desired) return;
  }
  try {
    if (desired) {
      if (current !== desired) api.setClientOption(id, "music", desired);
    } else {
      // Do not carry one of our tracks into a game with no configured music;
      // preserve any other track that the destination has chosen itself.
      if (MANAGED_TRACKS.has(current)) api.setClientOptionToDefault(id, "music");
      checkedUnmanaged.set(id, where);
    }
  } catch (error) { report("write", error); }
}
export function join(id) {
  checkedUnmanaged.delete(id);
  const where = variation();
  if (where !== null) apply(id, where);
}
export function leave(id) { checkedUnmanaged.delete(id); }
export function tick() {
  const now = Date.now();
  if (now < nextCheck) return;
  nextCheck = now + CHECK_MS;
  const where = variation();
  if (where === null) return;
  let ids;
  try { ids = api.getPlayerIds(); }
  catch (error) { report("players", error); return; }
  for (const id of ids) apply(id, where);
}
