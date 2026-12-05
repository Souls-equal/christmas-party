import test from "node:test";
import assert from "node:assert/strict";
import { createWorld as oldWorld } from "../tests-v1/support/harness.js";
import { createWorld as newWorld } from "./support/harness.js";

const games = ["snowball_fight", "christmas_parkour", "ice_floor", "gift_rain", "gift_factory", "hide_seek", "snow_race", "present_panic"];
function join(w,id) { w.addPlayer(id,id); w.callbacks.onPlayerJoin(id); }
function prepare(w, game) {
  if (game === "ice_floor") for (let i=0; i<80; i++) w.advance(50);
  if (game === "snow_race") for (let i=0; i<12; i++) w.advance(0);
  if (game === "snowball_fight") w.advance(0);
  w.advance(30_000);
}
const last = w => w.state.maxPlayerCalls.at(-1);

for (const [version,make] of [["original",oldWorld],["new",newWorld]]) {
  for (const game of games) test(`${version} ${game}: Quick Play closes during a round and reopens after it ends`, () => {
    const w=make(); w.setVariation(game); w.state.raceFloor=true;
    for (const id of ["p1","p2","p3"]) join(w,id);
    assert.deepEqual(last(w),[18,20]);
    assert.equal(w.state.maxPlayerCalls.length,1);
    prepare(w,game); assert.deepEqual(last(w),[3,20]);
    const before=w.state.maxPlayerCalls.length; w.advance(50); w.advance(50);
    assert.equal(w.state.maxPlayerCalls.length,before);
    join(w,"late"); assert.deepEqual(last(w),[4,20]);
    w.removePlayer("late"); assert.deepEqual(last(w),[3,20]);
    w.removePlayer("p3"); assert.deepEqual(last(w),[2,20]);
    w.removePlayer("p2");
    if (game === "snow_race") { assert.deepEqual(last(w),[1,20]); w.removePlayer("p1"); }
    assert.deepEqual(last(w),[18,20]);
    assert.equal(w.state.matchmakes.length,0);
  });

  for (const [game,duration] of [["gift_rain",180_000],["gift_factory",300_000],["hide_seek",480_000]]) {
    test(`${version} ${game}: timed round end reopens Quick Play`, () => {
      const w=make(); w.setVariation(game); join(w,"p1"); join(w,"p2");
      w.advance(30_000); assert.deepEqual(last(w),[2,20]);
      w.advance(duration); assert.deepEqual(last(w),[18,20]);
    });
  }

  test(`${version}: spawn and unrelated variations are not reconfigured`, () => {
    const w=make(); join(w,"p1"); w.advance(1000); w.removePlayer("p1");
    for (const variation of ["unrelated","constructor","toString","__proto__"]) {
      w.setVariation(variation); join(w,"p2"); w.advance(1000); w.removePlayer("p2");
    }
    assert.equal(w.state.maxPlayerCalls.length,0);
  });

  test(`${version}: a failed round preparation keeps Quick Play open until the game actually starts`, () => {
    const w=make(); w.setVariation("gift_factory"); join(w,"p1"); join(w,"p2");
    w.state.failClearFor.add("p2"); w.advance(30_000); assert.deepEqual(last(w),[18,20]);
    w.state.failClearFor.clear(); w.advance(1000); assert.deepEqual(last(w),[2,20]);
  });

  test(`${version}: failures retry without breaking gameplay and changed state is attempted immediately`, () => {
    const w=make(); w.setVariation("gift_rain"); w.state.failMaxPlayers=true; join(w,"p1"); join(w,"p2");
    assert.equal(w.state.maxPlayerCalls.length,0);
    assert.ok(w.state.logs.some(s=>s.includes("[Quick Play]") && s.includes("setMaxPlayers failed")));
    w.state.failMaxPlayers=false; w.advance(1000); assert.deepEqual(last(w),[18,20]);
    w.state.failMaxPlayers=true; w.advance(29_000); assert.deepEqual(last(w),[18,20]);
    w.state.failMaxPlayers=false; w.advance(999); assert.deepEqual(last(w),[18,20]);
    w.advance(1); assert.deepEqual(last(w),[2,20]);
    w.state.failMaxPlayers=true; join(w,"late"); assert.deepEqual(last(w),[2,20]);
    w.state.failMaxPlayers=false; const count=w.state.maxPlayerCalls.length;
    w.removePlayer("late"); // Reapply even though the desired value was previously successful.
    assert.deepEqual(last(w),[2,20]); assert.equal(w.state.maxPlayerCalls.length,count+1);
    w.removePlayer("p2"); assert.deepEqual(last(w),[18,20]);
  });

  test(`${version}: lowering the hard limit never kicks existing players`, () => {
    const w=make(); w.setVariation("gift_factory");
    for(let i=1;i<=21;i++) join(w,"p"+i);
    assert.deepEqual(last(w),[18,20]); assert.equal(w.state.players.size,21);
    w.advance(30_000); assert.deepEqual(last(w),[20,20]); assert.equal(w.state.players.size,21);
  });
}
