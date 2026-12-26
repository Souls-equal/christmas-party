import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";
const START = [-787.5, 1059, -894.5];
function setup() {
  const w = createWorld(); w.state.raceFloor = true;
  for (const id of ["p1", "p2"]) { w.addPlayer(id,id); w.callbacks.onPlayerJoin(id); }
  w.callbacks.onPlayerBoughtShopItem("p1","game_vote","snow_race",{},""); w.advance(30_000);
  for (let i=0;i<1000 && w.callbacks.RotationParty.state().phase!=="playing";i++) w.advance(50);
  assert.equal(w.callbacks.RotationParty.state().game,"snow_race");
  assert.equal(w.callbacks.RotationParty.state().phase,"playing");
  return w;
}
function kart(w,id) { return w.state.mounted.get(id); }

test("dismounted racers are automatically reseated and can manually re-enter their own kart",()=>{
  const w=setup(), v=kart(w,"p1"); assert.ok(v);
  w.callbacks.api.exitPlayerVehicle("p1"); assert.equal(kart(w,"p1"),undefined);
  w.advance(50); assert.equal(kart(w,"p1"),v);
  w.callbacks.api.exitPlayerVehicle("p1"); w.callbacks.api.setPlayerVehicle("p1",v);
  assert.equal(kart(w,"p1"),v); w.advance(50); assert.equal(kart(w,"p1"),v);
});

test("an unmounted fall is rescued even when mounting fails; the remount is retried",()=>{
  const w=setup(), v=kart(w,"p1");
  w.callbacks.api.exitPlayerVehicle("p1"); w.state.failMountFor.add("p1");
  w.setPosition("p1",[START[0],START[1]-14,START[2]]); w.advance(50);
  assert.deepEqual(w.state.players.get("p1").pos,START); assert.deepEqual(w.state.vehicles.get(v).pos,START);
  assert.deepEqual(w.state.velocities.get("p1"),[0,0,0]); assert.equal(kart(w,"p1"),undefined);
  w.state.failMountFor.delete("p1"); w.advance(1000); assert.equal(kart(w,"p1"),v);
  assert.doesNotMatch(w.text("p1"),/FIRST FINISH/);
});

test("an unmounted falling kart is recovered along with its racer",()=>{
  const w=setup(), v=kart(w,"p1"); w.callbacks.api.exitPlayerVehicle("p1");
  w.state.vehicles.get(v).pos=[START[0],START[1]-14,START[2]]; w.advance(50);
  assert.deepEqual(w.state.vehicles.get(v).pos,START); assert.deepEqual(w.state.players.get("p1").pos,START);
  assert.equal(kart(w,"p1"),v);
});

test("an unmounted fall waits for the safe chunk to load before recovery",()=>{
  const w=setup(), v=kart(w,"p1"); w.callbacks.api.exitPlayerVehicle("p1");
  const chunk=[Math.floor(START[0]/32),Math.floor((START[1]-1)/32),Math.floor(START[2]/32)].join(",");
  w.state.unloadedChunks.add(chunk); w.setPosition("p1",[START[0],START[1]-14,START[2]]); w.advance(50);
  assert.equal(w.state.players.get("p1").pos[1],START[1]-14); assert.equal(kart(w,"p1"),undefined);
  w.state.unloadedChunks.delete(chunk); w.advance(50);
  assert.deepEqual(w.state.players.get("p1").pos,START); assert.equal(kart(w,"p1"),v);
});

test("late spectators and other racers cannot take an owner's kart",()=>{
  const w=setup(), a=kart(w,"p1"), b=kart(w,"p2");
  w.addPlayer("late","Late"); w.callbacks.onPlayerJoin("late");
  w.callbacks.api.setPlayerVehicle("late",a); assert.equal(kart(w,"late"),undefined);
  w.advance(50); assert.equal(kart(w,"p1"),a);
  w.callbacks.api.setPlayerVehicle("p1",b); assert.equal(kart(w,"p1"),undefined);
  w.advance(50); assert.equal(kart(w,"p1"),a); assert.equal(kart(w,"p2"),b);
});

test("lost karts respawn without crediting teleport distance and are cleaned up",()=>{
  const w=setup(), old=kart(w,"p1"); w.callbacks.api.despawnVehicle(old); w.advance(50);
  const replacement=kart(w,"p1"); assert.ok(replacement); assert.notEqual(replacement,old);
  assert.deepEqual(w.state.vehicles.get(replacement).pos,START);
  w.advance(1000); assert.match(visibleText(w.option("p1","RightInfoText")),/Travel: 0 \/ 200/);
  w.removePlayer("p1"); assert.equal(w.state.vehicles.has(replacement),false);
});

test("the vote shop category is titled Vote",()=>{
  const w=createWorld(); w.addPlayer("p1","Player1"); w.callbacks.onPlayerJoin("p1");
  assert.equal(w.state.shopCategories.get("p1|game_vote").customTitle,"Vote");
});

test("an unmounted fall returns to the latest confirmed safe surface, not necessarily the start",()=>{
  const w=setup(), v=kart(w,"p1"), safe=[START[0]+12,START[1],START[2]];
  w.callbacks.api.setPosition(v,...safe); w.state.grounded.add(v);
  for(let i=0;i<6;i++)w.advance(100);
  w.callbacks.api.exitPlayerVehicle("p1"); w.state.failMountFor.add("p1");
  w.setPosition("p1",[safe[0],safe[1]-14,safe[2]]); w.advance(50);
  assert.deepEqual(w.state.players.get("p1").pos,safe); assert.deepEqual(w.state.vehicles.get(v).pos,safe);
  w.state.failMountFor.clear(); w.advance(1000); assert.equal(kart(w,"p1"),v);
  assert.doesNotMatch(w.text("p1"),/FIRST FINISH/);
});

test("failed replacement spawns retry without duplicating a kart",()=>{
  const w=setup(), old=kart(w,"p1"); w.state.failVehicleSpawnFor.add("p1");
  w.callbacks.api.despawnVehicle(old); w.advance(50);
  assert.equal(kart(w,"p1"),undefined); assert.equal(w.state.vehicles.size,1);
  w.state.failVehicleSpawnFor.clear(); w.advance(1000);
  assert.ok(kart(w,"p1")); assert.equal(w.state.vehicles.size,2);
});
