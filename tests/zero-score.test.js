import test from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "./support/harness.js";

function join(w, id, name = id) { w.addPlayer(id, name); w.callbacks.onPlayerJoin(id); }
function rawTop(w) { return JSON.parse(w.lobbyDb("cp.top20")); }

test("new zero-score players are absent from displayed and raw lobby/carried rankings", () => {
  const w = createWorld(); join(w, "p1", "Alice"); join(w, "p2", "Bob");
  assert.deepEqual(rawTop(w), []);
  assert.deepEqual(JSON.parse(w.playerDb("p1", "cp.top")), []);
  assert.deepEqual(JSON.parse(w.playerDb("p2", "cp.top")), []);
  assert.match(w.text("p1"), /No scores yet/);
  assert.doesNotMatch(w.text("p1"), /Alice - 0|Bob - 0/);
  w.callbacks.playerCommand("p1", "/cp score");
  assert.match(w.text("p1"), /Your score: 0/);
  assert.doesNotMatch(w.text("p1"), /Top 20 rank/);
});

test("legacy zero entries are removed from raw snapshots and never displayed", () => {
  const w = createWorld(); w.addPlayer("p1", "Viewer");
  w.state.lobbyDb.set("cp.top20", JSON.stringify([["old0", "OldZero", 0], ["winner", "Winner", 10], ["bad", "Bad", -2]]));
  w.state.playerDb.set("p1", new Map([["cp.top", JSON.stringify([["carried0", "CarriedZero", 0], ["champ", "Champion", 20]])]]));
  w.callbacks.onPlayerJoin("p1");
  assert.deepEqual(rawTop(w), [["champ", "Champion", 20], ["winner", "Winner", 10]]);
  assert.deepEqual(JSON.parse(w.playerDb("p1", "cp.top")), rawTop(w));
  assert.match(w.text("p1"), /1\. Champion - 20/);
  assert.match(w.text("p1"), /2\. Winner - 10/);
  assert.doesNotMatch(w.text("p1"), /OldZero|CarriedZero|Bad|Viewer - 0/);
});

test("earning a point adds a player, and resetting to zero removes stale positive copies while online", () => {
  const w = createWorld(); join(w, "p1", "Alice"); join(w, "p2", "Bob");
  w.api.addScore("p1", 1); w.api.addScore("p2", 5);
  assert.deepEqual(rawTop(w), [["db-p2", "Bob", 5], ["db-p1", "Alice", 1]]);
  w.api.sync("p2"); // Bob carries a positive snapshot for Alice.
  assert.equal(w.api.setScore("p1", 0), 0);
  assert.deepEqual(rawTop(w), [["db-p2", "Bob", 5]]);
  assert.equal(w.playerDb("p1", "cp.score"), 0);
  w.api.sync("p2"); // An older copy must not reintroduce an online zero-score player.
  assert.deepEqual(rawTop(w), [["db-p2", "Bob", 5]]);
  const before = w.state.messages.length;
  w.api.top("p2");
  assert.doesNotMatch(w.state.messages.slice(before).map(([, x]) => JSON.stringify(x)).join(""), /Alice/);
});

test("a DB read failure is not mistaken for a zero score and does not erase a known positive entry", () => {
  const w = createWorld(); join(w, "p1", "Alice");
  w.api.setScore("p1", 50);
  w.state.failPlayerDbFor.add("p1");
  w.api.sync("p1");
  assert.deepEqual(rawTop(w), [["db-p1", "Alice", 50]]);
  w.state.failPlayerDbFor.delete("p1");
  assert.equal(w.api.getScore("p1"), 50);
});

test("offline historical positives can spread, but zero-valued rows are never written", () => {
  const w = createWorld(); join(w, "p1", "Alice");
  w.state.playerDb.get("p1").set("cp.top", JSON.stringify([["offline", "Offline", 2], ["zero", "Zero", 0]]));
  w.api.sync("p1");
  assert.deepEqual(rawTop(w), [["offline", "Offline", 2]]);
  assert.ok(rawTop(w).every((row) => row[2] > 0));
});
