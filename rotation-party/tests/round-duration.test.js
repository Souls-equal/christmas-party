import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";
const games=["snowball_fight","christmas_parkour","ice_floor","gift_rain","gift_factory","hide_seek","snow_race","present_panic"];
function start(game) {
  const w=createWorld(); w.state.giftFloor=true; w.state.raceFloor=true;
  for(const id of ["p1","p2"]) { w.addPlayer(id,id); w.callbacks.onPlayerJoin(id); }
  w.callbacks.onPlayerBoughtShopItem("p1","game_vote",game,{},""); w.advance(30_000);
  for(let i=0;i<1000 && w.callbacks.RotationParty.state().phase!=="playing";i++)w.advance(50);
  assert.equal(w.callbacks.RotationParty.state().phase,"playing",game+": "+JSON.stringify(w.state.logs)); return w;
}
function shift(w,id) {const p=w.state.players.get(id).pos; w.setPosition(id,[p[0]+1,p[1],p[2]]);}
function moveForGame(w,game) {
  if(game === "snow_race") for(const id of ["p1","p2"]) w.state.vehicles.get(w.state.mounted.get(id)).pos[0] += 1;
  else if(game === "hide_seek") {w.setPosition("p1",[1100,1003,1100]);w.setPosition("p2",[1140,1003,1140]);}
  else if(game === "christmas_parkour") { w.setPosition("p1",[-946,1010,1040]);w.setPosition("p2",[-945,1010,1040]); }
  else {shift(w,"p1");shift(w,"p2");}
}

test("every game ends at 110 seconds of active play, before two minutes",()=>{
  for(const game of games) {
    const w=start(game); moveForGame(w,game); w.advance(109_999);
    assert.equal(w.callbacks.RotationParty.state().phase,"playing",game+" before limit: "+JSON.stringify(w.state.logs));
    w.advance(1);
    assert.equal(w.callbacks.RotationParty.state().phase,"intermission",game+" after limit: "+JSON.stringify(w.state.logs));
    assert.equal(w.state.kickCalls.length,0,game);
    for(const id of ["p1","p2"]) assert.deepEqual(w.state.players.get(id).pos,[56.5,140,82.5],game);
    assert.match(w.text("p1"),/ROUND RESULTS/,game);
    if(game === "snow_race") {
      assert.match(w.text("p1"),/no race win without a completed lap/);
      assert.equal(JSON.parse(w.playerDb("p1","cp.achievements")).wins.snow_race,undefined);
    }
  }
});

test("time-limited modes advertise the new 110-second limit",()=>{
  for(const game of ["gift_rain","gift_factory","hide_seek","snow_race"]) {
    const w=start(game); assert.match(visibleText(w.option("p1","RightInfoText")),/110s|1:50/,game);
  }
});

test("Snow Race grace period is capped by the round limit",()=>{
  const w=start("snow_race"), a=w.state.mounted.get("p1"), b=w.state.mounted.get("p2");
  w.state.vehicles.get(a).pos[0]+=110; w.state.vehicles.get(b).pos[0]+=1; w.advance(100_000);
  w.callbacks.api.setPosition(a,-797.5,1059,-894.5); w.advance(50);
  assert.match(w.text("p1"),/FIRST FINISH.*10 seconds left/);
  assert.match(visibleText(w.option("p2","RightInfoText")),/10s/);
  w.advance(9950); assert.equal(w.callbacks.RotationParty.state().phase,"intermission");
  assert.equal(w.playerDb("p1","cp.score"),20); assert.equal(w.playerDb("p2","cp.score"),10);
});
