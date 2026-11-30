import test from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "./support/harness.js";
function setup(variation, count = 3) {
  const w = createWorld(); w.setVariation(variation);
  for (let i = 1; i <= count; i++) { w.addPlayer("p" + i, "Player" + i); w.callbacks.onPlayerJoin("p" + i); }
  if (variation === "ice_floor") for (let i = 0; i < 80; i++) w.advance(50);
  w.advance(30_000);
  return w;
}
function late(w, id = "late") { w.addPlayer(id, "Late"); w.callbacks.onPlayerJoin(id); }
function eliminateSnow(w, id = "p2") {
  for (let i = 0; i < 3; i++) {
    w.callbacks.onPlayerDamagingOtherPlayer("p1", id, 10, "Snowball", "Body", "db-p1", { cause: "Projectile" });
    w.callbacks.onAttemptKillPlayer(id, "p1");
    w.callbacks.onPlayerKilledOtherPlayer("p1", id, 30, "Snowball");
    w.state.players.get(id).alive = false;
    w.advance(50);
    if (i < 2) { w.callbacks.onRespawnRequest(id); w.state.players.get(id).alive = true; w.advance(50); }
  }
  w.callbacks.onRespawnRequest(id); w.state.players.get(id).alive = true; w.advance(50);
}

test("late and eliminated players spectate freely in Ice Floor, but do not crack tiles", () => {
  const w = setup("ice_floor"); late(w);
  assert.equal(w.state.gamemodes.get("late"), "spectator");
  assert.equal(w.option("late", "gameCamera"), undefined);
  w.setPosition("p2", [1088, 1152, -920]); w.advance(50);
  assert.equal(w.state.gamemodes.get("p2"), "spectator");
  assert.deepEqual(w.state.players.get("p2").pos, [1088, 1223, -920]);
  w.callbacks.onBlockStandStart("p2", 1087, 1218, -921, "Ice");
  assert.equal(w.callbacks.api.getBlock(1087, 1218, -921), "Ice");
  w.setPosition("p2", [1088, 1180, -920]); w.advance(50);
  assert.deepEqual(w.state.players.get("p2").pos, [1088, 1180, -920]);
});

test("late and eliminated Snowball Fight players use free native spectator after respawn", () => {
  const w = setup("snowball_fight"); late(w); eliminateSnow(w);
  assert.equal(w.state.gamemodes.get("late"), "spectator");
  assert.equal(w.state.gamemodes.get("p2"), "spectator");
  assert.equal(w.option("p2", "gameCamera"), undefined);
  assert.equal(w.option("p2", "speedMultiplier"), undefined);
  assert.equal(w.callbacks.onPlayerDamagingOtherPlayer("p2", "p1", 10, "Snowball", "Body", "db-p2", {}), "preventDamage");
});

test("spectators in both games are limited to a 350-block sphere around that game's spawn", () => {
  for (const [variation, anchor] of [["snowball_fight", [-878, 1052, 1057]], ["ice_floor", [1088, 1218, -920]]]) {
    const w = setup(variation); late(w);
    w.setPosition("late", [anchor[0] + 350, anchor[1], anchor[2]]); w.advance(50);
    assert.deepEqual(w.state.players.get("late").pos, [anchor[0] + 350, anchor[1], anchor[2]]);
    w.setPosition("late", [anchor[0] + 351, anchor[1], anchor[2]]); w.advance(50);
    assert.deepEqual(w.state.players.get("late").pos, anchor);
    assert.deepEqual(w.state.velocities.get("late"), [0, 0, 0]);
    w.setPosition("late", [anchor[0] + 300, anchor[1] + 200, anchor[2]]); w.advance(50);
    assert.deepEqual(w.state.players.get("late").pos, anchor);
    // No restriction is applied to active players.
    w.setPosition("p1", [anchor[0] + 351, anchor[1], anchor[2]]); w.advance(50);
    assert.deepEqual(w.state.players.get("p1").pos, [anchor[0] + 351, anchor[1], anchor[2]]);
  }
});

test("spectator modes are restored at Ice Floor round end and Snowball next round or leave", () => {
  const ice = setup("ice_floor", 2); late(ice); ice.setPosition("p2", [1088, 1152, -920]); ice.advance(50);
  assert.equal(ice.state.gamemodes.get("late"), "peacefuladventure");
  assert.equal(ice.state.gamemodes.get("p2"), "peacefuladventure");
  const snow = setup("snowball_fight", 2); late(snow); eliminateSnow(snow);
  assert.equal(snow.state.gamemodes.get("p2"), "spectator");
  snow.advance(30_000);
  assert.equal(snow.state.gamemodes.get("p2"), "survivaladventure");
  const snow2 = setup("snowball_fight", 2); late(snow2); snow2.callbacks.onPlayerLeave("late");
  assert.equal(snow2.state.gamemodes.get("late"), "survivaladventure");
  const ice2 = setup("ice_floor", 2); late(ice2); ice2.callbacks.onPlayerLeave("late");
  assert.equal(ice2.state.gamemodes.get("late"), "peacefuladventure");
});

test("failed or silently rejected spectator gamemode is logged and retried", () => {
  const w = setup("ice_floor");
  w.state.failGamemodeFor.add("late:spectator"); late(w);
  assert.equal(w.state.gamemodes.get("late"), "peacefuladventure");
  assert.ok(w.state.logs.some((line) => line.includes("gamemode spectator")));
  w.state.failGamemodeFor.clear(); w.state.ignoreGamemodeFor.add("late:spectator");
  w.advance(1000);
  assert.ok(w.state.logs.some((line) => line.includes("requested spectator")));
  w.state.ignoreGamemodeFor.clear(); w.advance(1000);
  assert.equal(w.state.gamemodes.get("late"), "spectator");
});

test("a failed restore blocks starting a Snowball round until mode is restored", () => {
  const w = setup("snowball_fight", 2); late(w); eliminateSnow(w);
  w.state.failGamemodeFor.add("p2:survivaladventure");
  w.advance(30_000);
  assert.equal(w.state.gamemodes.get("p2"), "spectator");
  assert.equal(w.callbacks.onPlayerDamagingOtherPlayer("p1", "p2", 10, "Snowball", "Body", "db-p1", {}), "preventDamage");
  w.state.failGamemodeFor.clear(); w.advance(50);
  assert.equal(w.state.gamemodes.get("p2"), "survivaladventure");
  assert.equal(w.callbacks.onPlayerDamagingOtherPlayer("p1", "p2", 10, "Snowball", "Body", "db-p1", {}), 30);
});

test("failed Ice Floor spectator restore prevents the next round until it succeeds", () => {
  const w = setup("ice_floor", 2); late(w);
  w.state.failGamemodeFor.add("late:peacefuladventure");
  w.setPosition("p2", [1088, 1152, -920]); w.advance(50);
  assert.equal(w.state.gamemodes.get("late"), "spectator");
  for (let i = 0; i < 80; i++) w.advance(50);
  w.advance(30_000);
  assert.deepEqual(w.state.players.get("p1").pos, [1088, 1223, -920]);
  w.state.failGamemodeFor.clear(); w.advance(50);
  assert.equal(w.state.gamemodes.get("late"), "peacefuladventure");
  assert.deepEqual(w.state.players.get("p1").pos, [1088, 1219, -920]);
});

test("a failed restoration on leave is discarded; a later join is reset normally", () => {
  const w = setup("ice_floor", 2); late(w);
  w.state.failGamemodeFor.add("late:peacefuladventure");
  w.callbacks.onPlayerLeave("late"); w.state.failGamemodeFor.clear();
  w.setVariation("default"); w.callbacks.onPlayerJoin("late");
  assert.equal(w.state.gamemodes.get("late"), "peacefuladventure");
  w.setPosition("late", [9999, 9999, 9999]); w.advance(50);
  assert.deepEqual(w.state.players.get("late").pos, [9999, 9999, 9999]);
});

test("Hide & Seek does not put late players in spectator mode", () => {
  const w = setup("hide_seek", 2); late(w);
  assert.equal(w.state.gamemodes.get("late"), "peacefuladventure");
  w.setPosition("late", [9000, 1500, -2000]); w.advance(50);
  assert.deepEqual(w.state.players.get("late").pos, [9000, 1500, -2000]);
});
