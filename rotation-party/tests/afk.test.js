import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";
function setup(n=3) { const w=createWorld(); for(let i=1;i<=n;i++){w.addPlayer("p"+i,"Player"+i);w.callbacks.onPlayerJoin("p"+i);} return w; }
function start(w,game) {
  w.callbacks.onPlayerBoughtShopItem("p1","game_vote",game,{},""); w.advance(30_000);
  for(let i=0;i<1000 && w.callbacks.RotationParty.state().phase!=="playing";i++)w.advance(50);
  assert.equal(w.callbacks.RotationParty.state().phase,"playing",game+": "+JSON.stringify(w.state.logs));
}
function move(w,id,dx=1) { const p=w.state.players.get(id).pos; w.setPosition(id,[p[0]+dx,p[1],p[2]]); }
function score(w,id){return w.playerDb(id,"cp.score") || 0;}

test("one AFK among two participants cancels the round after 60 seconds",()=>{
  const w=setup(2); start(w,"present_panic");
  w.addPlayer("late","Late"); w.callbacks.onPlayerJoin("late");
  move(w,"p1"); w.advance(50_000); assert.match(w.text("p2"),/Move now.*10s/);
  move(w,"p1"); w.advance(9_999); assert.equal(w.state.kickCalls.length,0);
  w.advance(1); assert.deepEqual(w.state.kickCalls.map(([id])=>id),["p2"]);
  assert.match(w.state.kickCalls[0][1],/60 seconds/);
  assert.equal(w.callbacks.RotationParty.state().phase,"intermission");
  for(const id of ["p1","late"]) assert.deepEqual(w.state.players.get(id).pos,[56.5,140,82.5]);
  assert.deepEqual([score(w,"p1"),score(w,"p2")],[0,0]);
  assert.match(w.text("p1"),/Round canceled due to inactivity/); assert.match(w.text("late"),/Round canceled/);
});

test("one AFK among three participants is kicked and the round continues",()=>{
  const w=setup(3); start(w,"gift_factory"); move(w,"p1"); move(w,"p3"); w.advance(60_000);
  assert.deepEqual(w.state.kickCalls.map(([id])=>id),["p2"]);
  assert.equal(w.callbacks.RotationParty.state().phase,"playing");
  assert.doesNotMatch(w.text("p1"),/Round canceled/); assert.equal(score(w,"p1"),0);
  move(w,"p1"); move(w,"p3"); w.advance(50_000);
  assert.equal(w.callbacks.RotationParty.state().phase,"intermission");
  assert.deepEqual([score(w,"p1"),score(w,"p3")],[25,25]);
  assert.equal(w.lobbyDb("cp.pendingScores"),null);
  assert.match(w.text("p1"),/Player2\s+AFK — no points/);
});

test("simultaneous AFKs cancel only if fewer than two active participants would remain",()=>{
  const w=setup(3); start(w,"gift_factory"); move(w,"p1"); w.advance(60_000);
  assert.deepEqual(w.state.kickCalls.map(([id])=>id).sort(),["p2","p3"]);
  assert.equal(w.callbacks.RotationParty.state().phase,"intermission"); assert.equal(score(w,"p1"),0);
  const u=setup(4); start(u,"gift_factory"); move(u,"p1"); move(u,"p4"); u.advance(60_000);
  assert.deepEqual(u.state.kickCalls.map(([id])=>id).sort(),["p2","p3"]);
  assert.equal(u.callbacks.RotationParty.state().phase,"playing");
});

test("movement resets the clock while tiny positional jitter does not",()=>{
  const w=setup(2); start(w,"gift_factory");
  move(w,"p1",0.2); move(w,"p2",0.02); w.advance(50_000);
  move(w,"p1",0.2); move(w,"p2",0.02); w.advance(10_000);
  assert.deepEqual(w.state.kickCalls.map(([id])=>id),["p2"]); assert.ok(w.state.players.has("p1"));
});

test("canceling with two active participants discards earlier parkour placement and bonus",()=>{
  const w=setup(3); start(w,"christmas_parkour");
  w.setPosition("p1",[-960,1010,1040]); w.advance(250);
  w.setPosition("p1",[-946.5,1010,1040.5]); w.callbacks.onBlockStandStart("p1",-947,1009,1040);
  w.setPosition("p3",[-940,1004,1040]); w.advance(1);
  assert.equal(w.state.gamemodes.get("p3"),"spectator");
  w.advance(59_749);
  assert.deepEqual(w.state.kickCalls.map(([id])=>id),["p2"]);
  assert.deepEqual([score(w,"p1"),score(w,"p2"),score(w,"p3")],[0,0,0]);
  assert.equal(w.lobbyDb("cp.pendingScores"),null);
});

test("the frozen seeker is not counted as inactive until released",()=>{
  const w=setup(2); start(w,"hide_seek");
  w.setPosition("p1",[1100,1003,1100]); w.setPosition("p2",[1140,1003,1140]);
  w.advance(10_000); move(w,"p2"); w.advance(1);
  move(w,"p2"); w.advance(59_999); assert.equal(w.state.kickCalls.length,0);
  move(w,"p2"); w.advance(1); assert.deepEqual(w.state.kickCalls.map(([id])=>id),["p1"]);
});

test("kart movement counts even if the player's reported position does not change",()=>{
  const w=setup(2); start(w,"snow_race");
  const a=w.state.mounted.get("p1"), b=w.state.mounted.get("p2"); assert.ok(a && b);
  w.state.vehicles.get(a).pos[0]++; w.state.vehicles.get(b).pos[0]++; w.advance(59_999);
  w.state.vehicles.get(a).pos[0]++; w.state.vehicles.get(b).pos[0]++; w.advance(1);
  assert.equal(w.state.kickCalls.length,0); assert.equal(w.callbacks.RotationParty.state().phase,"playing");
});

test("unreadable positions do not create a false AFK kick",()=>{
  const w=setup(2); start(w,"gift_factory"); w.state.failPositionReadsFor.add("p2");
  move(w,"p1"); w.advance(30_000); w.state.failPositionReadsFor.clear(); move(w,"p1"); w.advance(1);
  move(w,"p1"); w.advance(59_999); assert.equal(w.state.kickCalls.length,0);
  move(w,"p1"); w.advance(1); assert.deepEqual(w.state.kickCalls.map(([id])=>id),["p2"]);
});

test("kick failures retry in an ongoing round, with the AFK player isolated as spectator",()=>{
  const w=setup(3); start(w,"gift_factory"); w.state.failKickFor.add("p2");
  move(w,"p1"); move(w,"p3"); w.advance(60_000);
  assert.deepEqual(w.state.kickCalls.map(([id])=>id),["p2"]); assert.equal(w.state.gamemodes.get("p2"),"spectator");
  assert.equal(w.callbacks.RotationParty.state().phase,"playing");
  w.state.failKickFor.clear(); w.advance(4999); assert.equal(w.state.kickCalls.length,1);
  w.advance(1); assert.equal(w.state.kickCalls.length,2); assert.equal(w.state.players.has("p2"),false);
});

test("protected owners are isolated and block the next game only until they leave",()=>{
  const w=setup(3); start(w,"gift_factory"); w.state.protectedKickFor.add("p2");
  move(w,"p1"); move(w,"p3"); w.advance(60_000);
  assert.equal(w.callbacks.RotationParty.state().phase,"playing"); assert.equal(w.state.gamemodes.get("p2"),"spectator");
  move(w,"p1"); move(w,"p3"); w.advance(50_000);
  assert.equal(w.callbacks.RotationParty.state().phase,"intermission"); assert.equal(w.callbacks.RotationParty.state().deadline,null);
  assert.match(visibleText(w.option("p1","RightInfoText")),/Waiting for inactive players to leave/);
  w.removePlayer("p2"); assert.ok(w.callbacks.RotationParty.state().deadline);
});

test("the intermission and factory sidebar use newline characters between rows",()=>{
  const w=setup(2), hub=visibleText(w.option("p1","RightInfoText"));
  assert.match(hub,/CHRISTMAS PARTY\nStarts in:.*\nVote in the shop!\nVoting closes/);
  start(w,"gift_factory"); assert.match(visibleText(w.option("p1","RightInfoText")),/Factory points: 0\nPacked: 0\n\nORDER/);
});

test("every minigame cancels without rewards when its only two participants are AFK",()=>{
  for(const game of ["snowball_fight","christmas_parkour","ice_floor","gift_rain","gift_factory","hide_seek","snow_race","present_panic"]) {
    const w=setup(2); start(w,game);
    if(game === "hide_seek") { w.setPosition("p1",[1100,1003,1100]); w.setPosition("p2",[1140,1003,1140]); w.advance(1); }
    w.advance(60_000);
    assert.equal(w.callbacks.RotationParty.state().phase,"intermission",game+": "+JSON.stringify(w.state.logs));
    assert.ok(w.state.kickCalls.length >= 1,game); assert.equal(score(w,"p1"),0,game); assert.equal(score(w,"p2"),0,game);
  }
});
test("a departed player receives staged placement on rejoin after a normal round",()=>{
  const w=setup(3); start(w,"present_panic"); w.removePlayer("p3");
  assert.equal(w.lobbyDb("cp.pendingScores"),null);
  w.setPosition("p2",[474,-5,21]); w.advance(1);
  assert.equal(JSON.parse(w.lobbyDb("cp.pendingScores"))["db-p3"],10);
  w.addPlayer("p3","Player3"); w.callbacks.onPlayerJoin("p3");
  assert.equal(score(w,"p3"),10); assert.equal(JSON.parse(w.lobbyDb("cp.pendingScores"))["db-p3"],undefined);
});

test("a failed score write is queued once and recovered on rejoin",()=>{
  const w=setup(2); start(w,"present_panic"); w.state.failPlayerDbFor.add("p1");
  w.setPosition("p2",[474,-5,21]); w.advance(1);
  assert.equal(JSON.parse(w.lobbyDb("cp.pendingScores"))["db-p1"],20);
  w.state.failPlayerDbFor.clear(); w.removePlayer("p1"); w.addPlayer("p1","Player1"); w.callbacks.onPlayerJoin("p1");
  assert.equal(score(w,"p1"),20); assert.equal(JSON.parse(w.lobbyDb("cp.pendingScores"))["db-p1"],undefined);
});

test("parkour awards the saved platform bonus when the round finishes normally",()=>{
  const w=setup(2); start(w,"christmas_parkour");
  w.setPosition("p1",[-960,1010,1040]); w.advance(250);
  w.setPosition("p1",[-946.5,1010,1040.5]); w.callbacks.onBlockStandStart("p1",-947,1009,1040);
  assert.equal(score(w,"p1"),0);
  w.setPosition("p2",[-940,1004,1040]); w.advance(1);
  assert.equal(score(w,"p1"),21); assert.equal(score(w,"p2"),10);
});

test("a Hide & Seek capture bonus staged before cancellation is discarded",()=>{
  const w=setup(3); start(w,"hide_seek");
  w.setPosition("p1",[1100,1003,1100]); w.setPosition("p2",[1120,1003,1120]); w.setPosition("p3",[1140,1003,1140]);
  w.advance(1); w.advance(10_000); w.setPosition("p1",[1120,1003,1120]); w.advance(1);
  assert.match(w.text("p1"),/10 points at the end of the round/); w.removePlayer("p2");
  w.advance(49_999); assert.deepEqual(w.state.kickCalls.map(([id])=>id),["p3"]);
  assert.deepEqual([score(w,"p1"),score(w,"p2"),score(w,"p3")],[0,0,0]);
  assert.equal(w.lobbyDb("cp.pendingWins"),null);
});

test("every game continues when one AFK is removed and two active players remain",()=>{
  for(const game of ["snowball_fight","christmas_parkour","ice_floor","gift_rain","gift_factory","hide_seek","snow_race","present_panic"]) {
    const w=setup(3); start(w,game);
    if(game === "hide_seek") {
      w.setPosition("p1",[1100,1003,1100]); w.setPosition("p3",[1140,1003,1140]);
    } else if(game === "snow_race") {
      for(const id of ["p1","p3"]) w.state.vehicles.get(w.state.mounted.get(id)).pos[0] += 1;
    } else if(game === "christmas_parkour") {
      for(const id of ["p1","p3"]) w.setPosition(id,[-946,1010,1040]);
    } else { move(w,"p1"); move(w,"p3"); }
    w.advance(60_000);
    assert.deepEqual(w.state.kickCalls.map(([id])=>id),["p2"],game);
    assert.equal(w.callbacks.RotationParty.state().phase,"playing",game+": "+JSON.stringify(w.state.logs));
    assert.doesNotMatch(w.text("p1"),/Round canceled due to inactivity/,game);
  }
});

test("a continuing round still awards its genuine winner and never awards the kicked AFK",()=>{
  const w=setup(3); start(w,"gift_factory"); move(w,"p1"); move(w,"p3"); w.advance(60_000);
  w.removePlayer("p3"); w.advance(1); assert.equal(w.callbacks.RotationParty.state().phase,"intermission");
  assert.equal(score(w,"p1"),30); assert.equal(score(w,"p2"),0);
  assert.equal(JSON.parse(w.playerDb("p1","cp.achievements")).wins.gift_factory,1);
  assert.equal(JSON.parse(w.lobbyDb("cp.pendingScores") || "{}")['db-p2'],undefined);
  w.addPlayer("p2","Player2"); w.callbacks.onPlayerJoin("p2"); assert.equal(score(w,"p2"),0);
});

test("simultaneous AFKs all forfeit even if removing the first ends Hide & Seek",()=>{
  const w=setup(4); start(w,"hide_seek");
  w.setPosition("p1",[1100,1003,1100]); w.setPosition("p3",[1140,1003,1140]); w.setPosition("p4",[1160,1003,1160]);
  w.advance(10_000); w.advance(1);
  w.setPosition("p1",[1140,1003,1140]); w.advance(1);
  w.setPosition("p3",[1100,1003,1100]); w.setPosition("p1",[1160,1003,1160]); w.advance(1);
  assert.equal((w.text("p1").match(/HIDER FOUND/g)||[]).length,2);
  w.setPosition("p3",[1140,1003,1140]); w.setPosition("p4",[1180,1003,1180]); w.advance(1);
  move(w,"p1"); move(w,"p4"); w.advance(60_000);
  assert.deepEqual(w.state.kickCalls.map(([id])=>id).sort(),["p2","p3"]);
  assert.equal(w.callbacks.RotationParty.state().phase,"intermission");
  assert.equal(score(w,"p2"),0); assert.equal(score(w,"p3"),0);
  assert.doesNotMatch(w.lobbyDb("cp.pendingScores")||"",/db-p2|db-p3/);
});
