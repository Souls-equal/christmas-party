/* Christmas Party — commandes de test (`/cp ...`).
 *
 * Les portails se testent en marchant dessus ; ces commandes permettent de
 * vérifier le backend sans décor : envoyer un joueur dans un mini-jeu, le
 * renvoyer au spawn, afficher le top 20 ou son score.
 *
 *   /cp spawn        -> retour au spawn
 *   /cp <mini-jeu>   -> envoi dans ce mini-jeu (ex. /cp golf)
 *   /cp top          -> resynchronise et affiche le top 20
 *   /cp score        -> affiche son score et sa place
 *
 * `playerCommand(playerId, command)` reçoit la commande telle que tapée
 * (avec le "/" initial). On renvoie true quand la commande est la nôtre, pour
 * que le chat la consomme.
 */

import { minigameIds } from "../core/portals.js";
import * as portals from "./portals.js";
import * as virus from "./virus.js";

export function handle(playerId, raw) {
  const input = String(raw === undefined || raw === null ? "" : raw).trim();
  if (!input) return false;
  const cleaned = input.replace(/^[!/]/, "").trim();
  const parts = cleaned.split(/\s+/);
  const head = (parts.shift() || "").toLowerCase();
  if (head !== "cp" && head !== "christmas" && head !== "christmasparty") return false;

  const verb = (parts.shift() || "").toLowerCase();
  if (!verb) {
    try {
      api.sendMessage(playerId, "Usage : /cp spawn | /cp <" + minigameIds().join("|") + "> | /cp top | /cp score");
    } catch (_) {}
    return true;
  }

  if (verb === "spawn") {
    portals.enterSpawn(playerId);
    return true;
  }
  if (verb === "top") {
    virus.showTop(playerId, virus.syncPlayer(playerId));
    return true;
  }
  if (verb === "score") {
    virus.showScore(playerId);
    return true;
  }
  if (portals.enterMinigame(playerId, verb)) return true;

  try {
    api.sendMessage(playerId, "Mini-jeu inconnu : " + verb + " (disponibles : " + minigameIds().join(", ") + ")");
  } catch (_) {}
  return true;
}
