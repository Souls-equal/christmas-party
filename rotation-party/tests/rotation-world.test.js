import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";
function setup(n = 2) { const w=createWorld(); for(let i=1;i<=n;i++){w.addPlayer("p"+i,"Player"+i);w.callbacks.onPlayerJoin("p"+i);} return w; }
function cast(w,id,game){w.callbacks.onPlayerBoughtShopItem(id,"game_vote",game,{},"");}
function option(w,id,name){return visibleText(w.option(id,name));}
function start(w, game) {
  cast(w,"p1",game); w.advance(26_000); w.advance(3200); w.advance(800); w.advance(1);
}

test("shop votes select a game without variations; spinner uses matching colors", () => {
  const w=setup(); const p1=w.state.players.get("p1"); assert.deepEqual(p1.pos,[56.5,140,82.5]);
  assert.equal(w.state.shopItems.get("p1|game_vote|present_panic").cost,0);
  cast(w,"p1","present_panic"); cast(w,"p2","present_panic");
  w.advance(26_000); assert.ok(option(w,"p1","middleTextUpper"));
  w.advance(3200); assert.equal(option(w,"p1","middleTextUpper"),"Present Panic");
  assert.equal(w.option("p1","middleTextUpper")[0].style.color,"#FF6B6B");
  w.advance(800); w.advance(1); assert.deepEqual(p1.pos,[474.5,1,21.5]);
  assert.equal(w.state.variation,"default"); assert.deepEqual(w.state.matchmakes,[]);
  assert.match(option(w,"p1","RightInfoText"),/PRESENT PANIC/);
});

test("finishing a round returns players to the hub, clears spectator and starts fresh intermission", () => {
  const w=setup(); start(w,"present_panic");
  w.addPlayer("late","Late"); w.callbacks.onPlayerJoin("late");
  assert.equal(w.state.gamemodes.get("late"),"spectator");
  w.setPosition("p2",[474, -5, 21]); w.advance(1);
  for(const id of ["p1","p2","late"]) {
    assert.deepEqual(w.state.players.get(id).pos,[56.5,140,82.5]);
    assert.equal(w.state.gamemodes.get(id),"peacefuladventure");
  }
  assert.match(option(w,"p1","RightInfoText"),/Vote in the shop/);
  assert.equal(w.playerDb("p1","cp.score"),20); assert.equal(w.playerDb("p2","cp.score"),10);
  assert.equal(w.playerDb("late","cp.score"),null);
  assert.equal(JSON.parse(w.playerDb("p1","cp.achievements")).wins.present_panic, 1);
  assert.equal(w.state.matchmakes.length,0);
});

test("voting is closed after the deadline and late votes do not alter selected game", () => {
  const w=setup(); cast(w,"p1","present_panic"); w.advance(26_000);
  cast(w,"p1","snowball_fight"); assert.match(w.text("p1"),/Voting is closed/);
  w.advance(4000); w.advance(1); assert.match(option(w,"p1","RightInfoText"),/PRESENT PANIC/);
});

test("without two players the countdown and votes wait, and restart after departure", () => {
  const w=setup(1); assert.match(option(w,"p1","RightInfoText") || w.text("p1"),/waiting|Waiting/i);
  cast(w,"p1","present_panic"); assert.match(w.text("p1"),/Voting is closed/);
  w.addPlayer("p2","P2"); w.callbacks.onPlayerJoin("p2"); cast(w,"p1","present_panic");
  w.advance(29_000); w.removePlayer("p2"); w.advance(10_000);
  assert.deepEqual(w.state.players.get("p1").pos,[56.5,140,82.5]);
  w.addPlayer("p3","P3"); w.callbacks.onPlayerJoin("p3"); w.advance(29_999);
  assert.deepEqual(w.state.players.get("p1").pos,[56.5,140,82.5]);
});

test("random vote causes a second uniform draw and displays Random first", () => {
  const w=setup(); w.state.randomSequence=[0,0.99]; cast(w,"p1","random");
  w.advance(26_000); w.advance(800); assert.equal(option(w,"p1","middleTextUpper"),"Random");
  w.advance(800); w.advance(100); assert.notEqual(option(w,"p1","middleTextUpper"),"Random");
  w.advance(1500); assert.equal(option(w,"p1","middleTextUpper"),"Present Panic");
  w.advance(800); w.advance(1); assert.match(option(w,"p1","RightInfoText"),/PRESENT PANIC/);
});

test("only old owned selection NPCs at their configured positions are removed", () => {
  const w=setup(); w.state.mobs.set("old",{type:"NPC",name:"Snowball Fight",pos:[67.5,140,83.5]});
  w.state.mobs.set("other",{type:"NPC",name:"Snowball Fight",pos:[1,2,3]});
  w.state.mobs.set("friendly",{type:"NPC",name:"Other",pos:[67.5,140,83.5]});
  w.advance(1); assert.equal(w.state.mobs.has("old"),false); assert.equal(w.state.mobs.has("other"),true); assert.equal(w.state.mobs.has("friendly"),true);
});

test("each of the eight existing games can be selected and starts in the default lobby", () => {
  const games = ["snowball_fight","christmas_parkour","ice_floor","gift_rain","gift_factory","hide_seek","snow_race","present_panic"];
  for (const game of games) {
    const w=setup(); cast(w,"p1",game); w.advance(30_000); w.advance(800);
    for (let i=0; i<600 && w.callbacks.RotationParty.state().phase !== "playing"; i++) w.advance(50);
    assert.equal(w.callbacks.RotationParty.state().phase,"playing", game + ": " + JSON.stringify(w.state.logs));
    assert.equal(w.callbacks.RotationParty.state().game,game); assert.equal(w.state.variation,"default"); assert.equal(w.state.matchmakes.length,0);
  }
});

test("each game cleans up and permits a later replay without variation switching", () => {
  const games = ["snowball_fight","christmas_parkour","ice_floor","gift_rain","gift_factory","hide_seek","snow_race","present_panic"];
  for (const game of games) {
    const w=setup(); cast(w,"p1",game); w.advance(30_000); w.advance(800);
    for (let i=0; i<600 && w.callbacks.RotationParty.state().phase !== "playing"; i++) w.advance(50);
    assert.equal(w.callbacks.RotationParty.state().phase,"playing",game+" first start");
    w.removePlayer("p2"); w.advance(1);
    if (w.callbacks.RotationParty.state().phase === "playing") { w.removePlayer("p1"); w.advance(1); w.addPlayer("p1","Player1"); w.callbacks.onPlayerJoin("p1"); }
    assert.equal(w.callbacks.RotationParty.state().phase,"intermission",game+" cleanup");
    w.addPlayer("p2","Player2"); w.callbacks.onPlayerJoin("p2");
    cast(w,"p1",game); w.advance(30_000); w.advance(800);
    for (let i=0; i<1000 && w.callbacks.RotationParty.state().phase !== "playing"; i++) w.advance(50);
    assert.equal(w.callbacks.RotationParty.state().phase,"playing",game+" replay: "+JSON.stringify(w.state.logs));
    assert.equal(w.state.matchmakes.length,0);
  }
});

test("Quick Play closes for a round and reopens after it ends", () => {
  const w=setup(); w.advance(1); assert.deepEqual(w.state.maxPlayerCalls.at(-1),[18,20]);
  start(w,"present_panic"); w.advance(1000); assert.deepEqual(w.state.maxPlayerCalls.at(-1),[2,20]);
  w.setPosition("p2",[474,-5,21]); w.advance(1); assert.deepEqual(w.state.maxPlayerCalls.at(-1),[18,20]);
});
test("players already present when World Code loads are discovered once", () => {
  const w=createWorld(); w.addPlayer("p1","Player1"); w.addPlayer("p2","Player2"); w.advance(1);
  assert.equal(w.callbacks.RotationParty.state().players,2); assert.deepEqual(w.state.players.get("p1").pos,[56.5,140,82.5]);
  const before=w.state.clearInventoryCalls.length; w.advance(1); assert.equal(w.state.clearInventoryCalls.length,before);
});

test("legacy score commands remain available but cannot select a game or escape mid-round", () => {
  const w=setup(); assert.equal(w.callbacks.playerCommand("p1","/cp score"),true);
  assert.equal(w.callbacks.playerCommand("p1","/cp snow_race"),true); assert.equal(w.state.matchmakes.length,0);
  start(w,"present_panic"); const before=w.state.players.get("p1").pos.slice();
  assert.equal(w.callbacks.playerCommand("p1","/cp spawn"),true); assert.deepEqual(w.state.players.get("p1").pos,before);
  w.callbacks.onPlayerBoughtShopItem("p1","travel","lobbySpawn",{},""); assert.deepEqual(w.state.players.get("p1").pos,before);
});

test("late spectator teleport retries and failed lobby return blocks the next round", () => {
  const w=setup(); start(w,"present_panic"); w.addPlayer("late","Late"); w.state.failPlayerPositionFor.add("late");
  w.callbacks.onPlayerJoin("late"); assert.equal(w.state.gamemodes.get("late"),"spectator");
  w.state.failPlayerPositionFor.clear(); w.advance(1000); assert.deepEqual(w.state.players.get("late").pos,[474.5,1,21.5]);
  w.state.failPlayerPositionFor.add("late"); w.setPosition("p2",[474,-5,21]); w.advance(1);
  assert.equal(w.callbacks.RotationParty.state().phase,"intermission"); cast(w,"p1","present_panic"); w.advance(30_000);
  assert.equal(w.callbacks.RotationParty.state().phase,"roulette");
  w.state.failPlayerPositionFor.clear(); w.advance(1); assert.equal(w.callbacks.RotationParty.state().phase,"preparing");
});

test("changing a vote replaces its ticket; departures remove their votes", () => {
  const w=setup(3); cast(w,"p1","present_panic"); cast(w,"p1","gift_factory"); cast(w,"p2","snowball_fight");
  cast(w,"p3","present_panic"); w.removePlayer("p3"); w.state.random = 0;
  w.advance(26_000); assert.equal(w.callbacks.RotationParty.state().result.winner,"gift_factory");
});


test("roulette temporarily overrides middle text and restores the previous value", () => {
  const w=setup(); w.state.clientOptions.push(["p1","middleTextUpper","Original text"]);
  cast(w,"p1","present_panic"); w.advance(26_000); assert.notEqual(option(w,"p1","middleTextUpper"),"Original text");
  w.advance(4000); assert.equal(option(w,"p1","middleTextUpper"),"Original text");
});

test("all eight games can run sequentially in one persistent lobby", () => {
  const w=setup();
  const games=["gift_factory","ice_floor","snowball_fight","christmas_parkour","hide_seek","gift_rain","snow_race","present_panic"];
  for (const game of games) {
    cast(w,"p1",game); w.advance(26_000); w.advance(4000);
    for (let i=0;i<1000 && w.callbacks.RotationParty.state().phase!=="playing";i++) w.advance(50);
    assert.equal(w.callbacks.RotationParty.state().game,game); assert.equal(w.callbacks.RotationParty.state().phase,"playing",game);
    w.removePlayer("p2"); w.advance(1);
    if (w.callbacks.RotationParty.state().phase === "playing") {
      w.removePlayer("p1"); w.advance(1); w.addPlayer("p1","Player1"); w.callbacks.onPlayerJoin("p1");
    }
    assert.equal(w.callbacks.RotationParty.state().phase,"intermission",game+": "+JSON.stringify(w.state.logs));
    w.addPlayer("p2","Player2"); w.callbacks.onPlayerJoin("p2");
  }
  assert.equal(w.state.matchmakes.length,0);
});
