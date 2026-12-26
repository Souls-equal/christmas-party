/* Automatic rotation World Code — one actual Bloxd lobby, no variations. */
import * as achievements from "./game/achievements.js";
import * as christmasParkour from "./game/christmasParkour.js";
import * as giftRain from "./game/giftRain.js";
import * as giftFactory from "./game/giftFactory.js";
import * as hideSeek from "./game/hideSeek.js";
import * as iceFloor from "./game/iceFloor.js";
import * as music from "./game/music.js";
import * as podium from "./game/podium.js";
import * as presentPanic from "./game/presentPanic.js";
import * as rotation from "./game/rotation.js";
import * as roundResults from "./game/roundResults.js";
import * as snowRace from "./game/snowRace.js";
import * as snowballFight from "./game/snowballFight.js";
import * as virus from "./game/virus.js";
import * as oldNpcs from "./game/removeLegacyNpcs.js";
import { C, text } from "./game/ui.js";

rotation.init({ snowball_fight: snowballFight, christmas_parkour: christmasParkour,
  ice_floor: iceFloor, gift_rain: giftRain, gift_factory: giftFactory,
  hide_seek: hideSeek, snow_race: snowRace, present_panic: presentPanic });
const errors = new Set(), knownPlayers = new Set();
function safe(label, fn) {
  try { return fn(); } catch (e) {
    if (!errors.has(label)) { errors.add(label); try { api.log("[Rotation] " + label + ": " + (e?.message || String(e))); } catch (_) {} }
    return undefined;
  }
}
tick = () => {
  safe("discover players", () => {
    const ids = api.getPlayerIds();
    if (Array.isArray(ids)) for (const id of ids) if (!knownPlayers.has(id)) onPlayerJoin(id);
  });
  safe("rotation", () => rotation.tick());
  safe("parkour cleanup", () => christmasParkour.maintenance());
  safe("race cleanup", () => snowRace.maintenance());
  safe("gift rain cleanup", () => giftRain.maintenance());
  safe("gift factory cleanup", () => giftFactory.maintenance());
  safe("achievements", () => achievements.tick());
  safe("music", () => music.tick());
  safe("podium", () => podium.tick());
  safe("old NPCs", () => oldNpcs.tick());
};
onClose = () => {
  safe("close rotation", () => rotation.close());
  safe("close podium", () => podium.close());
};
onPlayerJoin = id => {
  if (knownPlayers.has(id)) return;
  knownPlayers.add(id);
  safe("join inventory", () => api.setClientOption(id, "useFullInventory", false));
  safe("achievements join", () => achievements.join(id));
  safe("pending points", () => roundResults.claimPending(id));
  const top = safe("leaderboard sync", () => virus.syncPlayer(id));
  safe("rotation join", () => rotation.join(id));
  safe("music join", () => music.join(id));
  safe("leaderboard show", () => virus.showTop(id, top));
  safe("podium", () => podium.ensure());
};
onPlayerLeave = id => {
  knownPlayers.delete(id);
  safe("rotation leave", () => rotation.leave(id));
  safe("achievements leave", () => achievements.leave(id));
  safe("music leave", () => music.leave(id));
};
onPlayerChangeBlock = () => "preventChange";
onBlockStandStart = (id,x,y,z) => {
  safe("parkour stand", () => christmasParkour.stand(id,x,y,z));
  safe("ice stand", () => iceFloor.stand(id,x,y,z));
};
onPlayerClick = (id,alt,x,y,z,block,target) => {
  safe("hide click", () => hideSeek.click(id,target));
  safe("factory click", () => giftFactory.click(id,alt,x,y,z,block,target));
  safe("ice click", () => iceFloor.click(id,target));
};
onPlayerToggledShopMenu = (id,open) => {
  safe("achievement shop", () => achievements.shopToggle(id,open));
  if (open) safe("vote shop", () => rotation.shopOpened(id));
};
onPlayerBoughtShopItem = (id,category,key) => {
  if (category === "game_vote") safe("vote", () => rotation.vote(id,category,key));
  else if (key === "lobbySpawn") safe("return to lobby", () => rotation.returnToLobby(id));
};
onPlayerClickUp = id => { safe("factory release", () => giftFactory.release(id)); };
onPlayerAttemptAltAction = (id,x,y,z,block,target) => safe("factory attempt", () => giftFactory.alt(id,x,y,z,block,target) ? "preventAction" : undefined);
onPlayerAltAction = (id,x,y,z,block,target) => { safe("factory alt", () => giftFactory.alt(id,x,y,z,block,target)); };
onPlayerChat = (id,message) => {
  const result = safe("factory chat", () => giftFactory.chat(id,message));
  if (result !== undefined) return result;
  return safe("staff chat", () => {
    const name = api.getEntityName(id), rank = name === "K4miNoK4mi" ? ["[OWNER]", C.gold] : name === "EPICOO00000" ? ["[DEV]", C.ice] : null;
    if (!rank) return;
    api.broadcastMessage([text(rank[0] + " ",rank[1],true), text(name + ": ","white"), text(String(message),"white")]);
    return false;
  });
};
onPlayerExitedVehicle = (id,type,vehicle) => { safe("exit kart", () => snowRace.exited(id,vehicle)); };
onPlayerEnteredVehicle = (id,type,vehicle) => { safe("enter kart", () => snowRace.entered(id,vehicle)); };
onVehicleDespawned = (id,type) => { safe("kart despawn", () => snowRace.despawned(id,type)); };
onEntityDeleted = id => { safe("podium deleted", () => podium.deleted(id)); };
onEntityCollision = (a,b) => { safe("hide collision", () => hideSeek.collision(a,b)); };
onPlayerDamagingOtherPlayer = (attacker,victim,damage,item,bodyPart,dbId,info) => safe("damage", () => {
  if (presentPanic.damage(attacker,victim,info) === 0 || snowRace.damage() === 0 || giftRain.damage() === 0 || giftFactory.damage() === 0 || iceFloor.damage() === 0) return 0;
  return snowballFight.damage(attacker,victim,damage,item,info);
});
onPlayerDamagingMob = id => safe("mob damage", () => snowballFight.damageMob(id));
onAttemptKillPlayer = (id,attacker) => safe("kill", () => snowballFight.attemptKill(id,attacker));
onPlayerKilledOtherPlayer = (attacker,victim,damage,item) => safe("snowball kill", () => snowballFight.killed(attacker,victim,item));
onRespawnRequest = id => safe("respawn", () => snowballFight.respawn(id));
onPlayerDropItem = (id,x,y,z,item) => safe("drop", () => presentPanic.drop(id) || giftFactory.drop(id,item) || iceFloor.drop(id,item) || snowballFight.drop(id,item));
onPlayerSwapInvenSlots = id => safe("present swap", () => presentPanic.move(id));
onPlayerMoveItemIntoIdxs = id => safe("present move", () => presentPanic.move(id));
onPlayerMoveItemOutOfInventory = id => safe("present remove", () => presentPanic.move(id));
playerCommand = (id, command) => safe("command", () => {
  const input = String(command || "").trim().replace(/^[!/]/, "").split(/\s+/);
  if (!["cp", "christmas", "christmasparty"].includes((input[0] || "").toLowerCase())) return;
  const action = (input[1] || "").toLowerCase();
  if (action === "spawn") rotation.returnToLobby(id);
  else if (action === "top") virus.showTop(id, virus.syncPlayer(id));
  else if (action === "score") virus.showScore(id);
  else api.sendMessage(id, "Commands: /cp spawn, /cp top, /cp score. Vote in the shop for the next game.");
  return true;
});
try {
  globalThis.RotationParty = { state: rotation.state };
  globalThis.ChristmasParty = {
    addScore: virus.addScore, setScore: virus.setScore, getScore: virus.getScore,
    sync: virus.syncPlayer, top(id) { roundResults.claimPending(id); const top = virus.syncPlayer(id); virus.showTop(id, top); return top; }
  };
} catch (_) {}
