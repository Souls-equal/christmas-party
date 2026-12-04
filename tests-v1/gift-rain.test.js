import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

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
function bodies(w) { return [...w.state.meshes.values()].filter((m) => m.type === "BloxdBlock"); }
function giftScore(w, id) {
  const m = visibleText(w.option(id, "RightInfoText")).match(/Gift points: (\d+)/);
  return m ? Number(m[1]) : 0;
}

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
  assert.equal(first.opts.blockName, "Blue Present");
  assert.deepEqual(Array.from(first.opts.size), [0.9 * 1.35, 0.9 * 0.8, 0.9]);
  assert.ok((first.pos[0] - CENTER[0]) ** 2 + (first.pos[2] - CENTER[2]) ** 2 < 18 ** 2);
  ticks(w, 21);
  w.setPosition("p1", [first.pos[0], 1037, first.pos[2]]);
  w.advance(500);
  const earned = giftScore(w, "p1"); assert.ok(earned >= 1);
  assert.equal(visibleText(w.state.entitySettings.get("p2:p1:nameTagInfo").subtitle), "Gift points: " + earned);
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

test("giant presents warn, squash once, apply Slowness and restore mesh scale", () => {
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
  assert.equal(w.option("p1", "speedMultiplier"), 1.5);
  assert.equal(w.state.effects.filter(e => e.playerId === "p1" && e.name === "Slowness").length, 1);
  const effect = w.state.effects.find(e => e.playerId === "p1" && e.name === "Slowness");
  assert.equal(effect.duration, 4000); assert.equal(effect.opts.inbuiltLevel, 1);
  assert.deepEqual(Array.from(w.state.entitySettings.get("p1:meshScaling").TorsoNode), [1.15, 0.25, 1.15]);
  assert.match(w.text("p1"), /lost 0 gift points/);
  const crushedMessages = (w.text("p1").match(/SQUASHED/g) || []).length;
  ticks(w, 1); assert.equal((w.text("p1").match(/SQUASHED/g) || []).length, crushedMessages);
  w.setPosition("p1", [1043.5, 1037, 2060]); w.advance(4000);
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
  const w = setup(); start(w); w.state.random = 0; w.state.failMeshAt = 2;
  w.state.failMeshDelete = true; w.advance(2000);
  assert.equal(w.state.meshes.size, 1);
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

test("difficulty increases with waves and never exceeds the 28-mesh visual budget", () => {
  const w = setup(2, 0); start(w);
  let peak = 0;
  for (let i = 0; i < 1200; i++) {
    w.advance(100); peak = Math.max(peak, w.state.meshes.size);
    assert.ok(w.state.meshes.size <= 28);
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
  const b = setup(2, 0); start(b); b.state.failMeshAt = 2; b.advance(2000);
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
  const w = createWorld(); w.setVariation("christmas_parkour"); w.state.giftFloor = true;
  join(w, "p1"); join(w, "p2"); w.advance(60_000);
  assert.equal(w.state.meshes.size, 0);
  assert.equal(w.callbacks.onPlayerDamagingOtherPlayer("p1", "p2", 10, "Snowball", "Body", "db-p1", {}), undefined);
});


test("native gift colors, fractional scales and shapes are passed to BloxdBlock meshes", () => {
  const examples = [
    { color: 0, size: 0, shape: 0, block: "Yellow Present", dimensions: [0.5, 0.5, 0.5] },
    { color: 0.26, size: 0.26, shape: 0.26, block: "Red Present", dimensions: [0.75, 1.0125, 0.75] },
    { color: 0.51, size: 0.51, shape: 0.51, block: "Blue Present", dimensions: [1.215, 0.72, 0.9] },
    { color: 0.76, size: 0.76, shape: 0.76, block: "Green Present", dimensions: [1, 0.8, 1.35] },
    { color: 0.76, size: 0.76, shape: 0, block: "Green Present", dimensions: [1, 1, 1] },
  ];
  for (const example of examples) {
    const w = setup(); start(w);
    // First roll chooses a small gift, then base size, shape, color and column.
    w.state.randomSequence = [0.9, example.size, example.shape, example.color, 0.5];
    w.advance(2000);
    const mesh = bodies(w)[0]; assert.ok(mesh);
    assert.equal(mesh.opts.blockName, example.block);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(mesh.opts.size[i] - example.dimensions[i]) < 1e-10);
    assert.ok(Math.abs(mesh.pos[1] - (1037 + 20 - 1 - example.dimensions[1] / 2)) < 1e-9);
    w.callbacks.onClose();
  }
});

test("rectangular giant warning and collision use independent X and Z dimensions", () => {
  const w = setup(); start(w);
  // A 3-point giant, stretched along X: 4.05 by 2.4 by 3.
  w.state.randomSequence = [0, 0, 0.51, 0, 0.5]; w.advance(2000);
  const marker = [...w.state.meshes.values()].find(m => m.opts.texture === "Red Glass");
  const mesh = bodies(w)[0];
  assert.ok(Math.abs(marker.opts.width - 4.05) < 1e-9);
  assert.equal(marker.opts.depth, 3);
  assert.ok(Math.abs(mesh.opts.size[0] - marker.opts.width) < 1e-9);
  w.setPosition("p1", [marker.pos[0] + 1.9, 1048, marker.pos[2]]);
  w.setPosition("p2", [marker.pos[0], 1048, marker.pos[2] + 1.9]);
  ticks(w, 5);
  assert.match(w.text("p1"), /SQUASHED/);
  assert.doesNotMatch(w.text("p2"), /SQUASHED/);
});

test("a landed rectangular gift is collected across its long axis, not beyond its narrow axis", () => {
  const w = setup(); start(w);
  w.state.randomSequence = [0.9, 0.76, 0.51, 0.26, 0.5]; w.advance(2000);
  const mesh = bodies(w)[0];
  w.setPosition("p2", [mesh.pos[0], 1037, mesh.pos[2] + 1.1]);
  ticks(w, 21);
  assert.doesNotMatch(w.text("p2"), /COLLECTED/);
  w.setPosition("p1", [mesh.pos[0] + 1.1, 1037, mesh.pos[2]]);
  w.advance(100);
  assert.match(w.text("p1"), /COLLECTED/);
  assert.doesNotMatch(w.text("p2"), /COLLECTED/);
});

test("present mesh positions compensate for height while the logical bottom reaches the floor", () => {
  const examples = [[0, 0, 0], [0, 0.26, 0], [0, 0.51, 0], [0, 0.76, 0],
    [0.9, 0, 0], [0.9, 0.26, 0.26], [0.9, 0.51, 0.51], [0.9, 0.76, 0.76]];
  for (const [bigRoll, sizeRoll, shapeRoll] of examples) {
    const w = setup(); start(w);
    w.state.randomSequence = [bigRoll, sizeRoll, shapeRoll, 0, 0.5];
    w.advance(2000);
    const mesh = bodies(w)[0];
    assert.ok(mesh); ticks(w, 22);
    assert.ok(Math.abs(mesh.pos[1] + mesh.opts.size[1] / 2 - 1037) < 1e-9); // Estimated pivot: verify in Bloxd.
    w.callbacks.onClose();
  }
});

test("larger giant sizes are reduced but still award the original 3 to 6 points", () => {
  for (const [roll, width, points] of [[0, 3, 3], [0.26, 3.75, 4], [0.51, 4.25, 5], [0.76, 4.75, 6]]) {
    const w = setup(); start(w);
    w.state.randomSequence = [0, roll, 0, 0, 0.5]; w.advance(2000);
    const mesh = bodies(w)[0]; assert.equal(mesh.opts.size[0], width);
    ticks(w, 10);
    w.setPosition("p1", [mesh.pos[0], 1037, mesh.pos[2]]); w.advance(500);
    assert.match(w.text("p1"), new RegExp(`\\+${points} gift points`));
    w.callbacks.onClose();
  }
});

function crushedByFirstGiant(w) {
  start(w); w.state.randomSequence = [0, 0, 0, 0, 0.5]; w.advance(2000);
  const giant = bodies(w)[0];
  w.state.random = 0.9;
  w.setPosition("p1", [giant.pos[0], 1048, giant.pos[2]]);
  for (let i = 0; i < 10 && !w.state.effects.some(e => e.playerId === "p1" && e.name === "Slowness"); i++) w.advance(100);
  const effect = w.state.effects.find(e => e.playerId === "p1" && e.name === "Slowness");
  assert.ok(effect);
  return { giant, effect };
}

test("crushed player cannot collect until exactly four seconds after impact", () => {
  const w = setup();
  const { giant, effect } = crushedByFirstGiant(w);
  w.setPosition("p1", [giant.pos[0], 1037, giant.pos[2]]);
  ticks(w, 10);
  assert.doesNotMatch(w.text("p1"), /COLLECTED/);
  assert.ok([...w.state.meshes.values()].includes(giant));
  w.advance(effect.at + 3999 - w.state.now);
  assert.doesNotMatch(w.text("p1"), /COLLECTED/);
  w.advance(1);
  assert.match(w.text("p1"), /\+3 gift points/);
});

test("another eligible player can collect while a crushed player cannot", () => {
  const w = setup(); const { giant } = crushedByFirstGiant(w);
  w.setPosition("p1", [giant.pos[0], 1037, giant.pos[2]]); ticks(w, 10);
  assert.doesNotMatch(w.text("p1"), /COLLECTED/);
  w.setPosition("p2", [giant.pos[0], 1037, giant.pos[2]]); w.advance(100);
  assert.match(w.text("p2"), /\+3 gift points/);
  assert.doesNotMatch(w.text("p1"), /COLLECTED/);
});

test("a second giant renews Slowness and collection lockout", () => {
  const w = setup(); const { giant, effect } = crushedByFirstGiant(w);
  w.state.randomSequence = [0, 0, 0, 0, 0.5];
  // The next queued giant spawns at the same column.
  w.setPosition("p1", [giant.pos[0], 1048, giant.pos[2]]);
  for (let i = 0; i < 20 && w.state.effects.filter(e => e.playerId === "p1" && e.name === "Slowness").length < 2; i++) w.advance(100);
  const hits = w.state.effects.filter(e => e.playerId === "p1" && e.name === "Slowness");
  assert.equal(hits.length, 2); assert.ok(hits[1].at > effect.at);
  w.setPosition("p1", [giant.pos[0], 1037, giant.pos[2]]);
  w.advance(effect.at + 4000 - w.state.now);
  assert.doesNotMatch(w.text("p1"), /COLLECTED/);
  w.advance(hits[1].at + 4000 - w.state.now);
  assert.match(w.text("p1"), /COLLECTED/);
});

test("failed Slowness application does not bypass the collection cooldown", () => {
  const w = setup(); start(w);
  w.state.failEffectsFor.add("p1:Slowness");
  w.state.randomSequence = [0, 0, 0, 0, 0.5]; w.advance(2000);
  const giant = bodies(w)[0]; w.state.random = 0.9;
  w.setPosition("p1", [giant.pos[0], 1048, giant.pos[2]]);
  for (let i = 0; i < 10 && !/SQUASHED/.test(w.text("p1")); i++) w.advance(100);
  assert.match(w.text("p1"), /SQUASHED/);
  const hitAt = w.state.now;
  w.setPosition("p1", [giant.pos[0], 1037, giant.pos[2]]); ticks(w, 10);
  w.advance(hitAt + 3999 - w.state.now); assert.doesNotMatch(w.text("p1"), /COLLECTED/);
  w.advance(1); assert.match(w.text("p1"), /COLLECTED/);
  assert.ok(w.state.logs.some(line => line.includes("Slowness")));
});

test("native spectator mode blocks a registered active player from collecting", () => {
  const w = setup(); start(w); w.advance(2000);
  const first = bodies(w)[0]; ticks(w, 21);
  w.setPosition("p1", [first.pos[0], 1037, first.pos[2]]);
  w.state.gamemodes.set("p1", "spectator"); w.advance(100);
  assert.ok([...w.state.meshes.values()].includes(first));
  assert.doesNotMatch(w.text("p1"), /COLLECTED/);
  assert.equal(giftScore(w, "p1"), 0);
  w.state.gamemodes.set("p1", "peacefuladventure"); w.advance(100);
  assert.match(w.text("p1"), /COLLECTED/);
  assert.ok(![...w.state.meshes.values()].includes(first));
});

test("late spectators cannot remove a present even if their native spectator mode fails", () => {
  const w = setup(); start(w); w.state.failGamemodeFor.add("late:spectator"); join(w, "late");
  w.advance(2000); const first = bodies(w)[0];
  w.setPosition("late", [first.pos[0], 1037, first.pos[2]]); ticks(w, 21);
  assert.ok([...w.state.meshes.values()].includes(first));
  assert.doesNotMatch(w.text("late"), /COLLECTED/); assert.equal(score(w, "late"), 0);
  w.setPosition("p1", [first.pos[0], 1037, first.pos[2]]); w.advance(100);
  assert.match(w.text("p1"), /COLLECTED/); assert.doesNotMatch(w.text("late"), /COLLECTED/);
});

test("failed gamemode reads cannot collect but do not prevent an eligible player from collecting", () => {
  const w = setup(); start(w); w.advance(2000); const first = bodies(w)[0]; ticks(w, 21);
  w.setPosition("p1", [first.pos[0], 1037, first.pos[2]]);
  w.state.failGamemodeReadsFor.add("p1"); w.advance(100);
  assert.ok([...w.state.meshes.values()].includes(first));
  assert.doesNotMatch(w.text("p1"), /COLLECTED/);
  w.setPosition("p2", [first.pos[0], 1037, first.pos[2]]); w.advance(100);
  assert.match(w.text("p2"), /COLLECTED/); assert.doesNotMatch(w.text("p1"), /COLLECTED/);
  assert.ok(w.state.logs.some(line => line.includes("read gamemode")));
});

test("a native spectator cannot be squashed by a falling giant", () => {
  const w = setup(); start(w); w.state.randomSequence = [0, 0, 0.26, 0, 0.5]; w.advance(2000);
  const marker = [...w.state.meshes.values()].find(m => m.opts.texture === "Red Glass");
  w.state.gamemodes.set("p1", "spectator");
  w.setPosition("p1", [marker.pos[0], 1048, marker.pos[2]]); ticks(w, 7);
  assert.doesNotMatch(w.text("p1"), /SQUASHED/);
  assert.ok(!w.state.effects.some(e => e.playerId === "p1" && e.name === "Slowness"));
});

test("height correction is maintained during the fall without changing the warning floor", () => {
  const w = setup(); start(w); w.state.randomSequence = [0, 0.76, 0.26, 0, 0.5]; w.advance(2000);
  const mesh = bodies(w)[0]; const marker = [...w.state.meshes.values()].find(m => m.opts.texture === "Red Glass");
  const height = mesh.opts.size[1], firstVisual = mesh.pos[1];
  assert.ok(height > 6);
  assert.ok(Math.abs(firstVisual + height / 2 - 1054.8) < 1e-9);
  assert.equal(marker.pos[1], 1037.07);
  w.advance(100); assert.ok(Math.abs(mesh.pos[1] - (firstVisual - 2.2)) < 1e-9);
  ticks(w, 10);
  assert.ok(Math.abs(mesh.pos[1] + height / 2 - 1037) < 1e-9);
});


test("round nametags show local scores to everyone, preserve viewer tags and clear on finish", () => {
  const w = setup(3);
  const original = { content: [{str:"Fancy name"}], subtitle: [{str:"VIP"}], backgroundColor:"blue" };
  w.state.entitySettings.set("p2:p1:nameTagInfo", original);
  assert.equal(w.state.entitySettings.has("p3:p1:nameTagInfo"), false);
  start(w);
  let tag = w.state.entitySettings.get("p2:p1:nameTagInfo");
  assert.equal(visibleText(tag.content), "Fancy name");
  assert.equal(visibleText(tag.subtitle), "VIP  |  Gift points: 0");
  assert.equal(tag.backgroundColor, "blue");
  assert.equal(visibleText(w.state.entitySettings.get("p3:p1:nameTagInfo").content), "p1");
  join(w, "late");
  assert.equal(visibleText(w.state.entitySettings.get("late:p1:nameTagInfo").subtitle), "Gift points: 0");
  assert.equal(w.state.entitySettings.has("p1:late:nameTagInfo"), false);
  w.removePlayer("p3"); assert.equal(w.state.entitySettings.get("p2:p3:nameTagInfo"), null);
  assert.equal(w.state.entitySettings.get("p3:p1:nameTagInfo"), null);
  w.advance(180_000);
  assert.equal(w.state.entitySettings.get("p2:p1:nameTagInfo"), original);
  assert.equal(w.state.entitySettings.get("late:p1:nameTagInfo"), null);
  start(w); assert.equal(visibleText(w.state.entitySettings.get("p2:p1:nameTagInfo").subtitle), "VIP  |  Gift points: 0");
  w.callbacks.onClose(); assert.equal(w.state.entitySettings.get("p2:p1:nameTagInfo"), original);
});

test("nametag API errors never change scoring and are retried, including restoration", () => {
  const w = setup(); const api = w.callbacks.api, write = api.setOtherEntitySetting;
  let fail = true;
  api.setOtherEntitySetting = (viewer,target,setting,value) => {
    if (setting === "nameTagInfo" && viewer === "p2" && target === "p1" && fail) throw new Error("tag failure");
    return write(viewer,target,setting,value);
  };
  start(w); assert.equal(w.state.entitySettings.has("p2:p1:nameTagInfo"), false);
  assert.ok(w.state.logs.some(line => line.includes("score nametag") && line.includes("tag failure")));
  fail = false; w.advance(1000);
  assert.equal(visibleText(w.state.entitySettings.get("p2:p1:nameTagInfo").subtitle), "Gift points: 0");
  fail = true; w.advance(180_000);
  assert.ok(w.state.logs.some(line => line.includes("restore score nametag")));
  fail = false; w.advance(1000); assert.equal(w.state.entitySettings.get("p2:p1:nameTagInfo"), null);
});


test("gift crush penalty immediately updates the visible local score", () => {
  const w = setup(); start(w); w.advance(2000);
  const gift = bodies(w)[0]; ticks(w,21);
  w.setPosition("p1", [gift.pos[0], 1037, gift.pos[2]]); w.advance(500);
  const earned = giftScore(w, "p1"); assert.ok(earned > 0);
  w.state.random = 0; w.advance(10_000);
  const marker = [...w.state.meshes.values()].find(m => m.opts.texture === "Red Glass"); assert.ok(marker);
  w.setPosition("p1", [marker.pos[0], 1048, marker.pos[2]]); ticks(w, 5);
  assert.match(w.text("p1"), /SQUASHED/);
  assert.equal(visibleText(w.state.entitySettings.get("p2:p1:nameTagInfo").subtitle), "Gift points: " + Math.max(0, earned - 3));
});
