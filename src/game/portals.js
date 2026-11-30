/* Christmas Party — portails et variations (partie qui parle à `api`).
 *
 * Un joueur arrive toujours dans le spawn (variation "default"). Les portails
 * y sont des plaques au sol : en marchant dessus, le joueur est envoyé dans
 * la variation du mini-jeu choisi, où il retrouve les autres joueurs venus
 * pour le même mini-jeu. Dans un mini-jeu, la plaque de retour renvoie au
 * spawn.
 *
 * Avant chaque envoi, le joueur resynchronise le virus (voir
 * `src/game/virus.js`) : il emporte le top 20 du lobby qu'il quitte, et
 * `onPlayerJoin` le réinjectera dans le lobby d'arrivée. C'est ainsi que le
 * classement se répand d'un mini-jeu à l'autre.
 *
 * API utilisées (vérifiées dans la doc officielle) :
 *   api.getVariation()                        -> nom de la variation courante
 *   api.matchmakeToVariation(playerId, name)  (name : [A-Za-z0-9_-], 1-32)
 *   api.setPosition(entityId, x, y, z)        (arrivée dans la variation)
 *   api.setClientOption(playerId, option, value)  (titre de la variation)
 *   api.sendMessage(playerId, message)
 *
 * Si les variations ne sont pas disponibles dans ce monde (fonction absente),
 * l'envoi devient une simple téléportation dans le même monde : le jeu reste
 * utilisable, les joueurs ne sont juste pas séparés par variation.
 */

import { PORTAL_COOLDOWN_MS, SPAWN, SPAWN_VARIATION } from "../config.js";
import { arrivalFor, minigameById, portalAt } from "../core/portals.js";
import * as virus from "./virus.js";

/* Dernier envoi par joueur (anti-rebond des plaques piétinées). */
const lastSentAt = new Map();

export function forget(playerId) {
  lastSentAt.delete(playerId);
}

export function currentVariation() {
  try {
    const variation = api.getVariation();
    return typeof variation === "string" && variation ? variation : SPAWN_VARIATION;
  } catch (_) {
    return SPAWN_VARIATION;
  }
}

export function variationsSupported() {
  return typeof api.matchmakeToVariation === "function";
}

function say(playerId, message) {
  try {
    api.sendMessage(playerId, message);
  } catch (_) {}
}

function teleport(playerId, spawn) {
  if (!spawn) return false;
  try {
    api.setPosition(playerId, spawn[0], spawn[1], spawn[2]);
    return true;
  } catch (_) {
    return false;
  }
}

function applyTitle(playerId, title) {
  if (!title) return;
  try {
    api.setClientOption(playerId, "customVariationTitle", title);
  } catch (_) {}
}

/**
 * Envoie un joueur dans une variation. Resynchronise le virus AVANT le
 * départ, pour qu'il transporte le top du lobby actuel vers le lobby
 * d'arrivée. Renvoie true si l'envoi a été demandé.
 *
 * L'anti-rebond n'est PAS appliqué ici : il ne concerne que les plaques
 * piétinées (`onStand`). Un envoi explicite (commande, API publique) est un
 * geste volontaire et doit toujours passer.
 */
function sendToVariation(playerId, variation, fallbackSpawn, fallbackMessage) {
  lastSentAt.set(playerId, Date.now());

  virus.syncPlayer(playerId);

  if (variationsSupported()) {
    try {
      api.matchmakeToVariation(playerId, variation);
      return true;
    } catch (_) {
      return false;
    }
  }
  /* Variations indisponibles : téléportation dans le même monde. */
  if (teleport(playerId, fallbackSpawn)) {
    if (fallbackMessage) say(playerId, fallbackMessage);
    return true;
  }
  return false;
}

/** Envoie un joueur dans le mini-jeu `id` (ou renvoie false si inconnu). */
export function enterMinigame(playerId, id) {
  const game = minigameById(id);
  if (!game) return false;
  return sendToVariation(
    playerId,
    game.variation,
    game.spawn,
    "Variations indisponibles : téléporté dans le mini-jeu " + game.title + " (même monde).",
  );
}

/** Renvoie un joueur au spawn (variation "default"). */
export function enterSpawn(playerId) {
  return sendToVariation(
    playerId,
    SPAWN_VARIATION,
    SPAWN.spawn,
    "Variations indisponibles : téléporté au spawn (même monde).",
  );
}

/**
 * Arrivée dans une variation (appelée depuis `onPlayerJoin`, qui refire après
 * chaque changement de variation) : téléporte au point d'arrivée prévu et
 * pose le titre de la variation. Variation inconnue : on ne touche à rien.
 */
export function arrive(playerId) {
  const arrival = arrivalFor(currentVariation());
  if (!arrival) return false;
  applyTitle(playerId, arrival.title);
  return teleport(playerId, arrival.spawn);
}

/**
 * Une plaque vient d'être piétinée (`onBlockStandStart`) : envoie le joueur
 * dans le mini-jeu du portail, ou au spawn s'il est sur la plaque de retour.
 * Renvoie true si quelque chose a été déclenché.
 */
export function onStand(playerId, x, y, z) {
  const hit = portalAt(currentVariation(), x, y, z);
  if (!hit) return false;
  /* Anti-rebond : une plaque piétinée en boucle ne doit pas empiler les
   * envois pendant que le joueur se reconnecte dans l'autre variation. */
  const last = lastSentAt.get(playerId) || 0;
  if (Date.now() - last < PORTAL_COOLDOWN_MS) return false;
  if (hit.kind === "spawn") return enterSpawn(playerId);
  return enterMinigame(playerId, hit.minigame.id);
}
