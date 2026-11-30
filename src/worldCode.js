/* Christmas Party — World Code (point d'entrée).
 *
 * C'est le seul fichier qui reçoit les callbacks du moteur Bloxd ; tout le
 * reste (`src/core`, `src/game`) est du code ordinaire. Deux principes,
 * repris des autres jeux du propriétaire :
 *   - un callback ne lève JAMAIS : chaque callback est enveloppé, et une
 *     erreur est journalisée une seule fois (`reportError`) ;
 *   - pas de `await`, pas de `setTimeout`/`setInterval` natifs : il n'y a
 *     les vérifications périodiques utilisent tick.
 *
 * À l'arrivée : synchronisation, position et affichage du top. Les clics sur
 * les NPC du spawn envoient vers les variations après synchronisation.
 *
 * API publique (pour les Code Blocks et les futurs mini-jeux) :
 *   ChristmasParty.enter(playerId, "snowball_fight")   -> envoie dans un mini-jeu
 *   ChristmasParty.enterSpawn(playerId)      -> retour au spawn
 *   ChristmasParty.addScore(playerId, 10)    -> ajoute des points (+ virus)
 *   ChristmasParty.setScore(playerId, 120)   -> définit le score (+ virus)
 *   ChristmasParty.getScore(playerId)        -> score personnel
 *   ChristmasParty.top(playerId)             -> resynchronise et affiche
 *   ChristmasParty.sync(playerId)            -> resynchronise, renvoie le top
 */

import * as commands from "./game/commands.js";
import * as npcs from "./game/npcs.js";
import * as portals from "./game/portals.js";
import * as virus from "./game/virus.js";
import { MINIGAMES, SPAWN } from "./config.js";

let lastError = "";

/** Journalise une erreur une seule fois : une erreur par tick noierait le chat. */
function reportError(where, error) {
  const message = where + " : " + (error && error.message ? error.message : String(error));
  if (message === lastError) return;
  lastError = message;
  try {
    api.log("[Christmas Party] " + message);
  } catch (_) {}
}

tick = () => {
  try { npcs.tick(); } catch (error) { reportError("tick NPC", error); }
};

onPlayerJoin = (playerId) => {
  try {
    /* 1. Le virus : le joueur contamine ce lobby et repart avec son top. */
    const top = virus.syncPlayer(playerId);
    /* 2. L'arrivée : spawn, ou point d'arrivée du mini-jeu. */
    portals.arrive(playerId);
    /* 3. Le classement, en texte brut (backend seulement pour l'instant). */
    virus.showTop(playerId, top);
    try { npcs.ensure(); } catch (error) { reportError("NPC", error); }
  } catch (error) {
    reportError("onPlayerJoin", error);
  }
};

onPlayerLeave = (playerId) => {
  try {
    portals.forget(playerId);
    npcs.forget(playerId);
  } catch (error) {
    reportError("onPlayerLeave", error);
  }
};

onBlockStandStart = (playerId, x, y, z) => {
  try {
    portals.onStand(playerId, x, y, z);
  } catch (error) {
    reportError("onBlockStandStart", error);
  }
};

onPlayerClick = (playerId, wasAltClick, x, y, z, block, targetEId) => {
  try { npcs.click(playerId, targetEId); }
  catch (error) { reportError("onPlayerClick", error); }
};

onPlayerDamagingMob = (playerId, mobId) => {
  try { if (npcs.isNpc(mobId)) return "preventDamage"; }
  catch (error) { reportError("onPlayerDamagingMob", error); }
};

playerCommand = (playerId, command) => {
  try {
    return commands.handle(playerId, command);
  } catch (error) {
    reportError("playerCommand", error);
    return false;
  }
};

/* ------------------------------------------------------------ API publique */

export const ChristmasParty = {
  enter: portals.enterMinigame,
  enterSpawn: portals.enterSpawn,
  addScore: virus.addScore,
  setScore: virus.setScore,
  getScore: virus.getScore,
  sync: virus.syncPlayer,
  top(playerId) {
    const top = virus.syncPlayer(playerId);
    virus.showTop(playerId, top);
    return top;
  },
  currentVariation: portals.currentVariation,
  config: { SPAWN, MINIGAMES },
};

try {
  globalThis.ChristmasParty = ChristmasParty;
} catch (_) {}
