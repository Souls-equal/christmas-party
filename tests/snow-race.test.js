import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

const WAITING = [-769.5, 1059, -916.5];
const START = [-787.5, 1059, -894.5];
function join(w, id, db) { w.addPlayer(id, id, db); w.callbacks.onPlayerJoin(id); }
function setup(count = 2) {
  const w = createWorld(); w.setVariation("snow_race"); w.state.raceFloor = true;
  for (let i = 1; i <= count; i++) join(w, "p" + i);
  return w;
}
function start(w) { for (let i = 0; i < 60; i++) w.advance(0); w.advance(30_000); }
function kart(w, id) { return w.state.mounted.get(id); }
function drive(w, id, pos) { const vehicle = kart(w, id); assert.ok(vehicle); w.callbacks.api.setPosition(vehicle, ...pos); }
function score(w, id) { return w.playerDb(id, "cp.score") || 0; }
function arm(w, ...ids) { for (const id of ids) drive(w, id, [START[0] + 110, START[1], START[2]]); w.advance(50); }
function finish(w, ...ids) { for (const id of ids) drive(w, id, [START[0] - 10, START[1], START[2]]); w.advance(50); }

test("NPC configuration, waiting spawn, countdown, exact kart spawns and camera direction", () => {
  const w = setup(1);
  assert.deepEqual(w.state.players.get("p1").pos, WAITING);
  w.advance(60_000); assert.equal(w.state.vehicles.size, 0);
  join(w, "p2"); for (let i = 0; i < 60; i++) w.advance(0);
  w.advance(29_999); assert.equal(w.state.vehicles.size, 0);
  w.advance(1); assert.equal(w.state.vehicles.size, 2);
  for (const id of ["p1", "p2"]) {
    const v = w.state.vehicles.get(kart(w, id));
    assert.equal(v.type, "White Kart"); assert.equal(v.owner, id);
    assert.deepEqual(v.pos, START); assert.deepEqual(w.state.cameraDirections.get(id), [0, -0.2, 1]);
    assert.deepEqual(w.state.players.get(id).pos, START);
  }
  assert.match(visibleText(w.option("p1", "RightInfoText")), /SNOW RACE/);
  assert.equal(w.callbacks.onPlayerDamagingOtherPlayer("p1", "p2", 25, "Stick", "Body", "db-p1", {}), 0);
});

test("finishing needs leaving the start area, handles swept crossings, and ranks by order", () => {
  const w = setup(3); start(w); w.advance(1000);
  assert.equal(w.state.vehicles.size, 3); assert.equal(score(w, "p1"), 0);
  arm(w, "p1", "p2", "p3"); finish(w, "p1");
  assert.equal(w.state.gamemodes.get("p1"), "spectator");
  assert.equal(w.state.vehicles.size, 2);
  finish(w, "p2"); finish(w, "p3");
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3")], [30, 20, 10]);
  assert.match(w.text("p1"), /#1 p1\s+\+30 points/);
  assert.match(w.text("p2"), /#3 p3\s+\+10 points/);
  assert.equal(w.state.vehicles.size, 0);
  for (const id of ["p1", "p2", "p3"]) assert.deepEqual(w.state.players.get(id).pos, WAITING);
  w.advance(50); assert.equal(score(w, "p1"), 30);
});

test("same-tick finishes tie, and unfinished players share remaining places after 60 seconds", () => {
  const w = setup(4); start(w); arm(w, "p1", "p2", "p3", "p4"); finish(w, "p1", "p2");
  w.advance(59_999); assert.equal(score(w, "p1"), 0);
  w.advance(1);
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3"), score(w, "p4")], [35, 35, 15, 15]);
  assert.equal(w.state.vehicles.size, 0);
});

test("late joiners spectate, are confined, and race in the next round", () => {
  const w = setup(); start(w); join(w, "late");
  assert.equal(w.state.gamemodes.get("late"), "spectator"); assert.equal(kart(w, "late"), undefined);
  w.setPosition("late", [0, 1059, 0]); w.advance(50);
  assert.deepEqual(w.state.players.get("late").pos, WAITING);
  arm(w, "p1", "p2"); finish(w, "p1", "p2"); assert.equal(score(w, "late"), 0);
  assert.equal(w.state.gamemodes.get("late"), "peacefuladventure");
  start(w); assert.ok(kart(w, "late"));
});

test("continuous falls over 13 blocks recover to a recent safe surface, not the last bump", () => {
  const w = setup(); start(w);
  const vehicle = kart(w, "p1");
  w.state.grounded.add(vehicle);
  const safe = [START[0] + 10, START[1], START[2]];
  drive(w, "p1", safe);
  for (let i = 0; i < 6; i++) w.advance(100);
  w.state.grounded.delete(vehicle);
  // A small bump and an ordinary drop do not trigger a return.
  for (const y of [1058, 1056, 1052, 1046]) {
    drive(w, "p1", [safe[0] + 2, y, safe[2]]); w.advance(100);
    assert.equal(w.state.vehicles.get(vehicle).pos[1], y);
  }
  drive(w, "p1", [safe[0] + 2, 1045.9, safe[2]]); w.advance(100);
  assert.deepEqual(w.state.vehicles.get(vehicle).pos, safe);
  assert.deepEqual(w.state.players.get("p1").pos, safe);
  assert.deepEqual(w.state.velocities.get(vehicle), [0, 0, 0]);
  assert.deepEqual(w.state.velocities.get("p1"), [0, 0, 0]);
  w.advance(50); assert.deepEqual(w.state.vehicles.get(vehicle).pos, safe);
});

test("safe height follows a lower road, while unloaded ground is never saved", () => {
  const w = setup(); start(w); const vehicle = kart(w, "p1");
  const x = START[0] + 12, z = START[2];
  w.state.raceFloor = false;
  w.state.blocks.set([Math.floor(x), 1048, Math.floor(z)].join(","), "Ice");
  w.state.grounded.add(vehicle);
  drive(w, "p1", [x, 1049, z]);
  for (let i = 0; i < 6; i++) w.advance(100);
  w.state.grounded.delete(vehicle);
  drive(w, "p1", [x, 1045, z]); w.advance(100);
  assert.equal(w.state.vehicles.get(vehicle).pos[1], 1045);
  drive(w, "p1", [x, 1035.9, z]); w.advance(100);
  assert.deepEqual(w.state.vehicles.get(vehicle).pos, [x, 1049, z]);
  const u = setup(); start(u); const v = kart(u, "p1");
  const ux = START[0] + 30;
  u.state.unloadedChunks.add([Math.floor(ux / 32), Math.floor(1059 / 32), Math.floor(z / 32)].join(","));
  u.state.grounded.add(v); drive(u, "p1", [ux, 1059, z]);
  for (let i = 0; i < 6; i++) u.advance(100);
  drive(u, "p1", [ux, 1045, z]); u.advance(100);
  assert.deepEqual(u.state.vehicles.get(v).pos, START);
});

test("failed kart spawn or mount rolls back all karts and retries without starting early", () => {
  for (const failure of ["spawn", "mount"]) {
    const w = setup();
    if (failure === "spawn") w.state.failVehicleSpawnFor.add("p2"); else w.state.failMountFor.add("p2");
    start(w); assert.equal(w.state.vehicles.size, 0); assert.equal(w.state.mounted.size, 0);
    assert.match(visibleText(w.option("p1", "RightInfoText")), /Preparing karts/);
    w.state.failVehicleSpawnFor.clear(); w.state.failMountFor.clear();
    w.advance(999); assert.equal(w.state.vehicles.size, 0);
    w.advance(1); assert.equal(w.state.vehicles.size, 2);
  }
});

test("dismounts remount the owner, lost karts respawn, and cleanup retries failures", () => {
  const w = setup(); start(w); const old = kart(w, "p1");
  w.callbacks.api.exitPlayerVehicle("p1"); assert.equal(kart(w, "p1"), undefined);
  w.advance(50); assert.equal(kart(w, "p1"), old);
  w.callbacks.api.despawnVehicle(old); w.advance(50);
  assert.ok(kart(w, "p1")); assert.notEqual(kart(w, "p1"), old);
  w.state.failVehicleDespawn = true; w.removePlayer("p2");
  assert.equal(w.state.vehicles.size, 2);
  w.state.failVehicleDespawn = false; w.advance(50); assert.equal(w.state.vehicles.size, 1);
  w.removePlayer("p1"); assert.equal(w.state.vehicles.size, 0);
});

test("departure is ranked last; a finisher who leaves remains ranked and can claim pending points", () => {
  const w = setup(3); start(w); w.removePlayer("p3"); assert.equal(score(w, "p3"), 10);
  arm(w, "p1", "p2"); finish(w, "p1");
  w.removePlayer("p1"); finish(w, "p2");
  assert.equal(score(w, "p2"), 20); assert.equal(score(w, "p1"), 0);
  assert.match(w.lobbyDb("cp.pendingScores"), /db-p1/);
  join(w, "p1", "db-p1"); assert.equal(score(w, "p1"), 30);
});

test("NPC interaction, countdown cancellation, cleanup on close and variation isolation", () => {
  const hub = createWorld(); join(hub, "p1");
  const npc = [...hub.state.mobs].find(([, m]) => m.name === "Snow Race");
  assert.deepEqual(npc[1].pos, [60.5, 140, 65.5]);
  hub.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", npc[0]);
  assert.deepEqual(hub.state.matchmakes, [["p1", "snow_race"]]);
  const w = setup(); w.advance(10_000); w.removePlayer("p2"); w.advance(30_000);
  assert.equal(w.state.vehicles.size, 0);
  join(w, "p2"); start(w); w.callbacks.onClose(); assert.equal(w.state.vehicles.size, 0);
  const other = createWorld(); other.setVariation("christmas_parkour"); join(other, "p1"); join(other, "p2"); other.advance(60_000);
  assert.equal(other.state.vehicles.size, 0);
  assert.equal(other.callbacks.onPlayerDamagingOtherPlayer("p1", "p2", 20, "Stick", "Body", "db-p1", {}), undefined);
});

test("spectators and racers cannot take another player's kart", () => {
  const w = setup(); start(w); join(w, "late");
  const one = kart(w, "p1"), two = kart(w, "p2");
  w.callbacks.api.setPlayerVehicle("late", one);
  assert.equal(kart(w, "late"), undefined);
  w.advance(50); assert.equal(kart(w, "p1"), one);
  w.callbacks.api.setPlayerVehicle("p1", two);
  assert.equal(kart(w, "p1"), undefined);
  w.advance(50);
  assert.equal(kart(w, "p1"), one); assert.equal(kart(w, "p2"), two);
});

test("a fall waits rather than teleporting into an unloaded safe chunk", () => {
  const w = setup(); start(w); const v = kart(w, "p1");
  const chunk = [Math.floor(START[0] / 32), Math.floor((START[1] - 1) / 32), Math.floor(START[2] / 32)].join(",");
  w.state.unloadedChunks.add(chunk);
  drive(w, "p1", [START[0] + 5, 1045, START[2]]); w.advance(50);
  assert.equal(w.state.vehicles.get(v).pos[1], 1045);
  w.state.unloadedChunks.delete(chunk); w.advance(50);
  assert.deepEqual(w.state.vehicles.get(v).pos, START);
});

test("a fall rescue to the start never counts as crossing the finish", () => {
  const w = setup(); start(w); arm(w, "p1");
  drive(w, "p1", [START[0] + 30, 1045, START[2]]); w.advance(50);
  assert.deepEqual(w.state.players.get("p1").pos, START);
  w.advance(100); assert.equal(w.state.vehicles.size, 2);
  assert.doesNotMatch(w.text("p1"), /FIRST FINISH/);
});

test("a racer cannot finish until both 200 travelled and more than 100 away are met", () => {
  const w = setup(); start(w);
  // Exactly 100 away is not more than 100, even after driving 400 blocks.
  for (let i = 0; i < 2; i++) {
    drive(w, "p1", [START[0] + 100, START[1], START[2]]); w.advance(50);
    drive(w, "p1", START); w.advance(50);
  }
  assert.equal(w.state.vehicles.size, 2);
  assert.doesNotMatch(w.text("p1"), /FIRST FINISH/);
  drive(w, "p1", [START[0] + 100.1, START[1], START[2]]); w.advance(50);
  drive(w, "p1", START); w.advance(50);
  assert.equal(w.state.gamemodes.get("p1"), "spectator");
});

test("100.1 away is insufficient when 200 blocks have not been travelled at finish entry", () => {
  const w = setup(); start(w);
  drive(w, "p1", [START[0] + 100.1, START[1], START[2]]); w.advance(50);
  // Entry is at radius 5: distance at entry is 195.2, although the full
  // segment ending at the centre totals 200.2.
  drive(w, "p1", START); w.advance(50);
  assert.equal(w.state.vehicles.size, 2);
  assert.doesNotMatch(w.text("p1"), /FIRST FINISH/);
  drive(w, "p1", [START[0] + 10, START[1], START[2]]); w.advance(50);
  drive(w, "p1", START); w.advance(50);
  assert.equal(w.state.gamemodes.get("p1"), "spectator");
});

test("exactly 200 blocks travelled at finish entry qualifies if more than 100 away", () => {
  const w = setup(); start(w);
  drive(w, "p1", [START[0] + 102.5, START[1], START[2]]); w.advance(50);
  drive(w, "p1", [START[0] + 5, START[1], START[2]]); w.advance(50);
  assert.equal(w.state.gamemodes.get("p1"), "spectator");
});

test("staying at the line or being the sole remaining racer cannot cause an unqualified victory", () => {
  const w = setup(); start(w);
  w.advance(60_000); assert.equal(w.state.vehicles.size, 2);
  w.removePlayer("p2"); w.advance(60_000);
  assert.ok(kart(w, "p1")); assert.equal(score(w, "p1"), 0);
  assert.doesNotMatch(w.text("p1"), /FIRST FINISH|ROUND RESULTS/);
  arm(w, "p1"); finish(w, "p1");
  assert.equal(score(w, "p1"), 20);
});

test("a race with no finishers is canceled without awarding the last departing racer first place", () => {
  const w = setup(); start(w); join(w, "late");
  w.removePlayer("p2"); w.removePlayer("p1");
  assert.equal(score(w, "p1"), 0);
  assert.equal(score(w, "p2"), 10);
  assert.match(w.text("late"), /RACE CANCELED/);
  assert.doesNotMatch(w.text("late"), /FIRST FINISH|ROUND RESULTS/);
});

test("fall recovery and recreating a kart never count teleport distance toward qualification", () => {
  const w = setup(); start(w);
  drive(w, "p1", [START[0] + 110, START[1], START[2]]); w.advance(50);
  drive(w, "p1", [START[0] + 110, 1045, START[2]]); w.advance(50);
  assert.deepEqual(w.state.players.get("p1").pos, START);
  w.advance(50); // rebase after the recovery
  drive(w, "p1", [START[0] + 10, START[1], START[2]]); w.advance(50);
  drive(w, "p1", START); w.advance(50);
  assert.doesNotMatch(w.text("p1"), /FIRST FINISH/);
  const w2 = setup(); start(w2); const old = kart(w2, "p1");
  w2.callbacks.api.exitPlayerVehicle("p1");
  w2.callbacks.api.setPosition(old, START[0] + 150, START[1], START[2]);
  w2.advance(50); w2.advance(50); // remount, then rebase at the kart's position
  drive(w2, "p1", START); w2.advance(50);
  assert.doesNotMatch(w2.text("p1"), /FIRST FINISH/);
});

test("qualification is per racer, progress is visible, and progress resets for the next race", () => {
  const w = setup(); start(w);
  drive(w, "p1", [START[0] + 110, START[1], START[2]]); w.advance(1000);
  const panel = visibleText(w.option("p1", "RightInfoText"));
  assert.match(panel, /Travel: 110 \/ 200/);
  assert.match(panel, /Over 100 blocks away: Done/);
  assert.match(visibleText(w.option("p2", "RightInfoText")), /Travel: 0 \/ 200/);
  finish(w, "p1");
  w.advance(60_000);
  assert.deepEqual([score(w, "p1"), score(w, "p2")], [20, 10]);
  start(w);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Travel: 0 \/ 200/);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Over 100 blocks away: Not yet/);
  drive(w, "p1", [START[0] + 10, START[1], START[2]]); w.advance(50);
  drive(w, "p1", START); w.advance(50);
  assert.equal(w.state.vehicles.size, 2);
});
