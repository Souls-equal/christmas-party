import test from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "./support/harness.js";

const tracks = [
  ["default", "TownTheme"],
  ["hide_seek", "snowflake-Ethereal-Space"],
  ["ice_floor", "LonePeakMusic-Highway-1"],
  ["snowball_fight", "Tower of Doom"],
];
const writes = (w, id) => w.state.clientOptions.filter(([pid, key]) => pid === id && key === "music");
function worldWithPlayer(variation) {
  const w = createWorld(); w.setVariation(variation);
  w.addPlayer("p1", "Alice"); w.callbacks.onPlayerJoin("p1");
  return w;
}

test("each requested variation immediately selects the documented track", () => {
  for (const [variation, track] of tracks) {
    const w = worldWithPlayer(variation);
    assert.equal(w.option("p1", "music"), track, variation);
    assert.equal(writes(w, "p1").length, 1);
    assert.equal(w.state.logs.filter((s) => s.includes("[Music]")).length, 0);
  }
});

test("music changes with lobby transitions and is not restarted on repeated checks", () => {
  const w = worldWithPlayer("default");
  w.advance(50); // first periodic scan sees the same track
  for (let i = 0; i < 60; i++) w.advance(5_000);
  assert.equal(writes(w, "p1").length, 1);
  w.joinInVariation("p1", "hide_seek");
  assert.equal(w.option("p1", "music"), "snowflake-Ethereal-Space");
  w.joinInVariation("p1", "ice_floor");
  assert.equal(w.option("p1", "music"), "LonePeakMusic-Highway-1");
  w.joinInVariation("p1", "snowball_fight");
  assert.equal(w.option("p1", "music"), "Tower of Doom");
  w.joinInVariation("p1", "default");
  assert.equal(w.option("p1", "music"), "TownTheme");
  assert.equal(writes(w, "p1").length, 5);
});

test("periodic checks recover changed options and initialise players present at reload", () => {
  const w = worldWithPlayer("hide_seek");
  w.addPlayer("p2", "Bob"); // present in the lobby but no join callback after code reload
  w.advance(50);
  assert.equal(w.option("p2", "music"), "snowflake-Ethereal-Space");
  w.callbacks.api.setClientOption("p1", "music", null);
  w.advance(4_999); assert.equal(w.option("p1", "music"), null);
  w.advance(1); assert.equal(w.option("p1", "music"), "snowflake-Ethereal-Space");
  assert.equal(writes(w, "p2").length, 1);
});

test("unconfigured games clear only inherited managed music, not unrelated tracks", () => {
  const w = worldWithPlayer("default");
  w.joinInVariation("p1", "gift_rain");
  assert.equal(w.option("p1", "music"), null);
  const n = writes(w, "p1").length;
  w.advance(50); w.advance(10_000);
  assert.equal(writes(w, "p1").length, n);
  w.callbacks.api.setClientOption("p1", "music", "Adigold - Dreamless Sleep");
  w.joinInVariation("p1", "gift_factory");
  assert.equal(w.option("p1", "music"), "Adigold - Dreamless Sleep");
  w.advance(10_000);
  assert.equal(w.option("p1", "music"), "Adigold - Dreamless Sleep");
});

test("a failed write retries on tick without blocking other players or their join", () => {
  const w = createWorld(); w.setVariation("default");
  w.addPlayer("p1", "Alice"); w.state.failMusicWritesFor.add("p1");
  w.callbacks.onPlayerJoin("p1");
  w.addPlayer("p2", "Bob"); w.callbacks.onPlayerJoin("p2");
  assert.equal(w.option("p2", "music"), "TownTheme");
  assert.deepEqual(w.state.players.get("p1").pos, [56.5, 140, 82.5]);
  w.advance(50); w.advance(5_000);
  assert.equal(w.state.logs.filter((s) => s.includes("[Music] write")).length, 1);
  w.state.failMusicWritesFor.delete("p1"); w.advance(5_000);
  assert.equal(w.option("p1", "music"), "TownTheme");
  assert.equal(writes(w, "p2").length, 1);
});

test("failed reads still attempt the desired track; unknown games retry before clearing", () => {
  const w = createWorld(); w.setVariation("default");
  w.addPlayer("p1", "Alice"); w.state.failMusicReadsFor.add("p1");
  w.callbacks.onPlayerJoin("p1");
  assert.equal(w.option("p1", "music"), "TownTheme");
  w.joinInVariation("p1", "christmas_parkour");
  assert.equal(w.option("p1", "music"), "TownTheme"); // cannot identify safely yet
  w.advance(50);
  assert.equal(w.state.logs.filter((s) => s.includes("[Music] read")).length, 1);
  w.state.failMusicReadsFor.delete("p1"); w.advance(5_000);
  assert.equal(w.option("p1", "music"), null);
});

test("unknown variations are never mistaken for spawn when the variation API fails", () => {
  const w = createWorld(); w.setVariation("hide_seek");
  w.addPlayer("p1", "Alice"); w.state.failVariation = true;
  w.callbacks.onPlayerJoin("p1");
  assert.equal(writes(w, "p1").length, 0);
  w.advance(50); w.state.failVariation = false; w.advance(5_000);
  assert.equal(w.option("p1", "music"), "snowflake-Ethereal-Space");
  assert.equal(w.state.logs.filter((s) => s.includes("[Music] variation")).length, 1);
});
