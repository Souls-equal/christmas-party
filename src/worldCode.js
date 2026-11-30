/* Christmas Party — World Code (point d'entrée).
 *
 * C'est le seul fichier qui reçoit les callbacks du moteur Bloxd ; tout le
 * reste (`src/core`, `src/game`) est du code ordinaire. Deux principes,
 * repris des autres jeux du propriétaire :
 *   - un callback ne lève JAMAIS : chaque callback est enveloppé, et une
 *     erreur est journalisée une seule fois (`reportError`) ;
 *   - pas de `await`, pas de `setTimeout`/`setInterval` natifs : il n'y a
 *     aucun délai à planifier pour l'instant (l'anti-rebond des portails
 *     passe par un horodatage, pas par un minuteur).
 *
 * Déroulement :
 *   1. `onPlayerJoin` (refire après chaque changement de variation) :
 *      le joueur resynchronise le virus (son score + le top transporté
 *      contaminent le top du lobby, et il repart avec le top fusionné),
 *      il est téléporté au point d'arrivée de la variation, et le top 20
 *      lui est affiché en texte brut.
 *   2. `onBlockStandStart` : une plaque de portail envoie le joueur dans la
 *      variation du mini-jeu (après une dernière resynchronisation).
 *   3. `playerCommand` : `/cp spawn`, `/cp <mini-jeu>`, `/cp top`, `/cp score`.
 *
 * API publique (pour les Code Blocks et les futurs mini-jeux) :
 *   ChristmasParty.enter(playerId, "golf")   -> envoie dans un mini-jeu
 *   ChristmasParty.enterSpawn(playerId)      -> retour au spawn
 *   ChristmasParty.addScore(playerId, 10)    -> ajoute des points (+ virus)
 *   ChristmasParty.setScore(playerId, 120)   -> définit le score (+ virus)
 *   ChristmasParty.getScore(playerId)        -> score personnel
 *   ChristmasParty.top(playerId)             -> resynchronise et affiche
 *   ChristmasParty.sync(playerId)            -> resynchronise, renvoie le top
 */

import * as commands from "./game/commands.js";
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
  /* Aucune boucle pour l'instant : tout est événementiel (arrivées,
   * plaques, commandes). Ce callback reste défini pour que le moteur ne
   * s'étonne pas, et pour les futurs systèmes périodiques. */
};

onPlayerJoin = (playerId) => {
  try {
    /* 1. Le virus : le joueur contamine ce lobby et repart avec son top. */
    const top = virus.syncPlayer(playerId);
    /* 2. L'arrivée : spawn, ou point d'arrivée du mini-jeu. */
    portals.arrive(playerId);
    /* 3. Le classement, en texte brut (backend seulement pour l'instant). */
    virus.showTop(playerId, top);
  } catch (error) {
    reportError("onPlayerJoin", error);
  }
};

onPlayerLeave = (playerId) => {
  try {
    portals.forget(playerId);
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
