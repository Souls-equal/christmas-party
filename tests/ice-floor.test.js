import test from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "./support/harness.js";

function tick(w, count = 1, ms = 50) { for (let i = 0; i < count; i++) w.advance(ms); }
function setup(n = 2) {
  const w = createWorld(); w.setVariation("ice_floor");
  for (let i = 1; i <= n; i++) { w.addPlayer("p" + i, "Player" + i); w.callbacks.onPlayerJoin("p" + i); }
  return w;
}
function build(w) { tick(w, 80); }
function play(w) { build(w); w.advance(30_000); }
function assertStartingPosition(w, id) {
  const [x, y, z] = w.state.players.get(id).pos;
  assert.equal(y, 1219);
  assert.ok((x - 1088) ** 2 + (z + 920) ** 2 <= 24 ** 2);
  assert.equal(w.callbacks.api.getBlock(Math.floor(x), 1218, Math.floor(z)), "Ice");
}
function block(w, x = 1087, y = 1218, z = -921) { return w.callbacks.api.getBlock(x, y, z); }
function step(w, id = "p1", x = 1087, y = 1218, z = -921) { w.callbacks.onBlockStandStart(id, x, y, z, "Ice"); }

test("four complete, symmetric radius 25.5 disks are rebuilt in bounded batches", () => {
  const w = setup(1);
  assert.deepEqual(w.state.players.get("p1").pos, [1088, 1223, -920]);
  build(w);
  assert.equal(w.state.blocks.size, 4 * 2032);
  const perFloor = new Map();
  for (const [key, value] of w.state.blocks) {
    const [x, y, z] = key.split(",").map(Number);
    assert.equal(value, "Ice");
    assert.ok([1218, 1198, 1178, 1158].includes(y));
    assert.ok((x + .5 - 1088) ** 2 + (z + .5 + 920) ** 2 <= 25.5 ** 2);
    assert.equal(w.state.blocks.get([2175 - x, y, -1841 - z].join(",")), "Ice");
    perFloor.set(y, (perFloor.get(y) || 0) + 1);
  }
  assert.deepEqual([...perFloor.values()], [2032, 2032, 2032, 2032]);
  assert.equal(w.state.blocks.has([1113, 1218, -920].join(",")), false);
  assert.match(JSON.stringify(w.option("p1", "RightInfoText")), /Waiting for 2 players/);
});

test("no game starts or blocks are written when an arena chunk is unloaded; build resumes", () => {
  const w = setup(); w.state.unloadedChunks.add("33,36,-29");
  tick(w, 100); w.advance(30_000);
  assert.equal(w.state.blockWrites.length, 0);
  step(w); assert.equal(block(w), "Air");
  assert.deepEqual(w.state.players.get("p1").pos, [1088, 1223, -920]);
  w.state.unloadedChunks.clear(); build(w);
  assert.equal(w.state.blocks.size, 8128);
  assertStartingPosition(w, "p1");
});

test("starts only with two players after countdown and ice only cracks during a round", () => {
  const w = setup(1); build(w);
  step(w); assert.equal(block(w), "Ice");
  w.addPlayer("p2", "Player2"); w.callbacks.onPlayerJoin("p2");
  w.advance(29_999); step(w); assert.equal(block(w), "Ice");
  w.advance(1); assertStartingPosition(w, "p1");
  step(w); assert.equal(block(w), "Ice Bricks");
});

test("tiles progress at 750ms and 1500ms without resets from repeat contact", () => {
  const w = setup(); play(w); step(w);
  w.advance(749); step(w, "p2"); assert.equal(block(w), "Ice Bricks");
  w.advance(1); assert.equal(block(w), "Ice Bricks Slab");
  w.advance(749); assert.equal(block(w), "Ice Bricks Slab");
  w.advance(1); assert.equal(block(w), "Air");
  step(w); assert.equal(block(w), "Air");
});

test("all four floors crack, but outside blocks and spectators do not", () => {
  const w = setup(); play(w);
  w.addPlayer("p3", "Late"); w.callbacks.onPlayerJoin("p3");
  assert.deepEqual(w.state.players.get("p3").pos, [1088, 1223, -920]);
  step(w, "p3"); assert.equal(block(w), "Ice");
  for (const y of [1218, 1198, 1178, 1158]) { step(w, "p1", 1087, y, -921); assert.equal(block(w, 1087, y, -921), "Ice Bricks"); }
  w.callbacks.api.setBlock(1200, 1218, -920, "Ice");
  step(w, "p1", 1200, 1218, -920); assert.equal(block(w, 1200, 1218, -920), "Ice");
});

test("falling below Y1153 eliminates; last player wins and the arena rebuilds", () => {
  const w = setup(); play(w); step(w);
  w.setPosition("p1", [1088, 1153, -920]); w.advance(50);
  assert.doesNotMatch(w.text("p2"), /wins!/);
  w.setPosition("p1", [1088, 1152.9, -920]); w.advance(50);
  assert.match(w.text("p1"), /ELIMINATED/);
  assert.match(w.text("p2"), /Player2 wins!/);
  assert.deepEqual(w.state.players.get("p1").pos, [1088, 1223, -920]);
  assert.deepEqual(w.state.players.get("p2").pos, [1088, 1223, -920]);
  build(w); assert.equal(block(w), "Ice");
  w.advance(30_000); step(w); assert.equal(block(w), "Ice Bricks");
});

test("late arrivals spectate, simultaneous falls tie, and a departure ends the round", () => {
  const w = setup(2); play(w);
  w.addPlayer("p3", "Late"); w.callbacks.onPlayerJoin("p3");
  w.setPosition("p1", [0, 1152, 0]); w.setPosition("p2", [0, 1152, 0]); w.advance(50);
  assert.match(w.text("p3"), /No winner/);
  assert.doesNotMatch(w.text("p3"), /wins!/);
  const w2 = setup(2); play(w2); w2.callbacks.onPlayerLeave("p1");
  assert.match(w2.text("p2"), /Player2 wins!/);
});

test("countdown cancels when a player leaves and restarts with another player", () => {
  const w = setup(); build(w); w.advance(20_000); w.callbacks.onPlayerLeave("p2");
  w.advance(30_000); step(w); assert.equal(block(w), "Ice");
  w.addPlayer("p3", "Player3"); w.callbacks.onPlayerJoin("p3");
  w.advance(29_999); step(w); assert.equal(block(w), "Ice");
  w.advance(1); step(w); assert.equal(block(w), "Ice Bricks");
});

test("write failures and unloaded cracking transitions retry without overwriting other blocks", () => {
  const w = setup(); w.state.failedBlockWrites.add("1087,1218,-921");
  build(w); assert.ok(w.state.logs.some((s) => s.includes("arena rebuild")));
  w.state.failedBlockWrites.clear(); build(w); w.advance(30_000);
  step(w); assert.equal(block(w), "Ice Bricks");
  w.state.unloadedChunks.add("33,38,-29"); w.advance(800);
  w.state.unloadedChunks.clear(); w.advance(1); assert.equal(block(w), "Ice Bricks Slab");
  w.callbacks.api.setBlock(1087, 1218, -921, "Stone"); w.advance(750);
  assert.equal(block(w), "Stone");
});

test("other variations never build or crack ice", () => {
  const w = createWorld(); w.addPlayer("p1", "Alice"); w.callbacks.onPlayerJoin("p1");
  tick(w, 100); step(w); assert.equal(w.state.blockWrites.length, 0);
});

test("losing a chunk during construction or before start forces a complete rebuild", () => {
  const w = setup();
  tick(w, 10); assert.ok(w.state.blockWrites.length > 0 && w.state.blocks.size < 8128);
  w.state.unloadedChunks.add("33,36,-29");
  w.advance(50); w.state.unloadedChunks.clear();
  build(w); assert.ok(w.state.blockWrites.length > 8128);
  w.state.unloadedChunks.add("33,36,-29"); w.advance(30_000);
  step(w); assert.equal(block(w), "Ice");
  assert.deepEqual(w.state.players.get("p1").pos, [1088, 1223, -920]);
  w.state.unloadedChunks.clear(); build(w);
  assertStartingPosition(w, "p1");
});

test("waiting players are returned to the platform while spectators can fly", () => {
  const w = setup();
  w.setPosition("p1", [1088, 1212.9, -920]); w.advance(50);
  assert.deepEqual(w.state.players.get("p1").pos, [1088, 1223, -920]);
  play(w); w.addPlayer("p3", "Late"); w.callbacks.onPlayerJoin("p3");
  w.setPosition("p3", [1088, 1200, -920]); w.advance(50);
  assert.deepEqual(w.state.players.get("p3").pos, [1088, 1200, -920]);
  assert.equal(w.state.gamemodes.get("p3"), "spectator");
  assert.doesNotMatch(w.text("p3"), /ELIMINATED/);
});


test("waiting players can reach the ice, but are rescued below ten blocks of the waiting point", () => {
  const w = setup(1); build(w);
  for (const y of [1222, 1219, 1213]) {
    w.setPosition("p1", [1087.5, y, -920.5]); w.advance(50);
    assert.deepEqual(w.state.players.get("p1").pos, [1087.5, y, -920.5]);
  }
  step(w); assert.equal(block(w), "Ice");
  w.setPosition("p1", [1087.5, 1212.99, -920.5]); w.advance(50);
  assert.deepEqual(w.state.players.get("p1").pos, [1088, 1223, -920]);
  assert.deepEqual(w.state.velocities.get("p1"), [0, 0, 0]);
  assert.equal(w.state.gamemodes.get("p1"), "survivaladventure");
  assert.doesNotMatch(w.text("p1"), /ELIMINATED/);
});

test("waiting fall protection also applies during countdown, never during the round", () => {
  const w = setup(2); build(w);
  w.setPosition("p1", [1087.5, 1219, -920.5]); w.advance(50);
  step(w); assert.equal(block(w), "Ice");
  assert.deepEqual(w.state.players.get("p1").pos, [1087.5, 1219, -920.5]);
  w.setPosition("p1", [1087.5, 1212.9, -920.5]); w.advance(50);
  assert.deepEqual(w.state.players.get("p1").pos, [1088, 1223, -920]);
  w.advance(30_000);
  w.setPosition("p1", [1087.5, 1212.9, -920.5]); w.advance(50);
  assert.deepEqual(w.state.players.get("p1").pos, [1087.5, 1212.9, -920.5]);
  step(w); assert.equal(block(w), "Ice Bricks");
});

const inventory = (w, id) => w.state.inventories.get(id) || [];
function click(w, id, target) { w.callbacks.onPlayerClick(id, false, 0, 0, 0, "Air", target); }
function pvp(w, a, b, item = "Stick") {
  return w.callbacks.onPlayerDamagingOtherPlayer(a, b, 27, item, "Body", "db-" + a, { cause: "Melee" });
}

test("the push stick is supplied only to active players and removed at elimination and round end", () => {
  const w = setup(3); build(w);
  assert.equal(inventory(w, "p1").length, 0);
  w.advance(30_000);
  for (const id of ["p1", "p2", "p3"]) {
    assert.equal(inventory(w, id).length, 1);
    assert.equal(inventory(w, id)[0].item, "Stick");
    assert.equal(inventory(w, id)[0].attrs.customDisplayName, "Frosty Push");
    assert.equal(w.callbacks.onPlayerDropItem(id, 0, 0, 0, "Stick", 1, 0), "preventDrop");
  }
  w.addPlayer("late", "Late"); w.callbacks.onPlayerJoin("late");
  assert.equal(inventory(w, "late").length, 0);
  w.callbacks.api.giveItem("p1", "Diamond", 1);
  w.setPosition("p2", [1088, 1152, -920]); w.advance(50);
  assert.equal(inventory(w, "p2").length, 0);
  w.setPosition("p3", [1088, 1152, -920]); w.advance(50);
  assert.deepEqual(inventory(w, "p1").map((x) => x.item), ["Diamond"]);
  assert.equal(inventory(w, "p3").length, 0);
  build(w); w.advance(30_000);
  assert.equal(inventory(w, "p1").filter((x) => x.item === "Stick").length, 1);
});

test("PvP damage is zero everywhere in Ice Floor but unchanged in other variations", () => {
  const w = setup(2);
  assert.equal(pvp(w, "p1", "p2", "Diamond Sword"), 0);
  assert.equal(pvp(w, "unknown", "p2", "Snowball"), 0);
  play(w);
  assert.equal(pvp(w, "p1", "p2"), 0);
  w.addPlayer("late", "Late"); w.callbacks.onPlayerJoin("late");
  assert.equal(pvp(w, "late", "p1"), 0);
  assert.equal(pvp(w, "p1", "late"), 0);
  w.setVariation("default"); assert.equal(pvp(w, "p1", "p2"), undefined);
  const snow = createWorld(); snow.setVariation("snowball_fight");
  for (const id of ["p1", "p2"]) { snow.addPlayer(id, id); snow.callbacks.onPlayerJoin(id); }
  snow.advance(30_000);
  assert.equal(snow.callbacks.onPlayerDamagingOtherPlayer("p1", "p2", 10, "Snowball", "Body", "db-p1", { cause: "Projectile" }), 150);
});

test("only active players holding the stick can push a nearby active target, with cooldown", () => {
  const w = setup(3); build(w);
  w.callbacks.api.giveItem("p1", "Stick", 1);
  w.setPosition("p1", [1088, 1219, -920]); w.setPosition("p2", [1090, 1219, -920]);
  click(w, "p1", "p2"); assert.equal(w.state.impulses.length, 0); // waiting
  w.state.inventories.set("p1", []); w.advance(30_000);
  w.setPosition("p1", [1088, 1219, -920]); w.setPosition("p2", [1090, 1219, -920]);
  w.addPlayer("late", "Late"); w.callbacks.onPlayerJoin("late");
  click(w, "p1", "p2"); assert.deepEqual(w.state.impulses[0], ["p2", 8, 3, 0]);
  click(w, "p1", "p2"); assert.equal(w.state.impulses.length, 1);
  w.advance(599); click(w, "p1", "p2"); assert.equal(w.state.impulses.length, 1);
  w.advance(1); click(w, "p1", "p2"); assert.equal(w.state.impulses.length, 2);
  w.advance(600); w.state.heldItems.set("p1", { name: "Diamond Sword", amount: 1 });
  click(w, "p1", "p2"); assert.equal(w.state.impulses.length, 2);
  w.state.heldItems.delete("p1");
  w.setPosition("p2", [1092, 1219, -920]); click(w, "p1", "p2");
  click(w, "p1", "late"); click(w, "late", "p1"); click(w, "p1", "p1");
  assert.equal(w.state.impulses.length, 2);
  w.setPosition("p2", [1088, 1219, -920]); w.state.facing.set("p1", [0, 0, -1]);
  click(w, "p1", "p2");
  assert.deepEqual(w.state.impulses[2], ["p2", 0, 3, -8]);
  w.setPosition("p3", [1088, 1152, -920]); w.advance(50);
  w.advance(600); click(w, "p3", "p1"); click(w, "p1", "p3");
  assert.equal(w.state.impulses.length, 3);
});

test("stick failures retry and native knockback options are restored on leave", () => {
  const w = createWorld(); w.setVariation("ice_floor");
  w.addPlayer("p1", "Player1"); w.state.clientOptions.push(["p1", "horizontalKnockbackMultiplier", 2], ["p1", "verticalKnockbackMultiplier", 1.5]);
  w.callbacks.onPlayerJoin("p1"); w.addPlayer("p2", "Player2"); w.callbacks.onPlayerJoin("p2");
  assert.equal(w.option("p1", "horizontalKnockbackMultiplier"), 0);
  assert.equal(w.option("p1", "verticalKnockbackMultiplier"), 0);
  w.state.failGiveFor.add("p1"); play(w); assert.equal(inventory(w, "p1").length, 0);
  w.state.failGiveFor.delete("p1"); w.advance(999); assert.equal(inventory(w, "p1").length, 0);
  w.advance(1); assert.equal(inventory(w, "p1")[0].item, "Stick");
  w.state.failRemoveFor.add("p1");
  w.setPosition("p2", [1088, 1152, -920]); w.advance(50);
  assert.equal(inventory(w, "p1")[0].item, "Stick");
  w.state.failRemoveFor.delete("p1"); w.advance(50); assert.equal(inventory(w, "p1").length, 0);
  w.callbacks.onPlayerLeave("p1");
  assert.equal(w.option("p1", "horizontalKnockbackMultiplier"), 2);
  assert.equal(w.option("p1", "verticalKnockbackMultiplier"), 1.5);
});

test("ice accelerates from 750ms to 500ms and 250ms per stage as the round progresses", () => {
  for (const [elapsed, duration] of [[0, 750], [60_000, 500], [120_000, 250], [600_000, 250]]) {
    const w = setup(); play(w); if (elapsed) w.advance(elapsed);
    step(w); assert.equal(block(w), "Ice Bricks");
    w.advance(duration - 1); assert.equal(block(w), "Ice Bricks");
    w.advance(1); assert.equal(block(w), "Ice Bricks Slab");
    w.advance(duration - 1); assert.equal(block(w), "Ice Bricks Slab");
    w.advance(1); assert.equal(block(w), "Air");
  }
});

test("each stage lasts its full interval after a late tick, and the next round resets the speed", () => {
  const w = setup(); play(w); w.advance(120_000); step(w);
  w.advance(2_000); assert.equal(block(w), "Ice Bricks Slab");
  w.advance(249); assert.equal(block(w), "Ice Bricks Slab");
  w.advance(1); assert.equal(block(w), "Air");
  w.setPosition("p2", [1088, 1152, -920]); w.advance(50);
  build(w); w.advance(30_000); step(w);
  w.advance(749); assert.equal(block(w), "Ice Bricks");
  w.advance(1); assert.equal(block(w), "Ice Bricks Slab");
});

test("stick impulse failures are contained and a later attempt can succeed", () => {
  const w = setup(); play(w);
  w.setPosition("p1", [1088, 1219, -920]); w.setPosition("p2", [1088, 1219, -918]);
  w.state.failImpulseFor.add("p2"); click(w, "p1", "p2");
  assert.equal(w.state.impulses.length, 0);
  assert.equal(pvp(w, "p1", "p2"), 0);
  assert.ok(w.state.logs.some((message) => message.includes("stick push")));
  w.state.failImpulseFor.delete("p2");
  w.setPosition("p2", [1088, 1219]); click(w, "p1", "p2");
  assert.equal(w.state.impulses.length, 0);
  w.setPosition("p2", [1088, 1219, -918]); click(w, "p1", "p2");
  assert.deepEqual(w.state.impulses[0], ["p2", 0, 3, 8]);
});

test("each ice tile keeps the same interval for both stages even across a speed change", () => {
  const w = setup(); play(w); w.advance(59_999); step(w);
  w.advance(500); assert.equal(block(w), "Ice Bricks");
  w.advance(1); assert.equal(block(w), "Ice Bricks Slab");
  w.advance(500); assert.equal(block(w), "Ice Bricks Slab");
  w.advance(1); assert.equal(block(w), "Air");
});

test("Ice Floor uses survival adventure for waiting and active players and restores eliminated spectators", () => {
  const w = setup(3);
  for (const id of ["p1", "p2", "p3"]) assert.equal(w.state.gamemodes.get(id), "survivaladventure");
  play(w);
  for (const id of ["p1", "p2", "p3"]) assert.equal(w.state.gamemodes.get(id), "survivaladventure");
  w.setPosition("p1", [1088, 1219, -920]); w.setPosition("p2", [1090, 1219, -920]);
  click(w, "p1", "p2"); assert.deepEqual(w.state.impulses[0], ["p2", 8, 3, 0]);
  assert.equal(pvp(w, "p1", "p2"), 0);
  w.setPosition("p3", [1088, 1152, -920]); w.advance(50);
  assert.equal(w.state.gamemodes.get("p3"), "spectator");
  w.setPosition("p2", [1088, 1152, -920]); w.advance(50);
  for (const id of ["p1", "p2", "p3"]) assert.equal(w.state.gamemodes.get(id), "survivaladventure");
  w.setVariation("default"); w.callbacks.onPlayerJoin("p3");
  assert.equal(w.state.gamemodes.get("p3"), "peacefuladventure");
});

test("a failed or silently rejected survival mode delays the round and is retried", () => {
  for (const failure of ["failGamemodeFor", "ignoreGamemodeFor", "failGamemodeReadsFor"]) {
    const w = createWorld(); w.setVariation("ice_floor");
    w.addPlayer("p1", "p1"); w.callbacks.onPlayerJoin("p1");
    w.state[failure].add(failure === "failGamemodeReadsFor" ? "p2" : "p2:survivaladventure");
    w.addPlayer("p2", "p2"); w.callbacks.onPlayerJoin("p2");
    play(w);
    assert.deepEqual(w.state.players.get("p1").pos, [1088, 1223, -920]);
    assert.equal(inventory(w, "p1").length, 0);
    assert.ok(w.state.logs.some(message => message.includes("player gamemode")));
    w.state[failure].clear(); w.advance(1000);
    assert.equal(w.state.gamemodes.get("p2"), "survivaladventure");
    assertStartingPosition(w, "p1"); assert.equal(inventory(w, "p1")[0].item, "Stick");
  }
});

test("the start verifies the actual mode again even if it changed during the wait", () => {
  const w = setup(); build(w); w.state.gamemodes.set("p2", "peacefuladventure");
  w.state.failGamemodeFor.add("p2:survivaladventure"); w.advance(30_000);
  assert.deepEqual(w.state.players.get("p1").pos, [1088, 1223, -920]);
  w.state.failGamemodeFor.clear(); w.advance(1000);
  assert.equal(w.state.gamemodes.get("p2"), "survivaladventure");
  assertStartingPosition(w, "p2");
});
