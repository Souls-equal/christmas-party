/* Lobby podium. Only our distinctly named meshes are adopted after a World
 * Code reload; no unrelated entities are removed. All work retries on tick. */
import { LOBBY_TOP_KEY, SPAWN_VARIATION } from "../config.js";
import { unpackTop } from "../core/leaderboard.js";
import { playerKey } from "./virus.js";
import { C, text } from "./ui.js";

const slots = [
  { position: [47, 142, 82], rank: "1st", color: C.gold },
  { position: [49, 141, 82], rank: "2nd", color: C.silver },
  { position: [45, 140, 82], rank: "3rd", color: C.bronze },
];
const parts = ["skin", "hat", "head", "eyebrows", "eyes", "back", "body", "legs", "shoes"];
const ids = [null, null, null];
const signatures = [null, null, null];
const reported = new Set();
let ticks = 0;

function report(key, error) {
  if (reported.has(key)) return;
  reported.add(key);
  try { api.log("[Christmas Party podium] " + key + ": " + (error && error.message ? error.message : String(error))); } catch (_) {}
}
function marker(i) { return "ChristmasPartyPodium:" + (i + 1); }
function remove(i) {
  const id = ids[i];
  if (id == null) return true;
  try {
    if (!api.deleteMeshEntity(id)) return false;
    ids[i] = null;
    signatures[i] = null;
    return true;
  } catch (error) { report("remove " + (i + 1), error); return false; }
}
function texturesFor(entry, players) {
  const textures = {};
  const player = players.find((id) => playerKey(id) === entry.id);
  if (player == null) return textures;
  for (const part of parts) {
    try {
      const value = api.getPlayerCosmetic(player, part);
      if (typeof value === "string" && value) textures[part] = value;
    } catch (error) { report("cosmetic " + part, error); }
  }
  return textures;
}

export function ensure() {
  // Unlike currentVariation's spawn fallback, an unknown variation must not
  // cause lobby statues to be created in a mini-game.
  try { if (api.getVariation() !== SPAWN_VARIATION) return; }
  catch (error) { report("variation", error); return; }
  let top, players, mobs;
  try {
    top = unpackTop(api.getLobbyDbValue(LOBBY_TOP_KEY));
    players = api.getPlayerIds();
    mobs = api.getMobIds();
    if (!Array.isArray(players) || !Array.isArray(mobs)) throw new Error("invalid entity list");
  } catch (error) { report("leaderboard", error); return; }

  for (let i = 0; i < slots.length; i++) {
    try {
      const slot = slots[i], [x, y, z] = slot.position;
      if (!api.isBlockInLoadedChunk(x, y, z)) continue;
      // Search only in the intended location, and only for our reserved name.
      // Do not create if the scan fails: that could duplicate an old statue.
      const nearby = api.getEntitiesInRect([x - 0.25, y - 0.25, z - 0.25], [x + 0.25, y + 0.25, z + 0.25]);
      if (!Array.isArray(nearby)) throw new Error("invalid entity list");
      if (ids[i] == null) {
        for (const candidate of nearby) {
          if (players.includes(candidate) || mobs.includes(candidate) || api.getEntityName(candidate) !== marker(i)) continue;
          ids[i] = candidate;
          break;
        }
      }
      const entry = top[i];
      if (!entry) { remove(i); continue; }
      const textures = texturesFor(entry, players);
      const opts = { size: 1, pose: "standing", textures };
      const signature = JSON.stringify([entry.id, entry.name, entry.score, textures]);
      if (ids[i] == null) {
        ids[i] = api.attemptCreateMeshEntity("Person", opts, marker(i));
        if (ids[i] == null) { report("create " + (i + 1), "mesh limit reached or creation refused"); continue; }
      }
      const id = ids[i];
      // Always set position so creation failures are retried without leaking.
      api.setPosition(id, x, y, z);
      if (signatures[i] !== signature) {
        api.updateMeshEntity(id, "Person", opts);
        api.setTargetedPlayerSettingForEveryone(id, "nameTagInfo", {
          content: [text("✦ " + slot.rank + " ✦  " + entry.name, slot.color, true)],
          subtitle: [text(entry.score + " points", C.mint, true)],
          backgroundColor: "rgba(12, 31, 48, 0.85)",
          subtitleBackgroundColor: "rgba(12, 31, 48, 0.75)",
          healthbar: { display: "never" },
        }, true);
        signatures[i] = signature;
      }
      // Person meshes start at rotation zero. A fixed half-turn reverses their
      // original direction, including after a reload or a mesh update. Lock the
      // head to the body first, as required for player-shaped entities.
      try {
        api.setTargetedPlayerSettingForEveryone(id, "lockHeadToBody", true, true);
        api.setEntityRotation(id, 0, Math.PI, 0);
      } catch (error) { report("orientation " + (i + 1), error); }
    } catch (error) { report("slot " + (i + 1), error); }
  }
}
export function tick() { if (++ticks >= 100) { ticks = 0; ensure(); } }
export function deleted(id) {
  for (let i = 0; i < ids.length; i++) if (ids[i] === id) { ids[i] = null; signatures[i] = null; }
}
export function close() { for (let i = 0; i < ids.length; i++) remove(i); }
