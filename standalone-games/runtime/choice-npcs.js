/* Configurable NPCs for choosing participation, lobby or spectating.
 * An adapter must interpret the chosen action and manage teleport/modes.
 * Configuration must name a unique owner prefix and three separate positions. */
import { PARTICIPATE, LOBBY, SPECTATE } from "../core/session.js";
const actions = [PARTICIPATE, LOBBY, SPECTATE];
const descriptions = {
  [PARTICIPATE]: ["Join the next round", "Play in the next round"],
  [LOBBY]: ["Stay in the lobby", "Do not join the next round"],
  [SPECTATE]: ["Spectate", "Watch the current round"],
};
function validPosition(value) { return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite); }
export function createChoiceNpcs(api, session, config, onChoice) {
  if (!api || !session || !config || !/^[a-z][a-z0-9_]{0,31}$/.test(config.gameId) || typeof onChoice !== "function") throw new TypeError("invalid NPC setup");
  if (!config.positions || !actions.every(action => validPosition(config.positions[action]))) throw new TypeError("three NPC positions are required");
  const keys = actions.map(action => config.positions[action].join(","));
  if (new Set(keys).size !== keys.length) throw new TypeError("NPC positions must differ");
  const positions = Object.fromEntries(actions.map(action => [action, config.positions[action].slice()]));
  const ids = new Map(), lastClick = new Map(), reported = new Set();
  let nextRefresh = 0;
  function report(key, error) {
    if (reported.has(key)) return;
    reported.add(key);
    try { api.log("[Standalone NPC] " + key + ": " + (error?.message || String(error))); } catch (_) {}
  }
  function name(action) { return "Standalone:" + config.gameId + ":" + action; }
  function configure(id, action) {
    const [title, subtitle] = descriptions[action];
    try { api.setMobAiState(id, "disabled", null, { hold: true }); }
    catch (error) { report(action + " AI", error); try { api.setMobAiState(id, "disabled"); } catch (_) {} }
    try { api.setTargetedPlayerSettingForEveryone(id, "lockHeadToBody", true, true); } catch (error) { report(action + " head", error); }
    try { api.setTargetedPlayerSettingForEveryone(id, "interactable", true, true); } catch (error) { report(action + " interaction", error); }
    try {
      api.setTargetedPlayerSettingForEveryone(id, "nameTagInfo", {
        content: [{ str: title, style: { color: "#FFD76A", fontWeight: "bold" } }],
        subtitle: [{ str: subtitle, style: { color: "#F4FAFF" } }],
        healthbar: { display: "never" },
      }, true);
    } catch (error) { report(action + " label", error); }
    if (Number.isFinite(config.yaw)) try { api.setEntityRotation(id, 0, config.yaw, 0); } catch (error) { report(action + " rotation", error); }
  }
  function ensure() {
    let mobs;
    try { mobs = api.getMobIds(); if (!Array.isArray(mobs)) throw new Error("invalid mob list"); }
    catch (error) { report("mob list", error); return; }
    const living = new Set(mobs);
    for (const action of actions) try {
      let id = ids.get(action);
      if (id != null && !living.has(id)) { ids.delete(action); id = null; }
      if (id == null) {
        const [x, y, z] = positions[action];
        if (!api.isBlockInLoadedChunk(Math.floor(x), Math.floor(y), Math.floor(z))) continue;
        // A failed identity lookup is not evidence that an NPC is absent.
        for (const candidate of mobs) {
          if (api.getEntityType(candidate) !== "NPC" || api.getEntityName(candidate) !== name(action)) continue;
          const pos = api.getPosition(candidate);
          if (validPosition(pos) && Math.abs(pos[0] - x) < 1 && Math.abs(pos[1] - y) < 2 && Math.abs(pos[2] - z) < 1) { id = candidate; break; }
        }
        if (id == null) {
          id = api.attemptSpawnMob("NPC", x, y, z, { name: name(action), variation: "default" });
          if (id == null) continue;
          mobs.push(id); living.add(id);
        }
        ids.set(action, id);
      }
      configure(id, action);
    } catch (error) { report(action + " ensure", error); }
  }
  return {
    tick(now) { if (now >= nextRefresh) { nextRefresh = now + 5000; ensure(); } },
    ensure,
    isNpc(id) { return [...ids.values()].includes(id); },
    click(playerId, targetId, now) {
      let action;
      for (const [key, id] of ids) if (id === targetId) { action = key; break; }
      if (!action) return false;
      const previous = lastClick.get(playerId);
      if (previous !== undefined && now - previous < 500) return true;
      lastClick.set(playerId, now);
      const result = session.choose(playerId, action);
      onChoice(playerId, action, result);
      return true;
    },
    forget(id) { lastClick.delete(id); },
  };
}
