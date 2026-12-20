import test from "node:test";
import assert from "node:assert/strict";
import { createSession, LOBBY, SPECTATE, PARTICIPATE } from "../core/session.js";
const maps = [{ id: "one", ready: true }, { id: "missing", ready: false }, { id: "two", ready: true }];
const make = () => createSession(maps, m => m.ready);
const add = s => { s.join("a"); s.join("b"); };
function run(s) { const p = s.prepare(); assert.equal(p.ok, true); assert.equal(s.start(p.map.id, p.entrants).ok, true); return p; }

test("players automatically participate and only configured maps rotate", () => {
  const s = make(); add(s);
  assert.deepEqual(s.snapshot().members.map(x => x.choice), [PARTICIPATE, PARTICIPATE]);
  assert.equal(run(s).map.id, "one"); s.finish();
  assert.equal(run(s).map.id, "two"); s.finish();
  assert.equal(run(s).map.id, "one");
});

test("spawn and spectator choices exclude players from the round, not the lobby", () => {
  const s = make(); add(s); s.join("c"); s.join("d");
  assert.equal(s.choose("c", LOBBY).ok, true); assert.equal(s.choose("d", SPECTATE).ok, true);
  const p = run(s); assert.deepEqual(p.entrants, ["a", "b"]);
  assert.deepEqual(s.snapshot().members.map(x => x.id), ["a", "b", "c", "d"]);
  assert.equal(s.choose("a", SPECTATE).reason, "already_playing");
  assert.equal(s.choose("c", SPECTATE).ok, true);
  s.finish(); assert.equal(s.choose("c", PARTICIPATE).ok, true);
  assert.deepEqual(s.prepare().entrants, ["a", "b", "c"]);
});

test("late joiners wait for the next round; duplicate joins never reset preferences", () => {
  const s = make(); add(s); run(s); s.join("late");
  assert.deepEqual(s.snapshot().contestants, ["a", "b"]);
  assert.equal(s.choose("late", LOBBY).ok, true); s.join("late");
  assert.equal(s.snapshot().members.find(x => x.id === "late").choice, LOBBY);
  s.finish(); assert.deepEqual(s.prepare().entrants, ["a", "b"]);
});

test("a prepared start is rejected if choices or connected players change", () => {
  const s = make(); add(s); let p = s.prepare(); s.choose("b", LOBBY);
  assert.equal(s.start(p.map.id, p.entrants).reason, "entrants_changed");
  s.choose("b", PARTICIPATE); p = s.prepare(); s.join("c");
  assert.equal(s.start(p.map.id, p.entrants).reason, "entrants_changed");
  assert.equal(run(s).map.id, "one");
});

test("a failed preparation doesn't advance rotation; changing config is revalidated", () => {
  const entries = [{ id: "a", ready: true }, { id: "b", ready: true }];
  const s = createSession(entries, m => m.ready); add(s);
  const p = s.prepare(); assert.equal(s.prepare().map.id, "a"); entries[0].ready = false;
  assert.equal(s.start(p.map.id, p.entrants).reason, "map_changed");
  assert.equal(run(s).map.id, "b"); s.finish(); entries[0].ready = true;
  assert.equal(run(s).map.id, "a");
});

test("departure is reported to the adapter, and not re-added by reconnect", () => {
  const s = make(); add(s); run(s);
  assert.deepEqual(s.leave("a"), { wasContestant: true }); s.join("a");
  assert.deepEqual(s.snapshot().contestants, ["b"]);
  assert.deepEqual(s.leave("a"), { wasContestant: false });
});

test("rejects bad inputs, unconfigured maps and insufficient entrants", () => {
  assert.throws(() => createSession([{ id: "a" }, { id: "a" }], () => true));
  assert.throws(() => createSession([], () => true, 1));
  const s = createSession([{ id: "x" }], () => false); add(s);
  assert.equal(s.prepare().reason, "no_configured_map");
  assert.equal(s.choose("missing", LOBBY).reason, "not_joined");
  assert.equal(s.choose("a", "garbage").reason, "invalid_choice");
  s.choose("a", SPECTATE); assert.equal(s.prepare().reason, "not_enough_players");
  assert.equal(s.finish().reason, "no_round");
});
