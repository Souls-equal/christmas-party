/* Christmas Party — le leaderboard « virus-like » (partie qui parle à `api`).
 *
 * Principe, en une phrase : le top 20 voyage DANS la base du joueur, donc il
 * se répand tout seul d'un lobby à l'autre sans serveur central.
 *
 *   - chaque joueur n'a qu'UN score personnel, en base joueur ("cp.score") ;
 *   - chaque joueur transporte aussi le top 20 qu'il connaît, en base joueur
 *     ("cp.top") — c'est le virus ;
 *   - chaque lobby garde son propre top 20, en base lobby ("cp.top20").
 *
 * À chaque synchronisation (arrivée dans un lobby, passage par un portail,
 * changement de score), on fusionne les trois sources — top du lobby, top
 * transporté, soi-même — puis on réécrit le résultat aux deux endroits :
 * le lobby est contaminé, et le joueur repart avec la version la plus
 * fraîche. Un joueur qui a vu les champions d'un lobby les apporte dans le
 * suivant ; un lobby neuf reçoit les champions dès le premier visiteur.
 *
 * Pourquoi c'est nécessaire : la base du lobby est propre à chaque lobby
 * (chaque variation a la sienne), alors que la base du joueur est partagée
 * entre toutes les variations du jeu. Le joueur est donc le seul pont entre
 * les lobbies — d'où le virus.
 *
 * API utilisées (vérifiées dans la doc officielle) :
 *   api.getPlayerDbValue(playerId, key) / setPlayerDbValue(playerId, key, value)
 *   api.getLobbyDbValue(key)            / setLobbyDbValue(key, value)
 *   api.getPlayerDbId(playerId)         (identifiant permanent du joueur)
 *   api.getEntityName(entityId)         (pseudo affiché)
 *   api.sendMessage(playerId, message)
 */

import { noteScore } from "./achievements.js";
import { LOBBY_TOP_KEY, PLAYER_SCORE_KEY, PLAYER_TOP_KEY } from "../config.js";
import { mergeTop, normalizeScore, packTop, rankOf, unpackTop } from "../core/leaderboard.js";
import { C, icon, text } from "./ui.js";

/* ------------------------------------------------------------ lectures db */

function playerDbGet(playerId, key) {
  try {
    const value = api.getPlayerDbValue(playerId, key);
    return value === undefined ? null : value;
  } catch (_) {
    return null;
  }
}

function playerDbSet(playerId, key, value) {
  try {
    api.setPlayerDbValue(playerId, key, value);
    return true;
  } catch (_) {
    return false;
  }
}

function lobbyDbGet(key) {
  try {
    const value = api.getLobbyDbValue(key);
    return value === undefined ? null : value;
  } catch (_) {
    return null;
  }
}

function lobbyDbSet(key, value) {
  try {
    api.setLobbyDbValue(key, value);
    return true;
  } catch (_) {
    return false;
  }
}

/** Identifiant permanent du joueur (clé du top). Repli sur le pseudo si la
 * base ne fournit pas d'identifiant : mieux vaut un doublon qu'une perte. */
export function playerKey(playerId) {
  try {
    const dbId = api.getPlayerDbId(playerId);
    if (dbId !== null && dbId !== undefined && String(dbId) !== "") return String(dbId);
  } catch (_) {}
  return "name:" + playerName(playerId);
}

export function playerName(playerId) {
  try {
    return String(api.getEntityName(playerId) || "");
  } catch (_) {
    return "";
  }
}

/** Le score personnel du joueur (0 s'il n'a jamais joué). */
export function getScore(playerId) {
  return normalizeScore(playerDbGet(playerId, PLAYER_SCORE_KEY));
}

/** Le top 20 que le joueur transporte avec lui (le virus). */
export function carriedTop(playerId) {
  return unpackTop(playerDbGet(playerId, PLAYER_TOP_KEY));
}

/** Le top 20 de CE lobby. */
export function lobbyTop() {
  return unpackTop(lobbyDbGet(LOBBY_TOP_KEY));
}

/* ------------------------------------------------------- synchronisation */

/**
 * Fusionne top du lobby + top transporté + soi-même, réécrit aux deux
 * endroits, et renvoie le top résultant. C'est LE geste du virus : il est
 * appelé à l'arrivée dans un lobby, avant un changement de variation, et à
 * chaque changement de score.
 */
export function syncPlayer(playerId) {
  const self = { id: playerKey(playerId), name: playerName(playerId), score: getScore(playerId) };
  // A live player's own score is authoritative when it is known to be zero.
  // Remove stale positive copies from both sources; never infer zero from a
  // failed DB read, as that would erase a valid existing record.
  const zeroIds = new Set();
  let ids = [playerId];
  try {
    const online = api.getPlayerIds();
    if (Array.isArray(online)) ids = [...new Set([playerId, ...online])];
  } catch (_) {}
  for (const id of ids) try {
    if (normalizeScore(api.getPlayerDbValue(id, PLAYER_SCORE_KEY)) !== 0) continue;
    const key = id === playerId ? self.id : playerKey(id);
    if (key !== "name:") zeroIds.add(key);
  } catch (_) {} // Unavailable player DB is not evidence of a zero score.
  const eligible = (top) => top.filter((entry) => !zeroIds.has(entry.id));
  const merged = mergeTop(eligible(lobbyTop()), eligible(carriedTop(playerId)), eligible([self]));
  const packed = packTop(merged);
  lobbyDbSet(LOBBY_TOP_KEY, packed);
  playerDbSet(playerId, PLAYER_TOP_KEY, packed);
  return merged;
}

/**
 * Définit le score personnel du joueur, puis resynchronise le virus (son
 * entrée dans le top est mise à jour dans ce lobby et dans ce qu'il
 * transporte). C'est le point d'entrée des futurs mini-jeux.
 * Renvoie le nouveau score.
 */
export function setScore(playerId, value) {
  const score = normalizeScore(value);
  if (playerDbSet(playerId, PLAYER_SCORE_KEY, score)) noteScore(playerId, score);
  syncPlayer(playerId);
  return score;
}

/** Ajoute (ou retire, si négatif) des points au score, puis resynchronise. */
export function addScore(playerId, delta) {
  const amount = Number(delta);
  const change = Number.isFinite(amount) ? Math.floor(amount) : 0;
  return setScore(playerId, getScore(playerId) + change);
}

/* ------------------------------------------------------------- affichage */

/** Show the actual top twenty, without adding placeholder players. */
export function showTop(playerId, top) {
  const list = Array.isArray(top) ? mergeTop(top) : syncPlayer(playerId);
  try {
    api.sendMessage(playerId, [icon("fa-solid fa-trophy", C.gold), text("  CHRISTMAS PARTY  ", C.gold, true), text("|  Top 20", C.ice, true)]);
    if (list.length === 0) {
      api.sendMessage(playerId, [text("No scores yet. Be the first!", C.muted)]);
      return;
    }
    for (let i = 0; i < list.length; i++) {
      const rankColor = [C.gold, C.silver, C.bronze][i] || C.ice;
      api.sendMessage(playerId, [text((i + 1) + ". ", rankColor, true), text(list[i].name, C.snow, true), text(" - ", C.muted), text(list[i].score, C.mint, true)]);
    }
  } catch (_) {}
}

/** Show the player's score and their position when present in the top. */
export function showScore(playerId) {
  const top = syncPlayer(playerId);
  const score = getScore(playerId);
  const rank = rankOf(top, playerKey(playerId));
  try {
    const message = [icon("fa-solid fa-star", C.gold), text("  Your score: ", C.snow), text(score, C.mint, true)];
    if (rank > 0) message.push(text("  |  Top 20 rank: ", C.muted), text("#" + rank, C.gold, true));
    api.sendMessage(playerId, message);
  } catch (_) {}
}
