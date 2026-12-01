import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";
import { PRESENTS } from "../src/game/giftModels.js";

const CENTER = [1043.5, 1037, 2037.5];
function setup(count = 2, random = 0.5) {
  const w = createWorld(); w.setVariation("gift_rain");
  w.state.random = random; w.state.giftFloor = true;
  for (let i = 1; i <= count; i++) join(w, "p" + i);
  return w;
}
function join(w, id, db) { w.addPlayer(id, id, db); w.callbacks.onPlayerJoin(id); }
function start(w) {
  w.advance(30_000);
  for (const id of w.state.players.keys()) w.setPosition(id, [1043.5, 1037, 2060]);
}
function ticks(w, count, dt = 100) { for (let i = 0; i < count; i++) w.advance(dt); }
function score(w, id) { return w.playerDb(id, "cp.score") || 0; }
function bodies(w) { return [...w.state.meshes.values()].filter((m) => m.opts.width === 0.645); }
function giftScore(w, id) {
  const m = visibleText(w.option(id, "RightInfoText")).match(/Gift points: (\d+)/);
  return m ? Number(m[1]) : 0;
}

test("the seven original six-part models preserve their sizes, colors and rotations", () => {
  assert.deepEqual(Object.keys(PRESENTS).map(Number).sort((a, b) => a - b), [0.5, 0.75, 0.9, 3, 4, 5, 6]);
  for (const model of Object.values(PRESENTS)) assert.equal(model.parts.length, 6);
  assert.deepEqual(PRESENTS[0.5].parts[0], [0, 0.175, 0, 0, 0, 0, 0.43, 0.35, 0.43, [200, 46, 46]]);
  assert.equal(PRESENTS[5].height, 7);
  assert.equal(PRESENTS[6].parts[4][5], -20);
});

test("waits for two players and countdown; late arrivals are spectators and cannot collect", () => {
  const w = setup(1); assert.deepEqual(w.state.players.get("p1").pos, CENTER);
  w.advance(60_000); assert.equal(w.state.meshes.size, 0);
  join(w, "p2"); w.advance(29_999); assert.equal(w.state.meshes.size, 0);
  w.advance(1); join(w, "late");
  assert.equal(w.state.gamemodes.get("late"), "spectator");
  assert.equal(w.callbacks.onPlayerDamagingOtherPlayer("p1", "p2", 50, "Snowball", "Body", "db-p1", {}), 0);
  w.setPosition("p1", [1043.5, 1037, 2060]); w.setPosition("p2", [1043.5, 1037, 2060]);
  w.advance(2000); const first = bodies(w)[0]; assert.ok(first);
  w.setPosition("late", [first.pos[0], 1037, first.pos[2]]);
  ticks(w, 21); assert.equal(score(w, "late"), 0);
  assert.ok(w.state.meshes.size > 0);
  w.setPosition("late", [2000, 1037, 2037]); w.advance(50);
  assert.deepEqual(w.state.players.get("late").pos, CENTER);
});

test("small gifts fall, are collected once, and net gift points and placement are both paid", () => {
  const w = setup(); start(w); w.advance(2000);
  const first = bodies(w)[0]; assert.ok(first);
  assert.equal(first.opts.emissiveColor[1], 125);
  assert.ok((first.pos[0] - CENTER[0]) ** 2 + (first.pos[2] - CENTER[2]) ** 2 < 18 ** 2);
  ticks(w, 21);
  w.setPosition("p1", [first.pos[0], 1037, first.pos[2]]);
  w.advance(500);
  const earned = giftScore(w, "p1"); assert.ok(earned >= 1);
  assert.equal(score(w, "p1"), 0); // Net points settle once, after any crush penalty.
  w.setPosition("p1", [1043.5, 1037, 2060]);
  w.advance(177_000);
  assert.equal(score(w, "p1"), 20 + earned);
  assert.equal(score(w, "p2"), 10);
  assert.match(w.text("p1"), /gift points/);
  assert.equal(w.state.meshes.size, 0);
  w.advance(50); assert.equal(score(w, "p1"), 20 + earned);
});

test("equal scores share placement points; an early departure is paid once and ranks last", () => {
  const tied = setup(3); start(tied); tied.advance(180_000);
  assert.deepEqual([score(tied, "p1"), score(tied, "p2"), score(tied, "p3")], [20, 20, 20]);
  assert.match(tied.text("p1"), /#1 p2\s+\+20 points/);
  const w = setup(3); start(w); w.advance(2000);
  const first = bodies(w)[0]; ticks(w, 21);
  w.setPosition("p3", [first.pos[0], 1037, first.pos[2]]); w.advance(500);
  const earned = giftScore(w, "p3"); assert.ok(earned > 0);
  w.removePlayer("p3"); assert.equal(score(w, "p3"), 10 + earned);
  join(w, "p3", "db-p3");
  assert.equal(w.state.gamemodes.get("p3"), "spectator");
  w.advance(180_000);
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3")], [25, 25, 10 + earned]);
});

test("giant presents warn, sweep through players, squash once and restore prior speed and mesh scale", () => {
  const w = setup(); start(w);
  const previous = { HeadMesh: [2, 2, 2] };
  w.callbacks.api.setClientOption("p1", "speedMultiplier", 1.5);
  w.state.entitySettings.set("p1:meshScaling", previous);
  const viewerScale = { HeadMesh: [3, 3, 3] };
  w.state.entitySettings.set("p2:p1:meshScaling", viewerScale);
  w.state.random = 0; w.advance(2000);
  const marker = [...w.state.meshes.values()].find((m) => m.opts.texture === "Red Glass");
  assert.ok(marker); assert.equal(marker.opts.width, 3);
  w.setPosition("p1", [marker.pos[0], 1048, marker.pos[2]]);
  ticks(w, 5);
  assert.ok(Math.abs(w.option("p1", "speedMultiplier") - 0.9) < 1e-9);
  assert.deepEqual(Array.from(w.state.entitySettings.get("p1:meshScaling").TorsoNode), [1.15, 0.25, 1.15]);
  assert.match(w.text("p1"), /lost 0 gift points/);
  const crushedMessages = (w.text("p1").match(/SQUASHED/g) || []).length;
  ticks(w, 1); assert.equal((w.text("p1").match(/SQUASHED/g) || []).length, crushedMessages);
  w.setPosition("p1", [1043.5, 1037, 2060]); w.advance(3000);
  assert.equal(w.option("p1", "speedMultiplier"), 1.5);
  assert.equal(w.state.entitySettings.get("p1:meshScaling"), previous);
  assert.equal(w.state.entitySettings.get("p2:p1:meshScaling"), viewerScale);
  w.callbacks.onClose(); assert.equal(w.state.meshes.size, 0);
});

test("unloaded or missing terrain is never overwritten and creates no presents", () => {
  const w = setup(); w.state.giftFloor = false; start(w); w.advance(2000); ticks(w, 20);
  assert.equal(w.state.meshes.size, 0); assert.equal(w.state.blockWrites.length, 0);
  const u = setup(); u.state.unloadedChunks.add([32, 33, 63].join(",")); start(u); u.advance(2000); ticks(u, 20);
  assert.equal(u.state.meshes.size, 0); assert.equal(u.state.blockWrites.length, 0);
});

test("partial mesh failure and deletion failure are cleaned up and retried", () => {
  const w = setup(); start(w); w.state.failMeshAt = 3;
  w.state.failMeshDelete = true; w.advance(2000);
  assert.equal(w.state.meshes.size, 2);
  w.state.failMeshDelete = false; w.advance(100);
  assert.equal(w.state.meshes.size, 0);
  w.advance(400); assert.ok(w.state.meshes.size > 0);
  w.state.failMeshDelete = true; w.advance(180_000);
  assert.ok(w.state.meshes.size > 0);
  w.state.failMeshDelete = false; w.advance(50); assert.equal(w.state.meshes.size, 0);
});

test("early disconnect with inaccessible player database queues placement and gift points", () => {
  const w = setup(3); start(w); w.advance(2000);
  const first = bodies(w)[0]; ticks(w, 21);
  w.setPosition("p3", [first.pos[0], 1037, first.pos[2]]); w.advance(500);
  const earned = giftScore(w, "p3"); assert.ok(earned > 0);
  w.state.unavailablePlayerDbId.add("p3"); w.removePlayer("p3");
  assert.equal(score(w, "p3"), 0);
  assert.match(w.lobbyDb("cp.pendingScores"), /db-p3/);
  w.state.unavailablePlayerDbId.delete("p3"); join(w, "p3", "db-p3");
  assert.equal(score(w, "p3"), 10 + earned);
});

test("a crush deducts only the round gift balance before global scoring", () => {
  const w = setup(); start(w); w.advance(2000);
  const first = bodies(w)[0]; ticks(w, 21);
  w.setPosition("p1", [first.pos[0], 1037, first.pos[2]]); w.advance(500);
  const earned = giftScore(w, "p1"); assert.ok(earned > 0);
  w.setPosition("p1", [1043.5, 1037, 2060]);
  w.state.random = 0; w.advance(9400);
  const marker = [...w.state.meshes.values()].find((m) => m.opts.texture === "Red Glass");
  assert.ok(marker);
  w.setPosition("p1", [marker.pos[0], 1048, marker.pos[2]]);
  ticks(w, 4); w.advance(100);
  assert.equal(giftScore(w, "p1"), Math.max(0, earned - 3));
  w.setPosition("p1", [1043.5, 1037, 2060]);
  w.advance(180_000);
  // A zero balance ties; otherwise the first-place bonus is 20.
  const net = Math.max(0, earned - 3);
  assert.equal(score(w, "p1"), (net ? 20 : 15) + net);
  assert.equal(score(w, "p2"), net ? 10 : 15);
});

test("difficulty increases with waves and never exceeds the 98-Box visual budget", () => {
  const w = setup(2, 0); start(w);
  let peak = 0;
  for (let i = 0; i < 1200; i++) {
    w.advance(100); peak = Math.max(peak, w.state.meshes.size);
    assert.ok(w.state.meshes.size <= 98);
  }
  assert.ok(peak > 0);
  assert.match(w.text("p1"), /LEVEL 3/);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Level: [1-9]/);
  assert.equal(w.state.blockWrites.length, 0);
});

test("failed positions and failed warning creation do not leave untracked meshes", () => {
  const w = setup(); start(w); w.state.failMeshPosition = true; w.advance(2000);
  assert.equal(w.state.meshes.size, 0);
  w.state.failMeshPosition = false; w.advance(500); assert.ok(w.state.meshes.size > 0);
  w.callbacks.onClose(); assert.equal(w.state.meshes.size, 0);
  const b = setup(2, 0); start(b); b.state.failMeshAt = 7; b.advance(2000);
  assert.equal(b.state.meshes.size, 0); // A giant without its warning is never spawned.
});

test("a chunk unloading while a gift is falling removes its meshes", () => {
  const w = setup(); start(w); w.advance(2000);
  const body = bodies(w)[0]; assert.ok(body);
  w.state.unloadedChunks.add([Math.floor(body.pos[0] / 32), Math.floor(1036 / 32), Math.floor(body.pos[2] / 32)].join(","));
  w.advance(100); assert.equal(w.state.meshes.size, 0);
});

test("countdown cancels on departure, restarts, and late spectators play next round", () => {
  const w = setup(); w.advance(20_000); w.removePlayer("p2");
  w.advance(30_000); assert.equal(w.state.meshes.size, 0);
  join(w, "p2"); w.advance(29_999); assert.equal(w.state.meshes.size, 0);
  w.advance(1); join(w, "late"); assert.equal(w.state.gamemodes.get("late"), "spectator");
  w.advance(180_000);
  assert.equal(w.state.gamemodes.get("late"), "peacefuladventure");
  assert.equal(score(w, "late"), 0);
  w.advance(30_000); w.advance(180_000);
  assert.equal(score(w, "late"), 20); // three-way tie in the second round
  assert.equal(score(w, "p1"), 35);
});

test("other variations never spawn presents or alter their damage", () => {
  const w = createWorld(); w.setVariation("gift_factory"); w.state.giftFloor = true;
  join(w, "p1"); join(w, "p2"); w.advance(60_000);
  assert.equal(w.state.meshes.size, 0);
  assert.equal(w.callbacks.onPlayerDamagingOtherPlayer("p1", "p2", 10, "Snowball", "Body", "db-p1", {}), undefined);
});
