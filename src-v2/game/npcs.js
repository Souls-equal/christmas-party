/* Hub NPCs. API contracts: bloxd.io/docs/api-reference, /mob-settings,
 * /entity-settings and /callbacks. Never create a replacement unless the
 * mob list was successfully read and its destination chunk is loaded. */
import { MINIGAMES, PORTAL_COOLDOWN_MS, SPAWN, SPAWN_VARIATION } from "../config.js";
import * as portals from "./portals.js";
import { C, text } from "./ui.js";

const npcIds = new Map(); // game ID -> mob ID
const configured = new Map(); // mob ID -> independently completed steps
const lastClick = new Map();
const reported = new Set();
let ticks = 0;

const descriptions = {
  snowball_fight: "Battle with snowballs. Last player standing wins!",
  christmas_parkour: "Leap across platforms before they disappear!",
  hide_seek: "Hide from the Seekers or hunt down the Hiders!",
  ice_floor: "Keep moving as the ice breaks. Last player wins!",
  gift_rain: "Catch gifts and dodge giant presents!",
  gift_factory: "Pack orders and race to finish first!",
  snow_race: "Race your kart around the icy track!",
  present_panic: "Pass the explosive present before it blows!",
};
const colors = [C.ice, C.mint, C.gold, C.coral, C.bronze, C.ice];
// Explicit game IDs keep these two names distinct even if NPC order changes.
const gameColors = { snow_race: "#75BFFF", present_panic: "#FF6B6B" };

function report(key, error) {
  if (reported.has(key)) return;
  reported.add(key);
  const detail = error && error.message ? error.message : String(error);
  try { api.log("[Christmas Party NPC] " + key + ": " + detail); } catch (_) {}
}
function configure(id, game) {
  let steps = configured.get(id);
  if (!steps) { steps = {}; configured.set(id, steps); }
  if (!steps.ai) {
    try {
      // Documented null params for disabled; hold keeps the state in place.
      api.setMobAiState(id, "disabled", null, { hold: true });
      steps.ai = true;
    } catch (error) {
      // Some runtimes reject explicit null. The 2-argument form is a safe
      // fallback; retry the held state next time because it may time out.
      report(game.id + " AI", error);
      try { api.setMobAiState(id, "disabled"); } catch (fallbackError) { report(game.id + " AI fallback", fallbackError); }
    }
  }
  if (!steps.lockHead) {
    try {
      // This binds the visible head to the body, not the heading itself.
      api.setTargetedPlayerSettingForEveryone(id, "lockHeadToBody", true, true);
      steps.lockHead = true;
    } catch (error) { report(game.id + " head alignment", error); }
  }
  try {
    // Use the actual position, including for NPCs recovered after a reload.
    // The heading convention is assumed to match Bloxd's horizontal camera
    // heading: 0 faces +Z, positive angles turn toward +X. Verify in-game.
    const pos = api.getPosition(id);
    if (!Array.isArray(pos) || !Number.isFinite(pos[0]) || !Number.isFinite(pos[2])) {
      throw new Error("NPC position unavailable");
    }
    const dx = SPAWN.spawn[0] - pos[0];
    const dz = SPAWN.spawn[2] - pos[2];
    if (dx !== 0 || dz !== 0) {
      const yaw = (Math.atan2(dx, dz) + 2 * Math.PI) % (2 * Math.PI);
      api.setEntityRotation(id, 0, yaw, 0);
    }
  } catch (error) { report(game.id + " orientation", error); }
  if (!steps.label) {
    const color = gameColors[game.id] || colors[MINIGAMES.findIndex((entry) => entry.id === game.id)] || C.gold;
    const tag = {
      content: [text("✦ " + game.title + " ✦", color, true)],
      backgroundColor: "rgba(12, 31, 48, 0.85)",
      subtitleBackgroundColor: "rgba(12, 31, 48, 0.75)",
      healthbar: { display: "never" },
    };
    if (descriptions[game.id]) tag.subtitle = [text(descriptions[game.id], C.snow)];
    try {
      api.setTargetedPlayerSettingForEveryone(id, "nameTagInfo", tag, true);
      steps.label = true;
    } catch (error) { report(game.id + " nametag", error); }
  }
  if (!steps.interactable) {
    try {
      api.setTargetedPlayerSettingForEveryone(id, "interactable", true, true);
      steps.interactable = true;
    } catch (error) { report(game.id + " interaction", error); }
  }
}

/** Reuse NPCs of the same name/type near their intended location after reload.
 * A failed attempt for one NPC never blocks the remaining five. */
export function ensure() {
  if (portals.currentVariation() !== SPAWN_VARIATION) return;
  let mobs;
  try { mobs = api.getMobIds(); }
  catch (error) { report("mob list", error); return; }
  if (!Array.isArray(mobs)) { report("mob list", "invalid result"); return; }
  const living = new Set(mobs);
  for (const game of MINIGAMES) {
    try {
      let id = npcIds.get(game.id);
      if (id != null && !living.has(id)) {
        npcIds.delete(game.id);
        configured.delete(id);
        id = null;
      }
      if (id == null) {
        id = mobs.find((mobId) => {
          try {
            if (api.getEntityType(mobId) !== "NPC" || api.getEntityName(mobId) !== game.title) return false;
            const pos = api.getPosition(mobId);
            return Array.isArray(pos) && Math.abs(pos[0] - game.npc[0]) < 1 &&
              Math.abs(pos[1] - game.npc[1]) < 2 && Math.abs(pos[2] - game.npc[2]) < 1;
          } catch (_) { return false; }
        });
        if (id == null) {
          const [x, y, z] = game.npc;
          if (!api.isBlockInLoadedChunk(Math.floor(x), Math.floor(y), Math.floor(z))) continue;
          id = api.attemptSpawnMob("NPC", x, y, z, { name: game.title, variation: "default" });
          if (id == null) { report(game.id + " spawn", "spawn refused; retrying when possible"); continue; }
          mobs.push(id);
          living.add(id);
        }
        npcIds.set(game.id, id);
      }
      configure(id, game);
    } catch (error) { report(game.id + " spawn", error); }
  }
}

export function tick() {
  if (++ticks < 100) return; // about five seconds
  ticks = 0;
  ensure();
}
export function isNpc(id) {
  if (id == null) return false;
  for (const npcId of npcIds.values()) if (npcId === id) return true;
  return false;
}
export function click(playerId, targetId) {
  if (portals.currentVariation() !== SPAWN_VARIATION || targetId == null) return false;
  let gameId = null;
  for (const [id, npcId] of npcIds) if (npcId === targetId) { gameId = id; break; }
  if (gameId === null) return false;
  const now = Date.now();
  if (lastClick.has(playerId) && now - lastClick.get(playerId) < PORTAL_COOLDOWN_MS) return false;
  lastClick.set(playerId, now);
  return portals.enterMinigame(playerId, gameId);
}
export function forget(playerId) { lastClick.delete(playerId); }
