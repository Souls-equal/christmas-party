import test from "node:test";
import assert from "node:assert/strict";
import { MINIGAMES as original, SPAWN as originalHub } from "../src/config.js";
import { MINIGAMES as newer, SPAWN as newHub } from "../src-v2/config.js";
import { createWorld as originalWorld } from "../tests-v1/support/harness.js";
import { createWorld as newWorld } from "./support/harness.js";

test("world versions retain the same hub, NPCs, variations and unchanged maps", () => {
  assert.deepEqual(newHub, originalHub);
  assert.deepEqual(newer.map(({id, variation, npc}) => ({id, variation, npc})),
    original.map(({id, variation, npc}) => ({id, variation, npc})));
  assert.deepEqual(newer.find(game => game.id === "snow_race").spawn,
    original.find(game => game.id === "snow_race").spawn);
});

test("the two generated bundles use their own Snowball Fight spawn behavior", () => {
  for (const [make, expected] of [[originalWorld, [-878,1052,1057]], [newWorld, [340.5,27,98.5]]]) {
    const world = make(); world.setVariation("snowball_fight");
    world.addPlayer("p1", "Player"); world.callbacks.onPlayerJoin("p1"); world.advance(0);
    assert.deepEqual(world.state.players.get("p1").pos, expected);
    assert.deepEqual(Array.from(world.callbacks.onRespawnRequest("p1")), expected);
  }
});

test("Hide & Seek uses each world's own spawn", () => {
  const oldSpawn = [1130,1028,1097], newSpawn = [1122.5,1003,1120.5];
  assert.deepEqual(original.find(g => g.id === "hide_seek").spawn,oldSpawn);
  assert.deepEqual(newer.find(g => g.id === "hide_seek").spawn,newSpawn);
  for (const [make, expected] of [[originalWorld,oldSpawn], [newWorld,newSpawn]]) {
    const world=make(); world.setVariation("hide_seek");
    for (const id of ["p1","p2"]) { world.addPlayer(id,id); world.callbacks.onPlayerJoin(id); assert.deepEqual(world.state.players.get(id).pos,expected); }
    world.advance(30_000);
    for (const id of ["p1","p2"]) assert.deepEqual(world.state.players.get(id).pos,expected);
  }
});
