/* Christmas Party — portails et variations (fonctions pures, aucun `api`).
 *
 * Le monde est découpé en variations Bloxd :
 *   - "default" : le spawn, point de passage obligé. Tous les joueurs y
 *     arrivent à la connexion, et tous les portails y sont posés ;
 *   - une variation par mini-jeu ("golf", "dungeon", "pirate", ...) : les
 *     joueurs qui veulent jouer au même mini-jeu s'y retrouvent, sans voir
 *     les autres.
 *
 * Ce module ne fait que répondre à des questions de configuration : quel
 * mini-jeu correspond à cette plaque ? où arrive-t-on dans cette variation ?
 * Les appels à `api.matchmakeToVariation` vivent dans `src/game/portals.js`.
 */

import { MINIGAMES, SPAWN, SPAWN_VARIATION } from "../config.js";

/** Un nom de variation valide côté Bloxd : 1-32 caractères [A-Za-z0-9_-]. */
export function isValidVariationName(name) {
  return typeof name === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(name);
}

/** Mini-jeu par son `id` (commandes, API publique), ou null. */
export function minigameById(id) {
  if (typeof id !== "string") return null;
  const wanted = id.trim().toLowerCase();
  for (let i = 0; i < MINIGAMES.length; i++) {
    if (MINIGAMES[i].id === wanted) return MINIGAMES[i];
  }
  return null;
}

/** Mini-jeu par le nom de sa variation, ou null. */
export function minigameByVariation(variation) {
  if (typeof variation !== "string") return null;
  for (let i = 0; i < MINIGAMES.length; i++) {
    if (MINIGAMES[i].variation === variation) return MINIGAMES[i];
  }
  return null;
}

/** Tous les `id` de mini-jeux (aide des commandes). */
export function minigameIds() {
  return MINIGAMES.map((m) => m.id);
}

/** Un point est-il dans la boîte (bornes incluses) ? */
export function inBox(x, y, z, box) {
  if (!box || !Array.isArray(box.min) || !Array.isArray(box.max)) return false;
  const px = Math.floor(Number(x));
  const py = Math.floor(Number(y));
  const pz = Math.floor(Number(z));
  if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) return false;
  return (
    px >= box.min[0] && px <= box.max[0] &&
    py >= box.min[1] && py <= box.max[1] &&
    pz >= box.min[2] && pz <= box.max[2]
  );
}

/**
 * Quelle plaque le joueur vient-il de piétiner ?
 *   - dans le spawn : un portail vers un mini-jeu ;
 *   - dans un mini-jeu : sa plaque de retour vers le spawn (si définie).
 * Renvoie { kind: "minigame", minigame } | { kind: "spawn" } | null.
 */
export function portalAt(variation, x, y, z) {
  if (variation === SPAWN_VARIATION) {
    for (let i = 0; i < MINIGAMES.length; i++) {
      if (inBox(x, y, z, MINIGAMES[i].portal)) return { kind: "minigame", minigame: MINIGAMES[i] };
    }
    return null;
  }
  const game = minigameByVariation(variation);
  if (game && game.returnPortal && inBox(x, y, z, game.returnPortal)) return { kind: "spawn" };
  return null;
}

/**
 * Point d'arrivée et titre pour une variation : le spawn pour "default",
 * le spawn du mini-jeu pour sa variation, null pour une variation inconnue
 * (on ne téléporte alors nulle part, on laisse le joueur où il est).
 */
export function arrivalFor(variation) {
  if (variation === SPAWN_VARIATION) return { spawn: SPAWN.spawn, title: SPAWN.title };
  const game = minigameByVariation(variation);
  if (!game) return null;
  return { spawn: game.spawn, title: game.title };
}
