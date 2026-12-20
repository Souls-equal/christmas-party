import test from "node:test";
import assert from "node:assert/strict";
import { createChoiceNpcs } from "../runtime/choice-npcs.js";
import { createSession } from "../core/session.js";
function setup() {
  const mobs = new Map(), clicks = [], failures = { list: false, identity: false, loaded: true };
  let next = 0;
  const api = {
    log() {}, getMobIds() { if (failures.list) throw Error("list"); return [...mobs.keys()]; },
    isBlockInLoadedChunk: () => failures.loaded,
    getEntityType(id) { if (failures.identity) throw Error("identity"); return mobs.get(id).type; },
    getEntityName: id => mobs.get(id).name, getPosition: id => mobs.get(id).position,
    attemptSpawnMob(type, x, y, z, opts) { const id = "npc" + next++; mobs.set(id, { type, name: opts.name, position: [x,y,z] }); return id; },
    setMobAiState() {}, setTargetedPlayerSettingForEveryone() {}, setEntityRotation() {},
  };
  const session = createSession([], () => true); session.join("p");
  const config = {gameId: "ice_floor", positions: {participate:[1,2,3], lobby:[2,2,3], spectate:[3,2,3]}, yaw:0};
  const create = () => createChoiceNpcs(api, session, config, (...args) => clicks.push(args));
  return { api, mobs, clicks, failures, session, config, create };
}
test("creates three named NPCs, reuses them after reload, and dispatches a choice", () => {
  const t = setup(), npc = t.create(); npc.ensure(); npc.ensure(); assert.equal(t.mobs.size,3);
  const spectator = [...t.mobs].find(([, n]) => n.name.endsWith(":spectate"))[0];
  assert.equal(npc.click("p",spectator,1000),true); assert.equal(t.session.snapshot().members[0].choice,"spectate");
  npc.click("p",spectator,1200); assert.equal(t.clicks.length,1);
  const again = t.create(); again.ensure(); assert.equal(t.mobs.size,3); assert.equal(again.isNpc(spectator),true);
});
test("unloaded chunks and failed scans cannot create duplicates", () => {
  const t = setup(), a = t.create(); t.failures.loaded = false; a.ensure(); assert.equal(t.mobs.size,0);
  t.failures.loaded = true; a.ensure(); assert.equal(t.mobs.size,3);
  const b = t.create(); t.failures.list = true; b.ensure(); assert.equal(t.mobs.size,3);
  t.failures.list = false; t.failures.identity = true; b.ensure(); assert.equal(t.mobs.size,3);
});
test("a contestant cannot use NPCs to drop out mid-round", () => {
  const t=setup(), session=createSession([{id:"map"}], () => true);
  session.join("p"); session.join("p2"); const prepared=session.prepare(); session.start(prepared.map.id, prepared.entrants);
  const npc=createChoiceNpcs(t.api,session,t.config,(...args)=>t.clicks.push(args)); npc.ensure();
  const id=[...t.mobs].find(([, n])=>n.name.endsWith(":spectate"))[0];
  assert.equal(npc.click("p",id,1000),true); assert.equal(t.clicks[0][2].reason,"already_playing");
});
test("rejects missing and duplicate NPC coordinates", () => {
  const t=setup(); assert.throws(() => createChoiceNpcs(t.api,t.session,{gameId:"ice_floor",positions:{}},()=>{}));
  t.config.positions.lobby = t.config.positions.participate.slice(); assert.throws(t.create);
});
