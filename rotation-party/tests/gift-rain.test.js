import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

function setup(count=2) {
  const w=createWorld(); w.state.giftFloor=true; w.state.random=0.9;
  for(let i=1;i<=count;i++){const id="p"+i;w.addPlayer(id,id);w.callbacks.onPlayerJoin(id);}
  w.callbacks.onPlayerBoughtShopItem("p1","game_vote","gift_rain",{},""); w.advance(30_000);
  for(let i=0;i<1000 && w.callbacks.RotationParty.state().phase!=="playing";i++) w.advance(50);
  assert.equal(w.callbacks.RotationParty.state().game,"gift_rain");
  assert.equal(w.callbacks.RotationParty.state().phase,"playing");
  for(let i=1;i<=count;i++)w.setPosition("p"+i,[544,2,58.5]);
  return w;
}
function bodies(w){return [...w.state.meshes.entries()].filter(([,m])=>m.type==="BloxdBlock");}
function caught(w,id){return (w.text(id).match(/COLLECTED/g)||[]).length;}
function firstGift(w) { w.advance(2000); const body=bodies(w)[0]; assert.ok(body); return body; }
function collectUntil(w,id,n) {
  const body=bodies(w)[0]; assert.ok(body); w.setPosition(id,[body[1].pos[0],2,body[1].pos[2]]);
  for(let i=0;i<200 && caught(w,id)<n;i++)w.advance(100);
  assert.equal(caught(w,id),n);
}
function leavePickup(w,id){w.setPosition(id,[544,2,58.5]);}
function score(w,id){return w.playerDb(id,"cp.score")||0;}

test("presents start 30 blocks above the floor with the visual-pivot correction intact",()=>{
  const w=setup(), [,m]=firstGift(w);
  // This tick advances the logical position by one capped step (10 * 0.1).
  assert.ok(Math.abs(m.pos[1]+m.opts.size[1]/2-(2+30-1))<1e-9);
  assert.deepEqual(w.state.blockWrites,[]);
});

test("the last collection starts the next wave in the same tick without losing scheduled gifts",()=>{
  const w=setup(); firstGift(w); collectUntil(w,"p1",3);
  assert.doesNotMatch(w.text("p1"),/LEVEL 1/); assert.equal(bodies(w).length,1);
  const before=w.state.now; collectUntil(w,"p1",4);
  assert.ok(w.state.now-before<12_000); assert.match(w.text("p1"),/LEVEL 1/);
  assert.equal(bodies(w).length,1); // First gift of the new wave already spawned.
  assert.ok(w.state.meshCreateCount>=5);
});

test("a collected gift does not advance the level while others remain",()=>{
  const w=setup(); firstGift(w); collectUntil(w,"p1",1); leavePickup(w,"p1");
  assert.doesNotMatch(w.text("p1"),/LEVEL 1/); assert.equal(bodies(w).length,3);
  w.advance(100); assert.doesNotMatch(w.text("p1"),/LEVEL 1/);
});

test("failed mesh cleanup defers, rather than drops, the first gift of the new wave",()=>{
  const w=setup(); firstGift(w); collectUntil(w,"p1",3);
  w.state.failMeshDelete=true; const created=w.state.meshCreateCount; collectUntil(w,"p1",4);
  assert.match(w.text("p1"),/LEVEL 1/); assert.equal(w.state.meshCreateCount,created);
  w.state.failMeshDelete=false; w.advance(100);
  assert.equal(w.state.meshCreateCount,created+1); assert.equal(bodies(w).length,1);
});

test("global bonus is floor of net gift points divided by three; placement is unchanged",()=>{
  for(const n of [1,2,3,4,6]) {
    const w=setup(); firstGift(w); collectUntil(w,"p1",n); leavePickup(w,"p1");
    assert.equal(score(w,"p1"),0); w.removePlayer("p2");
    assert.equal(score(w,"p1"),20+Math.floor(n/3),`gift points ${n}`);
    assert.equal(score(w,"p2"),10);
    assert.match(w.text("p1"),/#1 p1/);
  }
});

test("early departure stages the reduced bonus once and credits it after normal completion",()=>{
  const w=setup(3); firstGift(w); collectUntil(w,"p3",4); leavePickup(w,"p3");
  w.removePlayer("p3"); assert.equal(w.lobbyDb("cp.pendingScores"),null);
  w.removePlayer("p2"); assert.equal(JSON.parse(w.lobbyDb("cp.pendingScores"))["db-p3"],11);
  w.addPlayer("p3","p3"); w.callbacks.onPlayerJoin("p3"); assert.equal(score(w,"p3"),11);
});

test("AFK cancellation discards staged gift bonuses, including for departed players",()=>{
  const w=setup(3); firstGift(w); collectUntil(w,"p3",3); leavePickup(w,"p3"); w.removePlayer("p3");
  w.setPosition("p1",[545,2,58.5]); w.advance(60_000);
  assert.equal(w.callbacks.RotationParty.state().phase,"intermission");
  assert.ok(w.state.kickCalls.some(([id])=>id==="p2"));
  assert.equal(score(w,"p1"),0); assert.equal(score(w,"p3"),0); assert.equal(w.lobbyDb("cp.pendingScores"),null);
});

test("the normal 12 second wave timer still progresses when presents are not collected",()=>{
  const w=setup(); firstGift(w); w.advance(11_999); assert.doesNotMatch(w.text("p1"),/LEVEL 1/);
  w.advance(1); assert.match(w.text("p1"),/LEVEL 1/);
  assert.ok(bodies(w).length>0); w.advance(500); assert.match(visibleText(w.option("p1","RightInfoText")),/Level: 1/);
});

test("a six-point giant gift gives floor(6/3) global bonus",()=>{
  const w=setup(); w.state.randomSequence=[0,0.76,0,0,0.5];
  const [,giant]=firstGift(w); assert.equal(giant.opts.size[0],4.75);
  for(let i=0;i<20 && giant.pos[1]+giant.opts.size[1]/2>2;i++)w.advance(100);
  assert.equal(giant.pos[1]+giant.opts.size[1]/2,2);
  w.setPosition("p1",[giant.pos[0],2,giant.pos[2]]); w.advance(100);
  assert.match(w.text("p1"),/\+6 gift points/); leavePickup(w,"p1");
  w.removePlayer("p2"); assert.equal(score(w,"p1"),22);
});

test("a squash reduces gift points before calculating the global bonus",()=>{
  const w=setup(); firstGift(w); collectUntil(w,"p1",3);
  w.state.random=0; collectUntil(w,"p1",4); leavePickup(w,"p1");
  const marker=[...w.state.meshes.values()].find(m=>m.opts.texture==="Red Glass"); assert.ok(marker);
  w.setPosition("p1",[marker.pos[0],13,marker.pos[2]]);
  for(let i=0;i<25 && !/SQUASHED/.test(w.text("p1"));i++)w.advance(100);
  assert.match(w.text("p1"),/lost 3 gift points/);
  assert.equal(visibleText(w.state.entitySettings.get("p2:p1:nameTagInfo").subtitle),"Gift points: 1");
  leavePickup(w,"p1"); w.removePlayer("p2"); assert.equal(score(w,"p1"),20);
});

test("giant warning markers remain on the floor and higher giants still crush racers",()=>{
  const w=setup(); w.state.randomSequence=[0,0,0,0,0.5]; const [,giant]=firstGift(w);
  const marker=[...w.state.meshes.values()].find(m=>m.opts.texture==="Red Glass"); assert.ok(marker);
  assert.equal(marker.pos[1],2.07); assert.ok(Math.abs(giant.pos[1]+giant.opts.size[1]/2-(32-2.2))<1e-9);
  w.setPosition("p1",[marker.pos[0],13,marker.pos[2]]);
  for(let i=0;i<20 && !/SQUASHED/.test(w.text("p1"));i++)w.advance(100);
  assert.match(w.text("p1"),/SQUASHED/);
  assert.ok(w.state.effects.some(e=>e.playerId==="p1"&&e.name==="Slowness"));
});

test("a failed spawn on unloaded terrain does not repeatedly trigger instant waves",()=>{
  const w=setup(); w.state.giftFloor=false; w.advance(2000);
  assert.equal(bodies(w).length,0); assert.doesNotMatch(w.text("p1"),/LEVEL 1/);
  for(let i=0;i<30;i++)w.advance(100);
  assert.equal(bodies(w).length,0); assert.doesNotMatch(w.text("p1"),/LEVEL 1/);
});

test("an AFK player removed from a continuing game receives no staged gift bonus or placement",()=>{
  const w=setup(3); firstGift(w); collectUntil(w,"p2",3);
  w.setPosition("p1",[545,2,58.5]); w.setPosition("p3",[546,2,58.5]); w.advance(60_000);
  assert.deepEqual(w.state.kickCalls.map(([id])=>id),["p2"]);
  assert.equal(w.callbacks.RotationParty.state().phase,"playing");
  w.setPosition("p1",[546,2,58.5]); w.setPosition("p3",[547,2,58.5]); w.advance(50_000);
  assert.equal(w.callbacks.RotationParty.state().phase,"intermission");
  assert.equal(score(w,"p2"),0); assert.equal(w.lobbyDb("cp.pendingScores"),null);
  assert.match(w.text("p1"),/p2\s+AFK — no points/);
});

test("equal gift scores are ranked by number of gifts collected",()=>{
  const w=setup(); w.state.randomSequence=[0,0,0,0,0.5];
  const [,giant]=firstGift(w);
  for(let i=0;i<20 && giant.pos[1]+giant.opts.size[1]/2>2;i++)w.advance(100);
  w.setPosition("p1",[giant.pos[0],2,giant.pos[2]]); w.advance(100);
  assert.match(w.text("p1"),/\+3 gift points/); leavePickup(w,"p1");
  collectUntil(w,"p2",3); const p=w.state.players.get("p2").pos; w.setPosition("p2",[p[0]+1,p[1],p[2]]);
  w.setPosition("p1",[545,2,58.5]); w.advance(110_000);
  assert.deepEqual([score(w,"p1"),score(w,"p2")],[11,21]);
  assert.match(w.text("p1"),/#1 p2/);
});
