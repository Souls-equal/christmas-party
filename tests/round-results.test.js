import test from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "./support/harness.js";

function setup(game, count = 3) {
  const w = createWorld();
  w.setVariation(game);
  for (let i = 1; i <= count; i++) { w.addPlayer("p" + i, "Player" + i); w.callbacks.onPlayerJoin("p" + i); }
  if (game === "ice_floor") for (let i = 0; i < 80; i++) w.advance(50);
  w.advance(30_000);
  return w;
}
const score = (w, id) => w.playerDb(id, "cp.score") || 0;
function fall(w, ...ids) { for (const id of ids) w.setPosition(id, [1088, 1152, -920]); w.advance(50); }
function eliminateSnowball(w, id) {
  for (let i = 0; i < 3; i++) {
    w.callbacks.onAttemptKillPlayer(id, "p1");
    w.callbacks.onPlayerKilledOtherPlayer("p1", id, 30, "Snowball Launcher");
    if (i < 2) { w.state.players.get(id).alive = true; w.advance(50); }
  }
}

test("Ice Floor starts at random distinct safe tiles and changes with the random source", () => {
  const a = setup("ice_floor", 8);
  const positions = [...a.state.players.values()].map((p) => p.pos);
  assert.equal(new Set(positions.map(String)).size, 8);
  for (const [x, y, z] of positions) {
    assert.equal(y, 1219);
    assert.ok((x - 1088) ** 2 + (z + 920) ** 2 <= 24 ** 2);
    assert.equal(a.callbacks.api.getBlock(Math.floor(x), 1218, Math.floor(z)), "Ice");
  }
  for (let i = 0; i < positions.length; i++) for (let j = 0; j < i; j++) {
    assert.ok((positions[i][0] - positions[j][0]) ** 2 + (positions[i][2] - positions[j][2]) ** 2 >= 9);
  }
  const b = createWorld(); b.setVariation("ice_floor"); b.state.random = 0.7;
  for (let i = 1; i <= 8; i++) { b.addPlayer("p" + i, "Player" + i); b.callbacks.onPlayerJoin("p" + i); }
  for (let i = 0; i < 80; i++) b.advance(50); b.advance(30_000);
  assert.notDeepEqual(b.state.players.get("p1").pos, positions[0]);
});

test("Ice Floor awards 10 per place, displays final ranks, and updates the global top", () => {
  const w = setup("ice_floor");
  w.addPlayer("late", "Late"); w.callbacks.onPlayerJoin("late");
  fall(w, "p3"); assert.equal(score(w, "p3"), 10);
  fall(w, "p2");
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3"), score(w, "late")], [30, 20, 10, 0]);
  assert.match(w.text("p1"), /ROUND RESULTS/);
  assert.match(w.text("p1"), /#1 Player1\s+\+30 points/);
  assert.match(w.text("late"), /#3 Player3\s+\+10 points/);
  assert.match(w.lobbyDb("cp.top20"), /Player1.*,30/);
  w.advance(50); assert.equal(score(w, "p1"), 30);
});

test("simultaneous falls split the points of the occupied places", () => {
  const w = setup("ice_floor", 3); fall(w, "p2", "p3");
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3")], [30, 15, 15]);
  assert.match(w.text("p1"), /#2 Player2\s+\+15 points/);
  const tied = setup("ice_floor", 2); fall(tied, "p1", "p2");
  assert.deepEqual([score(tied, "p1"), score(tied, "p2")], [15, 15]);
});

test("Snowball Fight awards on final elimination, excludes late spectators, and does not double award", () => {
  const w = setup("snowball_fight");
  w.addPlayer("late", "Late"); w.callbacks.onPlayerJoin("late");
  eliminateSnowball(w, "p3"); assert.equal(score(w, "p3"), 10);
  eliminateSnowball(w, "p2");
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3"), score(w, "late")], [30, 20, 10, 0]);
  assert.match(w.text("p1"), /#1 Player1\s+\+30 points/);
  w.callbacks.onPlayerKilledOtherPlayer("p1", "p2", 30, "Snowball Launcher");
  assert.equal(score(w, "p2"), 20);
});

test("Hide & Seek ranks the initial Seeker last, captured Hiders by survival, and uncaught Hiders tied", () => {
  const w = setup("hide_seek", 4);
  for (let i = 2; i <= 4; i++) w.setPosition("p" + i, [1170 + i * 10, 1028, 1097]);
  w.advance(10_000);
  w.setPosition("p2", [1131, 1028, 1097]);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  assert.equal(score(w, "p2"), 20);
  w.advance(8 * 60_000);
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3"), score(w, "p4")], [20, 20, 35, 35]);
  assert.match(w.text("p1"), /#1 Player3\s+\+35 points/);
  assert.match(w.text("p1"), /#4 Player1\s+\+10 points/);
});

test("leaving is an elimination, pays once and excludes late joiners from the ranking", () => {
  for (const game of ["ice_floor", "snowball_fight"]) {
    const w = setup(game, 3);
    w.callbacks.onPlayerLeave("p3");
    assert.equal(score(w, "p3"), 10);
    w.callbacks.onPlayerJoin("p3");
    w.callbacks.onPlayerLeave("p3");
    assert.equal(score(w, "p3"), 10);
    if (game === "ice_floor") fall(w, "p2"); else eliminateSnowball(w, "p2");
    assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3")], [30, 20, 10]);
  }
});

test("departure with unavailable PlayerId defers the credit until returning to the same lobby", () => {
  const w = setup("ice_floor", 2);
  w.state.unavailablePlayerDbId.add("p2");
  w.callbacks.onPlayerLeave("p2");
  assert.equal(score(w, "p2"), 0);
  assert.match(w.lobbyDb("cp.pendingScores"), /db-p2/);
  assert.equal(score(w, "p1"), 20);
  w.state.unavailablePlayerDbId.delete("p2");
  w.callbacks.onPlayerJoin("p2");
  assert.equal(score(w, "p2"), 10);
  w.callbacks.onPlayerJoin("p2");
  assert.equal(score(w, "p2"), 10);
  assert.match(w.text("p2"), /Recovered 10 points/);
});

test("a failed score write is queued and retried without falsely updating the leaderboard", () => {
  const w = setup("ice_floor", 2);
  w.state.failPlayerDbFor.add("p2"); fall(w, "p2");
  assert.equal(score(w, "p2"), 0);
  assert.match(w.lobbyDb("cp.pendingScores"), /db-p2/);
  w.state.failPlayerDbFor.delete("p2");
  w.callbacks.onPlayerJoin("p2");
  assert.equal(score(w, "p2"), 10);
  assert.equal(score(w, "p1"), 20);
});

test("Hide & Seek departure scores a Hider, and the original Seeker receives last place", () => {
  const w = setup("hide_seek", 3);
  w.callbacks.onPlayerLeave("p3");
  assert.equal(score(w, "p3"), 20);
  w.callbacks.onPlayerLeave("p1");
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3")], [10, 30, 20]);
  assert.match(w.text("p2"), /ROUND RESULTS/);
});

test("consecutive Ice Floor rounds accumulate on the global score", () => {
  const w = setup("ice_floor", 2);
  fall(w, "p2");
  for (let i = 0; i < 80; i++) w.advance(50);
  w.advance(30_000); fall(w, "p1");
  assert.deepEqual([score(w, "p1"), score(w, "p2")], [30, 30]);
});


test("a failed queue update does not pay the same pending points twice", () => {
  const w = setup("ice_floor", 2);
  w.state.unavailablePlayerDbId.add("p2");
  w.callbacks.onPlayerLeave("p2");
  w.state.unavailablePlayerDbId.delete("p2");
  w.state.failLobbyDbWrites = true;
  w.callbacks.onPlayerJoin("p2");
  assert.equal(score(w, "p2"), 0);
  w.state.failLobbyDbWrites = false;
  w.callbacks.onPlayerJoin("p2");
  w.callbacks.onPlayerJoin("p2");
  assert.equal(score(w, "p2"), 10);
});
