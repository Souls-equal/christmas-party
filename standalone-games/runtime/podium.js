/* Display a supplied top 3 as owned Person meshes. The caller is responsible
 * for reading the game-specific leaderboard and requesting retries on ticks. */
const colors = ["#FFD76A", "#DDE8F2", "#FFC493"];
const labels = ["1st", "2nd", "3rd"];
const parts = ["skin", "hat", "head", "eyebrows", "eyes", "back", "body", "legs", "shoes"];
function point(pos) { return Array.isArray(pos) && pos.length === 3 && pos.every(Number.isFinite); }
export function createPodium(api, config, getPlayerKey) {
  if (!api || !config || !/^[a-z][a-z0-9_]{0,31}$/.test(config.gameId) || typeof getPlayerKey !== "function" ||
      !Array.isArray(config.positions) || config.positions.length !== 3 || !config.positions.every(point) ||
      new Set(config.positions.map(p => p.join(","))).size !== 3) throw new TypeError("invalid podium setup");
  const positions = config.positions.map(pos => pos.slice()), ids = [null, null, null], signatures = [null, null, null], reported = new Set();
  function report(key, e) { if (reported.has(key)) return; reported.add(key); try { api.log("[Standalone podium] " + key + ": " + (e?.message || String(e))); } catch (_) {} }
  function marker(i) { return "StandalonePodium:" + config.gameId + ":" + (i + 1); }
  function remove(i) {
    if (ids[i] == null) return;
    if (!api.deleteMeshEntity(ids[i])) return;
    ids[i] = null; signatures[i] = null;
  }
  function ensure(top) {
    if (!Array.isArray(top)) return;
    let players, mobs;
    try {
      players = api.getPlayerIds(); mobs = api.getMobIds();
      if (!Array.isArray(players) || !Array.isArray(mobs)) throw new Error("invalid entity list");
    } catch (e) { report("entity lists", e); return; }
    for (let i = 0; i < 3; i++) try {
      const [x,y,z] = positions[i];
      if (!api.isBlockInLoadedChunk(Math.floor(x), Math.floor(y), Math.floor(z))) continue;
      const nearby = api.getEntitiesInRect([x-0.25,y-0.25,z-0.25], [x+0.25,y+0.25,z+0.25]);
      if (!Array.isArray(nearby)) throw new Error("invalid entity scan");
      if (ids[i] == null) for (const id of nearby) {
        if (players.includes(id) || mobs.includes(id) || api.getEntityName(id) !== marker(i)) continue;
        ids[i] = id; break;
      }
      const entry = top[i];
      if (!entry) { remove(i); continue; }
      if (typeof entry.id !== "string" || typeof entry.name !== "string" || !Number.isSafeInteger(entry.score) || !Number.isSafeInteger(entry.wins)) continue;
      const textures = {}, player = players.find(id => getPlayerKey(id) === entry.id);
      if (player != null) for (const part of parts) try {
        const value = api.getPlayerCosmetic(player, part);
        if (typeof value === "string" && value) textures[part] = value;
      } catch (e) { report("cosmetic " + part, e); }
      const options = { size: 1, pose: "standing", textures };
      const signature = JSON.stringify([entry.id, entry.name, entry.score, entry.wins, textures]);
      if (ids[i] == null) {
        const id = api.attemptCreateMeshEntity("Person", options, marker(i));
        if (id == null) continue;
        ids[i] = id;
      }
      const id = ids[i]; api.setPosition(id, x, y, z);
      if (signatures[i] !== signature) {
        api.updateMeshEntity(id, "Person", options);
        api.setTargetedPlayerSettingForEveryone(id, "nameTagInfo", {
          content: [{ str: labels[i] + "  " + entry.name, style: { color: colors[i], fontWeight: "bold" } }],
          subtitle: [{ str: entry.score + " points · " + entry.wins + " wins", style: { color: "#A9F3C7" } }],
          healthbar: { display: "never" },
        }, true);
        signatures[i] = signature;
      }
      api.setTargetedPlayerSettingForEveryone(id, "lockHeadToBody", true, true);
      if (Number.isFinite(config.yaw)) api.setEntityRotation(id, 0, config.yaw, 0);
    } catch (e) { report("slot " + (i + 1), e); }
  }
  return { ensure, deleted(id) { for (let i=0; i<3; i++) if (ids[i] === id) { ids[i] = null; signatures[i] = null; } } };
}
