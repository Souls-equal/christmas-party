import test from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "./support/harness.js";

const tracks = [
  ["default", "TownTheme"],
  ["hide_seek", "snowflake-Ethereal-Space"],
  ["ice_floor", "LonePeakMusic-Highway-1"],
  ["snowball_fight", "Tower of Doom"],
  ["christmas_parkour", "happy"],
  ["gift_factory", "Heroic-Demise-New"],
  ["gift_rain", "Awkward Comedy Quirky"],
  ["snow_race", "Epic2"],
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
  for (let i = 0; i < 10; i++) w.advance(5_000);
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

test("new game tracks switch correctly and do not leak to unconfigured variations", () => {
  const w = worldWithPlayer("default");
  for (const [variation, track] of tracks.slice(4)) {
    w.joinInVariation("p1", variation);
    assert.equal(w.option("p1", "music"), track, variation);
  }
  w.joinInVariation("p1", "unconfigured_one");
  assert.equal(w.option("p1", "music"), null);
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
  w.joinInVariation("p1", "unconfigured_one");
  assert.equal(w.option("p1", "music"), null);
  const n = writes(w, "p1").length;
  w.advance(50); w.advance(10_000);
  assert.equal(writes(w, "p1").length, n);
  w.callbacks.api.setClientOption("p1", "music", "Adigold - Dreamless Sleep");
  w.joinInVariation("p1", "unconfigured_two");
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
  assert.equal(w.option("p1", "music"), null); // unknown current track is stopped first
  w.advance(50);
  assert.equal(w.option("p1", "music"), "TownTheme");
  w.joinInVariation("p1", "unconfigured_one");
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

test("all configured songs restart after their listed duration, using distinct ticks", () => {
  const durations = [97_000, 76_000, 147_000, 153_000, 181_000, 302_000, 29_000, 143_000];
  for (let i = 0; i < tracks.length; i++) {
    const [where, track] = tracks[i], duration = durations[i];
    const w = worldWithPlayer(where);
    w.advance(duration - 1);
    assert.deepEqual(writes(w, "p1").map((entry) => entry[2]), [track], where);
    w.advance(1);
    assert.deepEqual(writes(w, "p1").map((entry) => entry[2]), [track, null], where);
    w.advance(50);
    assert.deepEqual(writes(w, "p1").map((entry) => entry[2]), [track, null, track], where);
    w.advance(duration - 1);
    assert.equal(writes(w, "p1").length, 3);
    w.advance(1); assert.equal(w.option("p1", "music"), null);
    w.advance(50); assert.equal(w.option("p1", "music"), track);
    assert.equal(writes(w, "p1").length, 5);
  }
});

test("loop timing is independent for each player", () => {
  const w = worldWithPlayer("default");
  w.advance(20_000);
  w.addPlayer("p2", "Bob"); w.callbacks.onPlayerJoin("p2");
  w.advance(77_000);
  assert.equal(w.option("p1", "music"), null);
  assert.equal(w.option("p2", "music"), "TownTheme");
  w.advance(50);
  assert.equal(w.option("p1", "music"), "TownTheme");
  assert.equal(writes(w, "p2").length, 1);
  w.advance(19_950);
  assert.equal(w.option("p2", "music"), null);
  assert.equal(w.option("p1", "music"), "TownTheme");
  w.advance(50); assert.equal(w.option("p2", "music"), "TownTheme");
});

test("a player present after a reload restarts a selected track of unknown age", () => {
  const w = createWorld(); w.addPlayer("p1", "Alice");
  w.callbacks.api.setClientOption("p1", "music", "TownTheme");
  w.advance(1);
  assert.equal(w.option("p1", "music"), null);
  w.advance(50);
  assert.equal(w.option("p1", "music"), "TownTheme");
  assert.deepEqual(writes(w, "p1").map((entry) => entry[2]), ["TownTheme", null, "TownTheme"]);
});

test("leaving or changing variation cancels a pending restart", () => {
  const w = worldWithPlayer("default"); w.advance(97_000);
  assert.equal(w.option("p1", "music"), null);
  w.callbacks.onPlayerLeave("p1");
  w.joinInVariation("p1", "hide_seek");
  assert.equal(w.option("p1", "music"), "snowflake-Ethereal-Space");
  w.advance(50);
  assert.equal(w.option("p1", "music"), "snowflake-Ethereal-Space");
  w.advance(75_950); assert.equal(w.option("p1", "music"), null);
  w.joinInVariation("p1", "unconfigured_one"); w.advance(50);
  assert.equal(w.option("p1", "music"), null);
  w.advance(200_000); assert.equal(w.option("p1", "music"), null);
});

test("failed stop and start are retried without repeated resets or affecting other players", () => {
  const w = worldWithPlayer("default");
  w.advance(20_000); w.addPlayer("p2", "Bob"); w.callbacks.onPlayerJoin("p2");
  w.state.failMusicWritesFor.add("p1");
  w.advance(77_000); // first attempt to stop p1 fails
  assert.equal(w.option("p1", "music"), "TownTheme");
  assert.equal(writes(w, "p1").length, 1);
  w.state.failMusicWritesFor.delete("p1");
  w.advance(4_999); assert.equal(w.option("p1", "music"), "TownTheme");
  w.advance(1); assert.equal(w.option("p1", "music"), null);
  w.state.failMusicWritesFor.add("p1");
  w.advance(50); assert.equal(w.option("p1", "music"), null); // start fails
  w.advance(4_950); assert.equal(writes(w, "p1").length, 2);
  w.state.failMusicWritesFor.delete("p1");
  w.advance(50); assert.equal(w.option("p1", "music"), "TownTheme");
  assert.equal(writes(w, "p1").length, 3);
  assert.equal(w.option("p2", "music"), "TownTheme");
  assert.equal(w.state.logs.filter((s) => s.includes("[Music] write")).length, 1);
});
