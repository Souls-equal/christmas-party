/*
 * Le banc d'essai du bundle.
 *
 * `world-code/worldCode-v2.js` est chargé dans un contexte `vm` avec une fausse
 * `api` qui imite Bloxd : joueurs, bases (joueur et lobby), variations,
 * téléportations et messages. C'est exactement le fichier qui sera collé dans
 * Bloxd, exécuté avec les mêmes callbacks que le moteur.
 *
 * Limite assumée : la physique n'existe pas ici (les positions ne changent
 * que si le test les change). Ce banc vérifie la LOGIQUE du backend
 * (virus, portails, commandes), pas le rendu du moteur.
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const BUNDLE = path.join(ROOT, "worldCode.js");

/** Plain visible text for assertions, while retaining the original rich payload. */
export function visibleText(value) {
  if (Array.isArray(value)) return value.map(visibleText).join("");
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value && typeof value.str === "string") return value.str;
  return "";
}

/** Un monde Bloxd minimal pour le backend Christmas Party. */
export function createWorld(existingMobs = new Map()) {
  const state = {
    mobs: existingMobs,
    vehicles: new Map(), nextVehicle: 0, vehicleAttempts: [],
    failVehicleSpawnFor: new Set(), failMountFor: new Set(), failVehicleDespawn: false,
    mounted: new Map(), cameraDirections: new Map(), grounded: new Set(), raceFloor: false,
    meshes: new Map(), nextMesh: 0, meshCreateCount: 0,
    failMeshAt: null, failMeshDelete: false, failMeshPosition: false, failMeshUpdate: false,
    failEntityScan: false, failLobbyDbReads: false, cosmetics: new Map(),
    giftFloor: false, sounds: [], particles: [], failParticles: false, rejectCustomParticles: false, rejectParticlePresets: false, particleAttempts: [],
    blocks: new Map(),
    blockWrites: [],
    unloadedChunks: new Set(),
    failedBlockWrites: new Set(),
    nextMob: existingMobs.size,
    failSpawns: false,
    failSpawnFor: new Set(),
    unloadedNpcPositions: new Set(),
    failAiFor: new Set(),
    failRotationFor: new Set(),
    rotationCalls: [],
    rejectNullAi: false,
    failSettingFor: new Set(),
    failMobList: false,
    spawnAttempts: [],
    shopItems: new Map(), shopCategories: new Map(), failShopFor: new Set(),
    players: new Map(), // playerId -> { name, dbId, pos }
    lobbyDb: new Map(),
    playerDb: new Map(), // playerId -> Map(key -> value)
    variation: "default",
    failVariation: false,
    matchmakes: [], // [playerId, variation]
    maxPlayerCalls: [], failMaxPlayers: false,
    kickCalls: [], failKickFor: new Set(), protectedKickFor: new Set(),
    messages: [], // [playerId, message]
    topRightHelpers: [], failTopRightHelper: false,
    logs: [],
    now: 1_700_000_000_000,
    random: 0,
    failPlayerDbFor: new Set(),
    failLobbyDbWrites: false,
    unavailablePlayerDbId: new Set(),
    gamemodes: new Map(),
    failGamemodeFor: new Set(), failForceRespawnFor: new Set(),
    failGamemodeReadsFor: new Set(), failPositionReadsFor: new Set(), failHealthReadsFor: new Set(), failPlayerPositionFor: new Set(),
    ignoreGamemodeFor: new Set(),
    velocities: new Map(),
    impulses: [],
    heldItems: new Map(), selectedSlots: new Map(), failSlotWritesFor: new Set(), fullInventories: new Set(),
    facing: new Map(),
    failGiveFor: new Set(),
    failRemoveFor: new Set(),
    failImpulseFor: new Set(),
    entitySettings: new Map(),
    entitySettingCalls: [],
    items: [],
    inventories: new Map(),
    clearInventoryCalls: [],
    failClearFor: new Set(),
    arrows: new Map(), failSetArrowFor: new Set(), failClearArrowFor: new Set(), failInventoryReadsFor: new Set(),
    effects: [],
    failEffectsFor: new Set(), failRemoveEffectsFor: new Set(), failEffectReadsFor: new Set(), effectLevels: new Map(),
    removedEffects: [],
    clientOptions: [], // [playerId, option, value]
    failMusicReadsFor: new Set(),
    failMusicWritesFor: new Set(),
  };

  const api = {
    log(message) {
      state.logs.push(String(message));
    },

    /* --- per-player achievement shop --- */
    createShopItemForPlayer(id, category, key, item) {
      if (state.failShopFor.has(id)) throw new Error("shop unavailable");
      state.shopItems.set([id,category,key].join("|"), structuredClone(item));
    },
    configureShopCategoryForPlayer(id, category, config) {
      if (state.failShopFor.has(id)) throw new Error("shop unavailable");
      state.shopCategories.set([id,category].join("|"), structuredClone(config));
    },
    /* --- bases --- */
    getLobbyDbValue(k) {
      if (state.failLobbyDbReads) throw new Error("lobby db read failed");
      return state.lobbyDb.has(k) ? state.lobbyDb.get(k) : null;
    },
    setLobbyDbValue(k, v) {
      if (state.failLobbyDbWrites) throw new Error("lobby db failed");
      state.lobbyDb.set(k, v);
    },
    deleteLobbyDbValue(k) {
      state.lobbyDb.delete(k);
    },
    getPlayerDbValue(playerId, k) {
      if (state.failPlayerDbFor.has(playerId)) throw new Error("player db failed");
      const bucket = state.playerDb.get(playerId);
      return bucket && bucket.has(k) ? bucket.get(k) : null;
    },
    setPlayerDbValue(playerId, k, v) {
      if (state.failPlayerDbFor.has(playerId)) throw new Error("player db failed");
      if (!state.playerDb.has(playerId)) state.playerDb.set(playerId, new Map());
      state.playerDb.get(playerId).set(k, v);
    },
    deletePlayerDbValue(playerId, k) {
      const bucket = state.playerDb.get(playerId);
      if (bucket) bucket.delete(k);
    },
    getPlayerDbId(playerId) {
      if (state.unavailablePlayerDbId.has(playerId)) return null;
      const found = state.players.get(playerId);
      return found ? found.dbId : null;
    },

    /* --- NPC --- */
    getMobIds() { if (state.failMobList) throw new Error("mob list failed"); return Array.from(state.mobs.keys()); },
    despawnMob(id) { state.mobs.delete(id); },
    isBlockInLoadedChunk(x, y, z) { return !state.unloadedNpcPositions.has([x, y, z].join(",")) && !state.unloadedChunks.has([Math.floor(x / 32), Math.floor(y / 32), Math.floor(z / 32)].join(",")); },
    getBlock(x, y, z) {
      if (!api.isBlockInLoadedChunk(x, y, z)) return "Unloaded";
      return state.blocks.get([x, y, z].join(",")) || ((state.giftFloor && y === 1) || (state.raceFloor && y === 1058) ? "Stone" : "Air");
    },
    getBlockTypesPlayerStandingOn(id) { return state.grounded.has(id) ? ["Ice"] : []; },
    attemptSpawnVehicle(type, x, y, z, opts) {
      state.vehicleAttempts.push({ type, pos: [x, y, z], opts });
      if (state.failVehicleSpawnFor.has(opts.spawnerId)) return null;
      const id = "kart-" + (++state.nextVehicle);
      state.vehicles.set(id, { type, pos: [x, y, z], owner: opts.spawnerId, heading: 0 });
      return id;
    },
    setPlayerVehicle(id, kart) {
      if (state.failMountFor.has(id)) throw new Error("mount failed");
      if (!state.vehicles.has(kart)) throw new Error("missing kart");
      const previous = state.mounted.get(id);
      if (previous && previous !== kart) sandbox.onPlayerExitedVehicle?.(id, "White Kart", previous);
      for (const [occupant, occupiedKart] of state.mounted) if (occupant !== id && occupiedKart === kart) {
        state.mounted.delete(occupant);
        sandbox.onPlayerExitedVehicle?.(occupant, "White Kart", kart);
      }
      state.mounted.set(id, kart);
      state.players.get(id).pos = state.vehicles.get(kart).pos.slice();
      sandbox.onPlayerEnteredVehicle?.(id, "White Kart", kart);
    },
    exitPlayerVehicle(id) {
      const kart = state.mounted.get(id);
      state.mounted.delete(id);
      if (kart) sandbox.onPlayerExitedVehicle?.(id, "White Kart", kart);
    },
    despawnVehicle(kart) {
      if (state.failVehicleDespawn) throw new Error("despawn failed");
      for (const [id, owned] of state.mounted) if (owned === kart) api.exitPlayerVehicle(id);
      state.vehicles.delete(kart);
      sandbox.onVehicleDespawned?.(kart, "White Kart");
    },
    setCameraDirection(id, dir) { state.cameraDirections.set(id, Array.from(dir)); },
    getEntityHeading(id) { return state.vehicles.get(id)?.heading ?? 0; },
    getBlockSolidity(x, y, z) { return !["Air", "Water"].includes(api.getBlock(x, y, z)); },
    getPlayerCosmetic(id, part) { return state.cosmetics.get(id)?.[part] || null; },
    attemptCreateMeshEntity(type, opts, name) {
      state.meshCreateCount++;
      if (state.meshCreateCount === state.failMeshAt) return null;
      const id = "mesh-" + (++state.nextMesh);
      state.meshes.set(id, { type, opts, name, pos: [0, 0, 0] });
      return id;
    },
    updateMeshEntity(id, type, opts) {
      if (state.failMeshUpdate) throw new Error("mesh update failed");
      const mesh = state.meshes.get(id); if (mesh) { mesh.type = type; mesh.opts = opts; }
    },
    deleteMeshEntity(id) {
      if (state.failMeshDelete) throw new Error("mesh delete failed");
      const result = state.meshes.delete(id);
      if (result) sandbox.onEntityDeleted?.(id, "MeshEntity");
      return result;
    },
    getEntitiesInRect(min, max) {
      if (state.failEntityScan) throw new Error("entity scan failed");
      return [...state.players, ...state.meshes, ...state.mobs].filter(([, p]) => p.pos.every((v, i) => v >= min[i] && v <= max[i])).map(([id]) => id);
    },
    playParticleEffect(opts, clientPredictedBy) {
      state.particleAttempts.push({ opts, clientPredictedBy });
      if (state.failParticles || (state.rejectCustomParticles && !opts.presetId) || (state.rejectParticlePresets && opts.presetId)) throw new Error("particles failed");
      state.particles.push(opts);
    },
    sendTopRightHelper(playerId, icon, text, opts) {
      if (state.failTopRightHelper) throw new Error("helper failed");
      state.topRightHelpers.push({ playerId, icon, text, opts });
    },
    broadcastSound(name, volume, rate, settings) { state.sounds.push({ name, volume, rate, settings }); },
    playSound(id, name, volume, rate) { state.sounds.push({ id, name, volume, rate }); },
    getOtherEntitySetting(viewer, target, setting) {
      const key = viewer + ":" + target + ":" + setting, shared = target + ":" + setting;
      if (state.entitySettings.has(key)) return state.entitySettings.get(key);
      if (state.entitySettings.has(shared)) return state.entitySettings.get(shared);
      return setting === "nameTagInfo" ? null : {};
    },
    setOtherEntitySetting(viewer, target, setting, value) { state.entitySettings.set(viewer + ":" + target + ":" + setting, value); },
    scalePlayerMeshNodes(id, map) { state.entitySettings.set(id + ":meshScaling", map); },
    setBlock(x, y, z, block) {
      const key = [x, y, z].join(",");
      if (!api.isBlockInLoadedChunk(x, y, z) || state.failedBlockWrites.has(key)) throw new Error("block write failed");
      state.blocks.set(key, block);
      state.blockWrites.push([x, y, z, block]);
    },
    getEntityType(id) { return state.mobs.get(id)?.type || "Player"; },
    attemptSpawnMob(type, x, y, z, opts) {
      state.spawnAttempts.push(opts.name);
      if (state.failSpawnFor.has(opts.name)) throw new Error("spawn failed");
      if (state.failSpawns) return null;
      const id = "mob-" + (++state.nextMob);
      state.mobs.set(id, { type, name: opts.name, pos: [x, y, z], opts, ai: null });
      return id;
    },
    setEntityRotation(id, x, y, z) {
      if (state.failRotationFor.has((state.mobs.get(id) || state.meshes.get(id))?.name)) throw new Error("rotation failed");
      state.rotationCalls.push([id, x, y, z]);
      const entity = state.mobs.get(id) || state.meshes.get(id) || state.vehicles.get(id);
      if (entity) entity.rotation = [x, y, z];
    },
    setMobAiState(id, aiState, params, opts) {
      if (state.failAiFor.has(state.mobs.get(id)?.name) || (state.rejectNullAi && params === null)) throw new Error("AI failed");
      state.mobs.get(id).ai = [aiState, params, opts];
    },

    /* --- joueurs / variations --- */
    setMaxPlayers(softMaxPlayers, maxPlayers) {
      if (state.failMaxPlayers) throw new Error("setMaxPlayers failed");
      state.maxPlayerCalls.push([softMaxPlayers, maxPlayers]);
    },
    getPlayerIds() {
      return Array.from(state.players.keys());
    },
    getEntityName(id) {
      const found = state.players.get(id) || state.mobs.get(id) || state.meshes.get(id);
      return found ? found.name : String(id);
    },
    kickPlayer(id, reason) {
      state.kickCalls.push([id, reason]);
      if (state.failKickFor.has(id)) throw new Error("kick failed");
      if (state.protectedKickFor.has(id)) return;
      sandbox.onPlayerLeave(id);
      state.players.delete(id);
    },
    getVariation() {
      if (state.failVariation) throw new Error("variation failed");
      return state.variation;
    },
    matchmakeToVariation(playerId, varname) {
      state.matchmakes.push([playerId, varname]);
    },
    getPosition(id) {
      if (state.failPositionReadsFor.has(id)) throw new Error("position read failed");
      const found = state.players.get(id) || state.mobs.get(id) || state.vehicles.get(id);
      return found ? found.pos.slice() : null;
    },
    setPosition(id, x, y, z) {
      const found = state.players.get(id) || state.meshes.get(id) || state.vehicles.get(id);
      if (!found) return;
      if (state.meshes.has(id) && state.failMeshPosition) throw new Error("mesh position failed");
      if (state.players.has(id) && state.failPlayerPositionFor.has(id)) throw new Error("player position failed");
      if (Array.isArray(x)) found.pos = [x[0], x[1], x[2]];
      else found.pos = [x, y, z];
      if (state.vehicles.has(id)) for (const [player, kart] of state.mounted) {
        if (kart === id && state.players.has(player)) state.players.get(player).pos = found.pos.slice();
      }
    },
    setPlayerGamemode(playerId, mode) {
      if (state.failGamemodeFor.has(playerId + ":" + mode)) throw new Error("gamemode failed");
      if (!state.ignoreGamemodeFor.has(playerId + ":" + mode)) state.gamemodes.set(playerId, mode);
    },
    getPlayerGamemode(playerId) {
      if (state.failGamemodeReadsFor.has(playerId)) throw new Error("gamemode read failed");
      return state.gamemodes.get(playerId) || "survival";
    },
    setVelocity(id, x, y, z) { state.velocities.set(id, [x, y, z]); },
    getVelocity(id) { return state.velocities.get(id) || [0, 0, 0]; },
    applyImpulse(id, x, y, z) {
      if (state.failImpulseFor.has(id)) throw new Error("impulse failed");
      state.impulses.push([id, x, y, z]);
    },
    getHeldItem(id) {
      if (state.heldItems.has(id)) return state.heldItems.get(id);
      const item = (state.inventories.get(id) || [])[0];
      return item ? { name: item.item, amount: item.amount } : null;
    },
    setSelectedInventorySlotI(id, slot) { state.selectedSlots.set(id, slot); },
    getSelectedInventorySlotI(id) { return state.selectedSlots.get(id) ?? 0; },
    getItemSlot(id, index) {
      const item = (state.inventories.get(id) || [])[index];
      return item ? { name: item.item, amount: item.amount, attributes: item.attrs || {} } : null;
    },
    setItemSlot(id, index, name, amount, attrs, tellClient) {
      if (state.failSlotWritesFor.has(id)) throw new Error("slot write failed");
      const items = state.inventories.get(id) || [];
      items[index] = name === "Air" ? null : { item: name, amount, attrs };
      state.inventories.set(id, items);
    },
    getInventoryItemAmount(id, name) {
      if (state.failInventoryReadsFor.has(id)) throw new Error("inventory read failed");
      return (state.inventories.get(id) || []).reduce((sum, item) => sum + (item?.item === name ? item.amount : 0), 0);
    },
    getPlayerTargetInfo(id) { return state.targets?.get(id) || null; },
    getPlayerFacingInfo(id) { return { dir: state.facing.get(id) || [1, 0, 0] }; },
    isAlive(id) { return state.players.get(id)?.alive ?? false; },
    forceRespawn(id, pos) {
      const player = state.players.get(id); if (!player) throw new Error("unknown player");
      if (state.failForceRespawnFor.has(id)) throw new Error("force respawn failed");
      player.alive = true; player.pos = Array.from(pos);
    },
    getHealth(id) { if (state.failHealthReadsFor.has(id)) throw new Error("health read failed"); return state.players.get(id)?.health ?? null; },
    setHealth(id, health) { state.players.get(id).health = health; return true; },
    setTargetedPlayerSettingForEveryone(targetId, setting, value, includeNewJoiners) {
      if (state.failSettingFor.has((state.mobs.get(targetId)?.name || state.meshes.get(targetId)?.name) + ":" + setting)) throw new Error("setting failed");
      state.entitySettings.set(targetId + ":" + setting, value);
      state.entitySettingCalls.push({ targetId, setting, value, includeNewJoiners });
    },
    clearInventory(playerId) {
      state.clearInventoryCalls.push(playerId);
      if (state.failClearFor.has(playerId)) throw new Error("échec du clearInventory");
      state.inventories.set(playerId, []);
    },
    giveItem(playerId, item, amount, attrs) {
      if (state.failGiveFor.has(playerId)) throw new Error("give item failed");
      if (state.fullInventories.has(playerId)) return 0;
      state.items.push([playerId, item, amount, attrs]);
      if (!state.inventories.has(playerId)) state.inventories.set(playerId, []);
      const inventory = state.inventories.get(playerId);
      if (state.variation === "gift_factory") {
        const existing = inventory.find(entry => entry && entry.item === item && JSON.stringify(entry.attrs || {}) === JSON.stringify(attrs || {}));
        if (existing) existing.amount += amount;
        else {
          const empty = inventory.findIndex(entry => !entry);
          if (empty >= 0) inventory[empty] = { item, amount, attrs };
          else inventory.push({ item, amount, attrs });
        }
      } else inventory.push({ item, amount, attrs });
      return amount;
    },
    removeItemName(playerId, itemName, amount) {
      if (state.failRemoveFor.has(playerId)) throw new Error("remove item failed");
      const items = state.inventories.get(playerId) || [];
      for (let i = 0; i < items.length && amount > 0;) {
        const item = items[i];
        if (!item || item.item !== itemName) { i++; continue; }
        const removed = Math.min(amount, item.amount);
        item.amount -= removed; amount -= removed;
        if (item.amount <= 0) items.splice(i, 1); else i++;
      }
    },
    setDirectionArrow(playerId, id, pos, text, showDistance, style) {
      if (state.failSetArrowFor.has(playerId + ":" + id)) throw new Error("arrow set failed");
      state.arrows.set(playerId + ":" + id, { playerId, id, pos: Array.from(pos), text, showDistance, style });
    },
    clearDirectionArrow(playerId, id) {
      if (state.failClearArrowFor.has(playerId + ":" + id)) throw new Error("arrow clear failed");
      state.arrows.delete(playerId + ":" + id);
    },
    getClientOption(playerId, option) {
      if (option === "music" && state.failMusicReadsFor.has(playerId)) throw new Error("music read failed");
      const options = state.clientOptions.filter(([id, key]) => id === playerId && key === option);
      if (options.length) return options.at(-1)[2];
      if (option === "music") return null;
      return ({ speedMultiplier: 1, jumpAmount: 8, maxHealth: 100, healthRegenAmount: 0.05, horizontalKnockbackMultiplier: 1, verticalKnockbackMultiplier: 1, autoRespawn: false, secsToRespawn: 5, canPickUpItems: true, gameCamera: { mode: "default" } })[option] ?? "";
    },
    setClientOptionToDefault(playerId, option) {
      if (option === "music" && state.failMusicWritesFor.has(playerId)) throw new Error("music write failed");
      const value = option === "music" ? null : ({ speedMultiplier: 1, jumpAmount: 8, maxHealth: 100, healthRegenAmount: 0.05, horizontalKnockbackMultiplier: 1, verticalKnockbackMultiplier: 1, autoRespawn: false, secsToRespawn: 5, canPickUpItems: true, gameCamera: { mode: "default" } })[option] ?? "";
      state.clientOptions.push([playerId, option, value]);
    },
    getEffectLevel(playerId, name) {
      const key = playerId + ":" + name;
      if (state.failEffectReadsFor.has(key)) throw new Error("effect read failed");
      const effect = state.effectLevels.get(key);
      if (!effect || (effect.expires !== null && state.now >= effect.expires)) return 0;
      return effect.level;
    },
    applyEffect(playerId, name, duration, opts) {
      if (state.failEffectsFor.has(playerId + ":" + name)) throw new Error("effect failed");
      state.effects.push({ playerId, name, duration, opts, at: state.now });
      state.effectLevels.set(playerId + ":" + name, { level: opts?.inbuiltLevel ?? 1, expires: duration == null ? null : state.now + duration });
    },
    removeEffect(playerId, name) {
      if (state.failRemoveEffectsFor.has(playerId + ":" + name)) throw new Error("effect removal failed");
      state.effectLevels.delete(playerId + ":" + name); state.removedEffects.push([playerId, name]);
    },
    setClientOption(playerId, option, value) {
      if (option === "music" && state.failMusicWritesFor.has(playerId)) throw new Error("music write failed");
      if (option === "rightInfoText") throw new Error("Option invalide : utiliser RightInfoText");
      state.clientOptions.push([playerId, option, value]);
    },
    sendMessage(playerId, message) {
      state.messages.push([playerId, message]);
    },
    broadcastMessage(message) {
      state.messages.push(["*", message]);
    },
  };

  class FakeDate extends Date { static now() { return state.now; } }
  const fakeMath = Object.create(Math);
  fakeMath.random = () => state.randomSequence?.length ? state.randomSequence.shift() : state.random;
  const sandbox = { api, console, Date: FakeDate, Math: fakeMath };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(BUNDLE, "utf8"), sandbox, { filename: "worldCode-v2.js" });

  return {
    state,
    callbacks: sandbox,
    api: sandbox.ChristmasParty,

    advance(ms) { state.now += ms; sandbox.tick(); },
    reload() { vm.runInContext(fs.readFileSync(BUNDLE, "utf8"), sandbox, { filename: "worldCode-v2.js" }); },
    setPosition(playerId, pos) { state.players.get(playerId).pos = pos.slice(); },
    option(playerId, name) {
      const options = state.clientOptions.filter(([id, option]) => id === playerId && option === name);
      return options.length ? options[options.length - 1][2] : undefined;
    },
    removePlayer(playerId) {
      sandbox.onPlayerLeave(playerId);
      state.players.delete(playerId);
    },

    addPlayer(playerId, name, dbId, pos) {
      state.players.set(playerId, {
        name,
        alive: true,
        health: 100,
        dbId: dbId || "db-" + playerId,
        pos: pos ? pos.slice() : [99, 99, 99],
      });
    },

    /** Change la variation courante, comme le ferait le moteur après un
     * matchmaking, puis refire `onPlayerJoin` pour ce joueur. */
    joinInVariation(playerId, variation) {
      state.variation = variation;
      sandbox.onPlayerJoin(playerId);
    },

    setVariation(variation) {
      state.variation = variation;
    },

    /** Simule un nouveau lobby : la base du lobby repart de zéro, la base
     * des joueurs (elle, partagée) reste telle quelle. */
    newLobby() {
      state.lobbyDb.clear();
    },

    /** Le chat reçu par un joueur, en une seule chaîne. */
    text(playerId) {
      return state.messages
        .filter(([id]) => id === playerId)
        .map(([, message]) => visibleText(message))
        .join("\n");
    },

    playerDb(playerId, key) {
      const bucket = state.playerDb.get(playerId);
      return bucket && bucket.has(key) ? bucket.get(key) : null;
    },

    lobbyDb(key) {
      return state.lobbyDb.has(key) ? state.lobbyDb.get(key) : null;
    },
  };
}
