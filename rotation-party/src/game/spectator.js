/* Free spectators, confined to a 3D sphere around their mini-game spawn.
 * setPlayerGamemode/getPlayerGamemode and setVelocity: Bloxd API reference.
 * The docs name WorldGamemode but do not enumerate its strings; "spectator"
 * follows the Bloxd /gamemode command and must be verified in the engine. */
const LIMIT = 350;
const RETRY_MS = 1000;
const entries = new Map();
const reported = new Set();
function report(label, error) {
  const message = label + ": " + (error?.message || String(error));
  if (reported.has(message)) return;
  reported.add(message);
  try { api.log("[Spectator] " + message); } catch (_) {}
}
function applyMode(id, mode) {
  try {
    api.setPlayerGamemode(id, mode);
    const actual = api.getPlayerGamemode(id);
    if (actual !== mode) {
      report("gamemode", "requested " + mode + ", received " + String(actual));
      return false;
    }
    return true;
  } catch (error) { report("gamemode " + mode, error); return false; }
}
export function enter(id, anchor, returnMode) {
  if (!entries.has(id)) entries.set(id, { anchor: anchor.slice(), returnMode, applied: false, nextRetry: 0 });
  const entry = entries.get(id);
  if (!entry.applied && Date.now() >= entry.nextRetry) {
    entry.applied = applyMode(id, "spectator");
    entry.nextRetry = Date.now() + RETRY_MS;
  }
  return entry.applied;
}
export function leave(id) {
  const entry = entries.get(id);
  if (!entry) return true;
  if (!applyMode(id, entry.returnMode)) return false;
  entries.delete(id);
  return true;
}
// The next lobby resets the gamemode on join. Do not retain disconnected IDs.
export function forget(id) { entries.delete(id); }
export function confine(id) {
  const entry = entries.get(id);
  if (!entry) return;
  try {
    const pos = api.getPosition(id);
    if (!Array.isArray(pos) || !pos.slice(0, 3).every(Number.isFinite)) return;
    const [x, y, z] = entry.anchor;
    if ((pos[0] - x) ** 2 + (pos[1] - y) ** 2 + (pos[2] - z) ** 2 > LIMIT ** 2) {
      api.setPosition(id, x, y, z);
      api.setVelocity(id, 0, 0, 0);
    }
  } catch (error) { report("boundary", error); }
}
