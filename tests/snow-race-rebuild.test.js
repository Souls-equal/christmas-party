import test from "node:test";
import assert from "node:assert/strict";
import { createWorld as oldWorld } from "../tests-v1/support/harness.js";
import { createWorld as newWorld } from "./support/harness.js";
import { raceTrack, waitingFloor, RACE_START, ROAD_Y } from "../src-v2/core/snowRaceTrack.js";

const seedData = w => JSON.parse(w.lobbyDb("cp.snowRaceTracks"));
const getChunk = (x,z) => [Math.floor(x/32),Math.floor(ROAD_Y/32),Math.floor(z/32)].join(",");
function join(w,id) { w.addPlayer(id,id); w.callbacks.onPlayerJoin(id); }
function ticks(w,n) { for (let i=0;i<n;i++) w.advance(50); }
function finish(w) {
  for (const id of ["p1","p2"]) w.callbacks.api.setPosition(w.state.mounted.get(id),RACE_START[0]+110,RACE_START[1],RACE_START[2]);
  w.advance(50);
  for (const id of ["p1","p2"]) w.callbacks.api.setPosition(w.state.mounted.get(id),RACE_START[0]-10,RACE_START[1],RACE_START[2]);
  w.advance(50);
}

for (const [name,make] of [["original",oldWorld],["new",newWorld]]) {
  test(`${name}: second race waits for the entire new circuit and requests its unloaded chunks`, () => {
    const w=make(); w.setVariation("snow_race"); join(w,"p1"); join(w,"p2");
    ticks(w,70); w.advance(30_000); assert.equal(w.state.mounted.size,2);
    const firstSeed=seedData(w).last; finish(w); assert.equal(w.state.mounted.size,0);
    w.advance(50); const seed=seedData(w).last; assert.notEqual(seed,firstSeed);
    const route=raceTrack(seed), pad=waitingFloor();
    const key=[...route.keys()].find(k=> { const [x,z]=k.split(",").map(Number); return Math.hypot(x-RACE_START[0],z-RACE_START[2])>140 && !pad.has(k); });
    assert.ok(key); const [x,z]=key.split(",").map(Number), chunk=getChunk(x,z);
    w.state.unloadedChunks.add(chunk);
    const api=w.callbacks.api, get=api.getBlock; let requested=0;
    api.getBlock=(bx,by,bz)=>{ if (getChunk(bx,bz)===chunk && by===ROAD_Y) requested++; return get(bx,by,bz); };
    ticks(w,70); w.advance(30_000);
    assert.equal(w.state.mounted.size,0,"must not start a race with an unloaded section of the track");
    assert.ok(requested>0,"unloaded track chunk should be requested");
    w.state.unloadedChunks.delete(chunk); ticks(w,80);
    assert.equal(w.state.mounted.size,2);
    for(const [k,material] of route) {
      const [bx,bz]=k.split(",").map(Number);
      assert.equal(api.getBlock(bx,ROAD_Y,bz),pad.get(k)||material,k);
    }
    // No player leaves: another completed race must build a third full route.
    finish(w); ticks(w,80); w.advance(30_000);
    assert.equal(w.state.mounted.size,2);
    const thirdSeed=seedData(w).last; assert.notEqual(thirdSeed,seed);
    for(const [k,material] of raceTrack(thirdSeed)) {
      const [bx,bz]=k.split(",").map(Number);
      assert.equal(api.getBlock(bx,ROAD_Y,bz),pad.get(k)||material,k);
    }
  });
}

for (const [name,make] of [["original",oldWorld],["new",newWorld]]) {
  test(`${name}: chunk load requests never write in the same tick and retry until constructed`, () => {
    const w=make(); w.setVariation("snow_race"); join(w,"p1"); join(w,"p2");
    const route=raceTrack(seedData(w).last), pad=waitingFloor();
    const key=[...route.keys()].find(k=> { const [x,z]=k.split(",").map(Number); return Math.hypot(x-RACE_START[0],z-RACE_START[2])>140 && !pad.has(k); });
    const [x,z]=key.split(",").map(Number), chunk=getChunk(x,z); w.state.unloadedChunks.add(chunk);
    const api=w.callbacks.api, get=api.getBlock; let requested=false;
    api.getBlock=(bx,by,bz)=>{
      if (by===ROAD_Y && getChunk(bx,bz)===chunk && w.state.unloadedChunks.has(chunk)) {
        requested=true; w.state.unloadedChunks.delete(chunk); // model an immediate engine load
        return "Unloaded";
      }
      return get(bx,by,bz);
    };
    for(let i=0;i<80 && !requested;i++) {
      const from=w.state.blockWrites.length; w.advance(50);
      if (requested) assert.equal(w.state.blockWrites.slice(from).filter(([bx,by,bz])=>by===ROAD_Y && getChunk(bx,bz)===chunk).length,0);
    }
    assert.ok(requested); ticks(w,80); w.advance(30_000); assert.equal(w.state.mounted.size,2);
    assert.equal(api.getBlock(x,ROAD_Y,z),route.get(key));
  });

  test(`${name}: a remote track write failure prevents launch until repaired`, () => {
    const w=make(); w.setVariation("snow_race"); join(w,"p1"); join(w,"p2");
    const route=raceTrack(seedData(w).last), pad=waitingFloor();
    const key=[...route.keys()].find(k=> { const [x,z]=k.split(",").map(Number); return Math.hypot(x-RACE_START[0],z-RACE_START[2])>140 && !pad.has(k); });
    const [x,z]=key.split(",").map(Number), pos=[x,ROAD_Y,z].join(",");
    w.state.failedBlockWrites.add(pos); ticks(w,70); w.advance(30_000);
    assert.equal(w.state.mounted.size,0); assert.ok(w.state.logs.some(s=>s.includes("block write")));
    w.state.failedBlockWrites.delete(pos); ticks(w,60);
    assert.equal(w.state.mounted.size,2); assert.equal(w.callbacks.api.getBlock(x,ROAD_Y,z),route.get(key));
  });
}
