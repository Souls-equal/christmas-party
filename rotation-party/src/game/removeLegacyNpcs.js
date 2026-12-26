/* Only remove our old game-selection NPCs at their configured locations.
 * Never touch players, other mob types, or unrelated NPCs. Retry on ticks. */
import { MINIGAMES } from "../config.js";
let nextScan = 0, reported = false;
export function tick() {
  if (Date.now() < nextScan) return;
  nextScan = Date.now() + 5000;
  try {
    const mobs = api.getMobIds();
    if (!Array.isArray(mobs)) return;
    for (const id of mobs) {
      if (api.getEntityType(id) !== "NPC") continue;
      const name = api.getEntityName(id), pos = api.getPosition(id);
      if (!Array.isArray(pos) || pos.length < 3) continue;
      if (MINIGAMES.some(game => game.title === name && game.npc && Math.abs(pos[0]-game.npc[0]) < 1 && Math.abs(pos[1]-game.npc[1]) < 2 && Math.abs(pos[2]-game.npc[2]) < 1)) api.despawnMob(id);
    }
  } catch (error) { if (!reported) { reported = true; try { api.log("[Rotation] old NPC cleanup: " + String(error)); } catch (_) {} } }
}
