import test from "node:test";
import assert from "node:assert/strict";
import { storageKeys, mergeTop, uniqueWinner } from "../core/leaderboard.js";

test("game storage keys are separate and don't collide with legacy scores", () => {
  const a = storageKeys("ice_floor"), b = storageKeys("snow_race");
  assert.notEqual(a.score, b.score); assert.notEqual(a.lobby, b.lobby);
  assert.notEqual(a.score, "cp.score"); assert.throws(() => storageKeys("../other"));
});
test("ranking sorts by points, keeps wins and merges monotonic updates by player", () => {
  const result = mergeTop([{ id: "1", name: "Alice", score: 20, wins: 2 }], [
    { id: "2", name: "Bob", score: 30, wins: 0 },
    { id: "1", name: "Alice New", score: 15, wins: 3 },
  ]);
  assert.deepEqual(result, [
    { id: "2", name: "Bob", score: 30, wins: 0 },
    { id: "1", name: "Alice New", score: 20, wins: 3 },
  ]);
});
test("only an unshared first place wins", () => {
  assert.equal(uniqueWinner([{ id: "a", rank: 1 }, { id: "b", rank: 2 }]), "a");
  assert.equal(uniqueWinner([{ id: "a", rank: 1 }, { id: "b", rank: 1 }]), null);
  assert.equal(uniqueWinner([]), null);
});
test("invalid scores and malformed entries do not poison the top; only 20 kept", () => {
  const top = mergeTop([{ id: "zero", name: "Zero", score: -1, wins: NaN }, null, { id: "", name: "X", score: 9 }],
    Array.from({length: 25}, (_, i) => ({ id: String(i), name: "P" + i, score: i + 1, wins: 0 })));
  assert.equal(top.length, 20); assert.equal(top[0].score, 25); assert.equal(top.at(-1).score, 6);
});
