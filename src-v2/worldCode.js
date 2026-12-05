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

import * as achievements from "./game/achievements.js";
import * as commands from "./game/commands.js";
import * as christmasParkour from "./game/christmasParkour.js";
import * as giftRain from "./game/giftRain.js";
import * as giftFactory from "./game/giftFactory.js";
import * as hideSeek from "./game/hideSeek.js";
import * as iceFloor from "./game/iceFloor.js";
import * as npcs from "./game/npcs.js";
import * as music from "./game/music.js";
import * as snowRace from "./game/snowRace.js";
import * as snowballFight from "./game/snowballFight.js";
import * as portals from "./game/portals.js";
import * as podium from "./game/podium.js";
import * as presentPanic from "./game/presentPanic.js";
import * as quickPlay from "./game/quickPlay.js";
import * as roundResults from "./game/roundResults.js";
import * as virus from "./game/virus.js";
import { C, notice, text } from "./game/ui.js";
import { MINIGAMES, SPAWN } from "./config.js";

// Keep the spawn/other variations untouched; each game exposes its own round state.
const quickPlayReaders = {
  snowball_fight: snowballFight.quickPlayState,
  christmas_parkour: christmasParkour.quickPlayState,
  ice_floor: iceFloor.quickPlayState,
  gift_rain: giftRain.quickPlayState,
  gift_factory: giftFactory.quickPlayState,
  hide_seek: hideSeek.quickPlayState,
  snow_race: snowRace.quickPlayState,
  present_panic: presentPanic.quickPlayState,
};
const quickPlayGames = Object.fromEntries(MINIGAMES.map(game => [game.variation, quickPlayReaders[game.id]]));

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
  try { achievements.tick(); } catch (error) { reportError("tick achievements", error); }
  try { christmasParkour.tick(); } catch (error) { reportError("tick Christmas Parkour", error); }
  try { presentPanic.tick(); } catch (error) { reportError("tick Present Panic", error); }
  try { music.tick(); } catch (error) { reportError("tick music", error); }
  try { podium.tick(); } catch (error) { reportError("tick podium", error); }
  try { npcs.tick(); } catch (error) { reportError("tick NPC", error); }
  try { snowRace.tick(); } catch (error) { reportError("tick Snow Race", error); }
  try { giftFactory.tick(); } catch (error) { reportError("tick Gift Factory", error); }
  try { giftRain.tick(); } catch (error) { reportError("tick Gift Rain", error); }
  try { iceFloor.tick(); } catch (error) { reportError("tick Ice Floor", error); }
  try { hideSeek.tick(); } catch (error) { reportError("tick Hide & Seek", error); }
  try { snowballFight.tick(); } catch (error) { reportError("tick Snowball Fight", error); }
  quickPlay.sync(quickPlayGames);
};

onClose = () => {
  try { christmasParkour.close(); } catch (error) { reportError("close Christmas Parkour", error); }
  try { presentPanic.close(); } catch (error) { reportError("close Present Panic", error); }
  try { giftFactory.close(); } catch (error) { reportError("close Gift Factory", error); }
  try { podium.close(); } catch (error) { reportError("close podium", error); }
  try { snowRace.close(); } catch (error) { reportError("close Snow Race", error); }
  try { giftRain.close(); } catch (error) { reportError("close Gift Rain", error); }
};

onPlayerJoin = (playerId) => {
  try {
    /* Chaque entrée en lobby, y compris après un changement de variation. */
    try { music.join(playerId); } catch (error) { reportError("arrivée musique", error); }
    try { api.clearInventory(playerId); }
    catch (error) { reportError("clearInventory", error); }
    try { api.setPlayerGamemode(playerId, "peacefuladventure"); }
    catch (error) { reportError("gamemode", error); }
    try { api.setClientOption(playerId, "useFullInventory", false); }
    catch (error) { reportError("inventaire", error); }
    /* 1. Le virus : le joueur contamine ce lobby et repart avec son top. */
    try { achievements.join(playerId); } catch (error) { reportError("arrival achievements", error); }
    roundResults.claimPending(playerId);
    const top = virus.syncPlayer(playerId);
    /* 2. L'arrivée : spawn, ou point d'arrivée du mini-jeu. */
    // Snowball Fight selects a collision-checked random arrival itself.
    portals.arrive(playerId, portals.currentVariation() !== "snowball_fight");
    try { christmasParkour.join(playerId); } catch (error) { reportError("arrival Christmas Parkour", error); }
    try { presentPanic.join(playerId); } catch (error) { reportError("arrival Present Panic", error); }
    try { snowRace.join(playerId); } catch (error) { reportError("arrival Snow Race", error); }
    try { giftFactory.join(playerId); } catch (error) { reportError("arrival Gift Factory", error); }
    try { giftRain.join(playerId); } catch (error) { reportError("arrival Gift Rain", error); }
    try { snowballFight.join(playerId); } catch (error) { reportError("arrivée Snowball Fight", error); }
    try { iceFloor.join(playerId); } catch (error) { reportError("arrivée Ice Floor", error); }
    try { hideSeek.join(playerId); } catch (error) { reportError("arrivée Hide & Seek", error); }
    /* 3. Le classement, en texte brut (backend seulement pour l'instant). */
    if (portals.currentVariation() === SPAWN.variation) {
      try { api.sendMessage(playerId, notice("fa-solid fa-gift", "WELCOME", "Choose a host to join a game!", C.gold)); }
      catch (error) { reportError("welcome", error); }
    }
    virus.showTop(playerId, top);
    try { podium.ensure(); } catch (error) { reportError("podium", error); }
    try { npcs.ensure(); } catch (error) { reportError("NPC", error); }
  } catch (error) {
    reportError("onPlayerJoin", error);
  } finally { quickPlay.sync(quickPlayGames); }
};

onPlayerLeave = (playerId) => {
  try {
    achievements.leave(playerId);
    music.leave(playerId);
    portals.forget(playerId);
    npcs.forget(playerId);
    christmasParkour.leave(playerId);
    presentPanic.leave(playerId);
    snowRace.leave(playerId);
    giftFactory.leave(playerId);
    giftRain.leave(playerId);
    iceFloor.leave(playerId);
    hideSeek.leave(playerId);
    snowballFight.leave(playerId);
  } catch (error) {
    reportError("onPlayerLeave", error);
  } finally { quickPlay.sync(quickPlayGames); }
};

// Protect player-initiated block changes in every variation. This callback
// is called before the engine commits a change; no API calls are needed.
onPlayerChangeBlock = (playerId, x, y, z, fromBlock, toBlock, droppedItem, fromBlockInfo, toBlockInfo, dropsPrevented) => {
  return "preventChange";
};

onBlockStandStart = (playerId, x, y, z) => {
  try {
    portals.onStand(playerId, x, y, z);
  } catch (error) {
    reportError("onBlockStandStart", error);
  }
  try { christmasParkour.stand(playerId, x, y, z); } catch (error) { reportError("Christmas Parkour stand", error); }
  try { iceFloor.stand(playerId, x, y, z); } catch (error) { reportError("Ice Floor stand", error); }
};

onPlayerClick = (playerId, wasAltClick, x, y, z, block, targetEId) => {
  try { npcs.click(playerId, targetEId); hideSeek.click(playerId, targetEId); }
  catch (error) { reportError("onPlayerClick", error); }
  try { giftFactory.click(playerId, wasAltClick, x, y, z, block, targetEId); }
  catch (error) { reportError("Gift Factory click", error); }
  try { iceFloor.click(playerId, targetEId); }
  catch (error) { reportError("Ice Floor click", error); }
};

onPlayerToggledShopMenu = (playerId, isOpen) => {
  try { achievements.shopToggle(playerId, isOpen); } catch (error) { reportError("achievement shop", error); }
};

// The shop item key (not its display name) selects the return action.
onPlayerBoughtShopItem = (playerId, categoryKey, itemKey, item, userInput) => {
  try {
    if (itemKey !== "lobbySpawn") return;
    if (api.getVariation() === SPAWN.variation) {
      api.setPosition(playerId, SPAWN.spawn[0], SPAWN.spawn[1], SPAWN.spawn[2]);
    } else {
      // Preserve leaderboard synchronization before leaving this lobby.
      portals.enterSpawn(playerId);
    }
  } catch (error) { reportError("onPlayerBoughtShopItem", error); }
};

onPlayerClickUp = (playerId) => {
  try { giftFactory.release(playerId); } catch (error) { reportError("Gift Factory release", error); }
};
onPlayerAttemptAltAction = (playerId, x, y, z, block, targetEId) => {
  try { if (giftFactory.alt(playerId, x, y, z, block, targetEId)) return "preventAction"; }
  catch (error) { reportError("Gift Factory attempt", error); }
};
onPlayerChat = (playerId, message) => {
  // Factory chat commands must remain private and keep their existing result.
  try {
    const result = giftFactory.chat(playerId, message);
    if (result !== undefined) return result;
  } catch (error) { reportError("Gift Factory chat", error); }
  // As in Dungeon Break, broadcast the composed chat and suppress the native
  // copy. broadcastMessage reaches everyone, regardless of the chat channel.
  try {
    const name = api.getEntityName(playerId);
    const rank = name === "K4miNoK4mi" ? ["[OWNER]", C.gold]
      : name === "EPICOO00000" ? ["[DEV]", C.ice] : null;
    if (!rank) return;
    api.broadcastMessage([
      text(rank[0] + " ", rank[1], true),
      text(name + ": ", "white"),
      text(String(message), "white"),
    ]);
    return false;
  } catch (error) { reportError("chat prefix", error); }
};
onPlayerAltAction = (playerId, x, y, z, block, targetEId) => {
  try { giftFactory.alt(playerId, x, y, z, block, targetEId); } catch (error) { reportError("Gift Factory alt", error); }
  try { npcs.click(playerId, targetEId); }
  catch (error) { reportError("onPlayerAltAction", error); }
};

onPlayerExitedVehicle = (playerId, vehicleType, vehicleId) => {
  try { snowRace.exited(playerId, vehicleId); } catch (error) { reportError("Snow Race exit kart", error); }
};
onPlayerEnteredVehicle = (playerId, vehicleType, vehicleId) => {
  try { snowRace.entered(playerId, vehicleId); } catch (error) { reportError("Snow Race enter kart", error); }
};
onVehicleDespawned = (vehicleId, vehicleType) => {
  try { snowRace.despawned(vehicleId); } catch (error) { reportError("Snow Race kart removed", error); }
};

onEntityDeleted = (entityId) => {
  try { podium.deleted(entityId); } catch (error) { reportError("podium entity deleted", error); }
};

onEntityCollision = (entityId, otherId) => {
  try { hideSeek.collision(entityId, otherId); }
  catch (error) { reportError("onEntityCollision", error); }
};

onPlayerDamagingMob = (playerId, mobId) => {
  try { if (npcs.isNpc(mobId) || snowballFight.damageMob(playerId) === "preventDamage") return "preventDamage"; }
  catch (error) { reportError("onPlayerDamagingMob", error); }
};

onPlayerDamagingOtherPlayer = (attacker, victim, damage, item, bodyPart, dbId, info) => {
  try {
    if (presentPanic.damage(attacker, victim, info) === 0) return 0;
    if (snowRace.damage() === 0) return 0;
    if (giftRain.damage() === 0) return 0;
    if (giftFactory.damage() === 0) return 0;
    const iceDamage = iceFloor.damage();
    if (iceDamage === 0) return 0;
    return snowballFight.damage(attacker, victim, damage, item, info);
  }
  catch (error) { reportError("onPlayerDamagingOtherPlayer", error); }
};
onAttemptKillPlayer = (id, attacker) => {
  try { return snowballFight.attemptKill(id, attacker); }
  catch (error) { reportError("onAttemptKillPlayer", error); }
};
onPlayerKilledOtherPlayer = (attacker, victim, damage, item) => {
  try { return snowballFight.killed(attacker, victim, item); }
  catch (error) { reportError("onPlayerKilledOtherPlayer", error); }
};
onRespawnRequest = (id) => {
  try { return snowballFight.respawn(id); }
  catch (error) { reportError("onRespawnRequest", error); }
};
onPlayerDropItem = (id, x, y, z, item) => {
  try { return presentPanic.drop(id) || giftFactory.drop(id, item) || iceFloor.drop(id, item) || snowballFight.drop(id, item); }
  catch (error) { reportError("onPlayerDropItem", error); }
};

onPlayerSwapInvenSlots = (id) => {
  try { return presentPanic.move(id); } catch (error) { reportError("Present Panic swap", error); }
};
onPlayerMoveItemIntoIdxs = (id) => {
  try { return presentPanic.move(id); } catch (error) { reportError("Present Panic move", error); }
};
onPlayerMoveItemOutOfInventory = (id) => {
  try { return presentPanic.move(id); } catch (error) { reportError("Present Panic move out", error); }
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
    roundResults.claimPending(playerId);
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
