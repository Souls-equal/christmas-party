import test from "node:test";
import assert from "node:assert/strict";
import { raceTrack, waitingFloor, RACE_START } from "../src-v2/core/snowRaceTrack.js";
import { createWorld, visibleText } from "./support/harness.js";

function world() {
  const w = createWorld(); w.setVariation("snow_race");
  for (const id of ["p1","p2"]) { w.addPlayer(id,id); w.callbacks.onPlayerJoin(id); }
  return w;
}
function build(w, n = 60) { for (let i=0; i<n; i++) w.advance(0); }
function seeds(w) { const data = JSON.parse(w.lobbyDb("cp.snowRaceTracks") || "[]"); return Array.isArray(data) ? data : data.seeds; }
function tile(w,k) { const [x,z] = k.split(",").map(Number); return w.callbacks.api.getBlock(x,1058,z); }
function stopRound(w) { w.removePlayer("p2"); w.removePlayer("p1"); }
function completeRound(w) {
  for (const id of ["p1","p2"]) w.callbacks.api.setPosition(w.state.mounted.get(id),RACE_START[0]+110,1059,RACE_START[2]);
  w.advance(50);
  for (const id of ["p1","p2"]) w.callbacks.api.setPosition(w.state.mounted.get(id),RACE_START[0]-10,1059,RACE_START[2]);
  w.advance(50);
}

test("seeded tracks form large connected closed loops with multiple materials and broad paths", () => {
  const tracks = [0,1,999].map(raceTrack);
  assert.notDeepEqual([...tracks[0]],[...tracks[1]]);
  assert.ok([...tracks[0].keys()].some(k => Number(k.split(",")[0]) < -1000));
  assert.ok([...tracks[1].keys()].some(k => Number(k.split(",")[0]) > -600));
  for (const track of tracks) {
    assert.ok(track.size > 7000); assert.ok(track.has("-788,-895"));
    const values = new Set(track.values());
    assert.deepEqual([...values].sort(),["Block of Coal","Orange Wool","White Chalk","White Wool"]);
    const xs = [...track.keys()].map(k=>Number(k.split(",")[0]));
    assert.ok(Math.max(...xs)-Math.min(...xs)>200);
    const remaining = new Set(track.keys()), q = [remaining.values().next().value]; remaining.delete(q[0]);
    for (let i=0;i<q.length;i++) {
      const [x,z]=q[i].split(",").map(Number);
      for (const k of [x+1+","+z,x-1+","+z,x+","+(z+1),x+","+(z-1)]) if (remaining.delete(k)) q.push(k);
    }
    assert.equal(remaining.size,0); // all tiles form one connected loop
    // Cross sections through the start have a broad driveable road.
    assert.ok([...track.keys()].filter(k => {const [x,z]=k.split(",").map(Number); return z === -895 && x >= -795 && x <= -780;}).length >= 9);
  }
});

test("waiting platform and a complete route are generated with native materials; new rounds vary", () => {
  const w = world(); const one = seeds(w)[0]; assert.ok(Number.isInteger(one));
  assert.equal(tile(w,"-770,-917"),"White Chalk");
  build(w); const route1 = raceTrack(one), pad = waitingFloor();
  for (const [key, block] of route1) assert.equal(tile(w,key),pad.get(key) || block,key);
  assert.equal(tile(w,"100,100"),"Air");
  w.advance(30_000); assert.equal(w.state.mounted.size,2); completeRound(w);
  w.removePlayer("p2"); build(w);
  for (const key of route1.keys()) if (!pad.has(key)) assert.equal(tile(w,key),"Air",key);
  assert.deepEqual(seeds(w),[]); assert.equal(tile(w,"-770,-917"),"White Chalk");
  w.addPlayer("p2","p2"); w.callbacks.onPlayerJoin("p2"); const two = seeds(w).at(-1); assert.notEqual(two,one);
  build(w); const route2 = raceTrack(two);
  assert.notDeepEqual([...route1],[...route2]);
  for (const [key, block] of route2) assert.equal(tile(w,key),pad.get(key) || block,key);
  for (const key of route1.keys()) if (!pad.has(key) && !route2.has(key)) assert.equal(tile(w,key),"Air",key);
});

test("unloaded old chunks persist for retry across reload; unrelated changed blocks are preserved", () => {
  const w = world(); const seed = seeds(w)[0]; build(w); const route = raceTrack(seed);
  const remote = [...route.keys()].find(k => { const [x,z]=k.split(",").map(Number); return x < -1000 && z < -900; });
  assert.ok(remote); const [rx,rz]=remote.split(",").map(Number);
  const chunk = [Math.floor(rx/32),Math.floor(1058/32),Math.floor(rz/32)].join(",");
  const changed = [...route.keys()].find(k => { const [x,z]=k.split(",").map(Number); return x < -900 && z > -880 && !waitingFloor().has(k); });
  w.state.blocks.set(changed.replace(",",",1058,"),"Stone");
  w.state.unloadedChunks.add(chunk); stopRound(w); build(w,80);
  assert.ok(seeds(w).includes(seed)); assert.equal(w.state.blocks.get(remote.replace(",",",1058,")),route.get(remote));
  w.reload(); w.callbacks.onPlayerJoin("p1"); build(w,10); assert.ok(seeds(w).includes(seed));
  w.state.unloadedChunks.delete(chunk); build(w,80);
  assert.equal(tile(w,remote),"Air"); assert.equal(tile(w,changed),"Stone"); assert.deepEqual(seeds(w),[]);
});

test("construction waits for start area and recovers from failed writes or missing manifest storage", () => {
  const w = createWorld(); w.setVariation("snow_race"); w.state.failLobbyDbWrites = true;
  for (const id of ["p1","p2"]) { w.addPlayer(id,id); w.callbacks.onPlayerJoin(id); }
  w.advance(30_000); build(w,10); assert.equal(w.state.mounted.size,0); assert.deepEqual(seeds(w),[]);
  w.state.failLobbyDbWrites = false; w.state.failedBlockWrites.add("-788,1058,-895"); build(w,15);
  assert.equal(w.state.mounted.size,0); assert.match(visibleText(w.option("p1","RightInfoText")),/Preparing circuit/);
  w.state.failedBlockWrites.clear(); build(w,60); w.advance(1); assert.equal(w.state.mounted.size,2);
  assert.ok(w.state.logs.some(s=>s.includes("save recovery manifest"))); assert.ok(w.state.logs.some(s=>s.includes("block write")));
});

test("no circuit is generated in other variations", () => {
  const w = createWorld(); w.setVariation("default");
  for (const id of ["p1","p2"]) {w.addPlayer(id,id); w.callbacks.onPlayerJoin(id);}
  w.advance(60_000); assert.equal(w.state.blockWrites.length,0); assert.equal(w.lobbyDb("cp.snowRaceTracks"),null);
});

test("a waiting player who falls while the spawn chunk is unavailable is rescued once its platform is ready", () => {
  const w = createWorld(); w.setVariation("snow_race");
  const [x,y,z] = [-770,1058,-917]; const key = [Math.floor(x/32),Math.floor(y/32),Math.floor(z/32)].join(",");
  w.state.unloadedChunks.add(key); w.addPlayer("p1","p1"); w.callbacks.onPlayerJoin("p1");
  w.setPosition("p1",[-770,1040,-917]); w.advance(50); assert.equal(w.state.players.get("p1").pos[1],1040);
  w.state.unloadedChunks.delete(key); build(w,5);
  assert.deepEqual(w.state.players.get("p1").pos,[-769.5,1059,-916.5]);
  assert.equal(tile(w,"-770,-917"),"White Chalk");
});

test("a new round after reload uses a different seed even with identical random input", () => {
  const w = world(); const previous = seeds(w)[0]; build(w); stopRound(w); build(w);
  assert.deepEqual(seeds(w),[]);
  w.reload(); w.addPlayer("p1","p1"); w.callbacks.onPlayerJoin("p1");
  w.addPlayer("p2","p2"); w.callbacks.onPlayerJoin("p2");
  assert.notEqual(seeds(w)[0],previous);
});

test("failed course removal is retried and never removes an unrelated replacement block", () => {
  const w = world(); const route = raceTrack(seeds(w)[0]); build(w);
  const k = [...route.keys()].find(k => !waitingFloor().has(k));
  const pos = k.replace(",",",1058,"); w.state.failedBlockWrites.add(pos); stopRound(w); build(w,50);
  assert.equal(tile(w,k),route.get(k)); assert.ok(seeds(w).length > 0);
  w.state.failedBlockWrites.clear(); build(w,20); assert.equal(tile(w,k),"Air"); assert.deepEqual(seeds(w),[]);
});
