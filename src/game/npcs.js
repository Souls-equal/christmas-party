/* NPC de sélection : uniquement dans default. Les signatures proviennent de
 * docs/api-reference, docs/mob-settings et docs/callbacks de Bloxd. */
import { MINIGAMES, PORTAL_COOLDOWN_MS, SPAWN_VARIATION } from "../config.js";
import * as portals from "./portals.js";
import { C, text } from "./ui.js";

const npcIds = new Map(); // id du mini-jeu -> id d'entité
const lastClick = new Map();
let ticks = 0;

function configure(id, game) {
  // L'état disabled maintenu évite que le NPC marche ou attaque.
  api.setMobAiState(id, "disabled", null, { hold: true });
  // Styling the label must never stop NPC recovery or matchmaking.
  const colors = [C.ice, C.mint, C.gold, C.coral, C.bronze, C.ice];
  const color = colors[MINIGAMES.findIndex((entry) => entry.id === game.id)] || C.gold;
  try {
    api.setTargetedPlayerSettingForEveryone(id, "nameTagInfo", {
      content: [text(game.title, color, true)], subtitle: [text("Tap or click to join", C.snow)],
      backgroundColor: "rgba(12, 31, 48, 0.85)", healthbar: { display: "never" },
    }, true);
  } catch (_) {}

}

/** Retrouve les NPC déjà présents après rechargement, puis crée les manquants.
 * On identifie un NPC existant par type, nom exact et position proche : on ne
 * touche pas aux autres mobs. Si l'inventaire des mobs échoue, on ne crée rien. */
export function ensure() {
  if (portals.currentVariation() !== SPAWN_VARIATION) return;
  const mobs = api.getMobIds();
  if (!Array.isArray(mobs)) return;
  const living = new Set(mobs);
  for (const game of MINIGAMES) {
    let id = npcIds.get(game.id);
    if (id != null && !living.has(id)) {
      npcIds.delete(game.id);
      id = null;
    }
    if (id != null) continue;
    id = mobs.find((mobId) => {
      try {
        if (api.getEntityType(mobId) !== "NPC" || api.getEntityName(mobId) !== game.title) return false;
        const pos = api.getPosition(mobId);
        return Array.isArray(pos) && Math.abs(pos[0] - game.npc[0]) < 1 &&
          Math.abs(pos[1] - game.npc[1]) < 2 && Math.abs(pos[2] - game.npc[2]) < 1;
      } catch (_) { return false; }
    });
    if (id == null) {
      id = api.attemptSpawnMob("NPC", game.npc[0], game.npc[1], game.npc[2], { name: game.title, variation: "default" });
      if (id == null) continue;
    }
    npcIds.set(game.id, id);
    configure(id, game);
  }
}

export function tick() {
  if (++ticks < 100) return; // environ cinq secondes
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
