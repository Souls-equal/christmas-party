import test from "node:test";
import assert from "node:assert/strict";
import {createWorld} from "./support/harness.js";
const RACE_START=[-787.5,1059,-894.5];
function setup(game,n=4) {
  const w=createWorld(); w.state.raceFloor=true; w.state.giftFloor=true;
  for(let i=1;i<=n;i++){const id="p"+i;w.addPlayer(id,id);w.callbacks.onPlayerJoin(id);}
  w.callbacks.onPlayerBoughtShopItem("p1","game_vote",game,{},""); w.advance(30_000);
  for(let i=0;i<1000 && w.callbacks.RotationParty.state().phase!=="playing";i++)w.advance(50);
  assert.equal(w.callbacks.RotationParty.state().phase,"playing",game+": "+JSON.stringify(w.state.logs));
  return w;
}
function scores(w,n=4){return Array.from({length:n},(_,i)=>w.playerDb("p"+(i+1),"cp.score")||0);}
function wins(w,id,game){const v=w.playerDb(id,"cp.achievements");return v ? JSON.parse(v).wins[game]||0 : 0;}
function shifts(w,n=4){for(let i=1;i<=n;i++){const id="p"+i,p=w.state.players.get(id).pos;w.setPosition(id,[p[0]+0.5,p[1],p[2]]);}}

test("Ice Floor ranks surviving racers by height, preserving real ties and former eliminations",()=>{
  const w=setup("ice_floor",4); const heights=[70,75,75,65];
  for(let i=1;i<=4;i++){const pos=w.state.players.get("p"+i).pos;w.setPosition("p"+i,[pos[0]+1,heights[i-1],pos[2]]);}
  w.advance(109_999); w.advance(1);
  assert.deepEqual(scores(w),[20,35,35,10]); assert.equal(wins(w,"p2","ice_floor"),0);
  assert.match(w.text("p1"),/#1 p2\s+\+35 points/); assert.match(w.text("p1"),/#1 p3\s+\+35 points/);
  const u=setup("ice_floor",3);
  for(let i=1;i<=3;i++){const pos=u.state.players.get("p"+i).pos;u.setPosition("p"+i,[pos[0]+1,70+i,pos[2]]);}
  u.advance(109_999); u.advance(1);
  assert.deepEqual(scores(u,3),[10,20,30]); assert.equal(wins(u,"p3","ice_floor"),1);
});

test("Ice Floor leaves players tied when a height cannot be read",()=>{
  const w=setup("ice_floor",3); shifts(w,3); w.state.failPositionReadsFor.add("p2");
  w.advance(110_000);
  assert.deepEqual(scores(w,3),[20,20,20]); assert.equal(wins(w,"p1","ice_floor"),0);
});

test("Snowball Fight ranks by lives first, then HP, with unique winner and equal HP ties",()=>{
  const w=setup("snowball_fight",4);
  w.callbacks.onPlayerKilledOtherPlayer("p1","p3",30,"Snowball Launcher");
  w.advance(1);
  for(const [id,hp] of [["p1",70],["p2",90],["p3",100],["p4",90]])w.state.players.get(id).health=hp;
  shifts(w,4); w.advance(109_999);
  assert.deepEqual(scores(w),[20,35,10,35]); assert.equal(wins(w,"p2","snowball_fight"),0);
  const u=setup("snowball_fight",3); u.state.players.get("p1").health=20; u.state.players.get("p2").health=90; u.state.players.get("p3").health=60;
  shifts(u,3);u.advance(110_000); assert.deepEqual(scores(u,3),[10,30,20]); assert.equal(wins(u,"p2","snowball_fight"),1);
});

test("Snowball health API failure uses lives without inventing a health advantage",()=>{
  const w=setup("snowball_fight",3); w.callbacks.onPlayerKilledOtherPlayer("p1","p3",30,"Snowball"); w.advance(1);
  w.state.players.get("p1").health=20; w.state.players.get("p2").health=90; w.state.failHealthReadsFor.add("p1");
  shifts(w,3); w.advance(109_999); assert.deepEqual(scores(w,3),[25,25,10]);
  assert.equal(wins(w,"p2","snowball_fight"),0);
});

test("Hide & Seek ranks remaining hiders by distance from their nearest seeker",()=>{
  const w=setup("hide_seek",4);
  for(const [id,x] of [["p1",1100],["p2",1110],["p3",1130],["p4",1150]])w.setPosition(id,[x,1003,1100]);
  w.advance(109_999); w.advance(1);
  assert.deepEqual(scores(w),[10,20,30,40]); assert.equal(wins(w,"p4","hide_seek"),1);
  assert.match(w.text("p1"),/#1 p4\s+\+40 points/);
});

test("Hide & Seek uses the closest of multiple seekers and keeps caught players below survivors",()=>{
  const w=setup("hide_seek",4);
  w.setPosition("p1",[1100,1003,1100]); w.setPosition("p2",[1107,1003,1100]);
  w.setPosition("p3",[1140,1003,1100]); w.setPosition("p4",[1120,1003,1100]);
  w.advance(10_000); w.advance(1); w.setPosition("p1",[1140,1003,1100]); w.advance(1);
  assert.match(w.text("p1"),/HIDER FOUND/);
  w.setPosition("p1",[1100,1003,1100]); w.setPosition("p3",[1141,1003,1100]);
  w.setPosition("p2",[1107.5,1003,1100]); w.setPosition("p4",[1120.5,1003,1100]);
  w.advance(99_998);
  assert.deepEqual(scores(w),[20,30,20,40]); // p1's capture bonus adds 10.
  assert.equal(wins(w,"p4","hide_seek"),1);
});

test("Hide & Seek leaves surviving hiders tied when a seeker position is unavailable",()=>{
  const w=setup("hide_seek",3); w.setPosition("p1",[1100,1003,1100]);w.setPosition("p2",[1120,1003,1100]);w.setPosition("p3",[1150,1003,1100]);
  w.state.failPositionReadsFor.add("p1"); w.advance(110_000);
  assert.deepEqual(scores(w,3),[10,25,25]); assert.equal(wins(w,"p3","hide_seek"),0);
});

test("Hide & Seek gives items only to seekers, including hiders after capture",()=>{
  const w=setup("hide_seek",3);
  w.setPosition("p1",[1100,1003,1100]); w.setPosition("p2",[1140,1003,1100]); w.setPosition("p3",[1180,1003,1100]);
  w.advance(10_000); w.advance(20_000);
  assert.ok(w.state.items.some(([id,item])=>id==="p1" && ["Updraft","Snowdash"].includes(item)));
  assert.ok(!w.state.items.some(([id,item])=>["p2","p3"].includes(id) && ["Updraft","Snowdash"].includes(item)));
  w.setPosition("p1",[1140,1003,1100]); w.advance(1); assert.match(w.text("p1"),/HIDER FOUND/);
  w.setPosition("p1",[1100,1003,1100]); w.setPosition("p2",[1140,1003,1100]); w.setPosition("p3",[1181,1003,1100]);
  w.advance(8000);
  assert.ok(w.state.items.some(([id,item])=>id==="p2" && item==="Snowdash"));
  assert.ok(!w.state.items.some(([id,item])=>id==="p3" && ["Updraft","Snowdash"].includes(item)));
});

test("Snow Race ties unfinished racers despite different travel distances and awards no win",()=>{
  const w=setup("snow_race",3);
  for(const [id,dx] of [["p1",40],["p2",20],["p3",10]]){const v=w.state.mounted.get(id);w.callbacks.api.setPosition(v,RACE_START[0]+dx,RACE_START[1],RACE_START[2]);}
  w.advance(50);
  for(const id of ["p1","p2","p3"]){const v=w.state.mounted.get(id),p=w.state.vehicles.get(v).pos;w.callbacks.api.setPosition(v,p[0]+1,p[1],p[2]);}
  w.advance(109_900); w.advance(50);
  assert.deepEqual(scores(w,3),[20,20,20]); assert.equal(wins(w,"p1","snow_race"),0);
  assert.match(w.text("p1"),/no race win without a completed lap/);
});

test("Snow Race finishers outrank unfinished racers regardless of distance",()=>{
  const w=setup("snow_race",3), a=w.state.mounted.get("p1"),b=w.state.mounted.get("p2"),c=w.state.mounted.get("p3");
  w.callbacks.api.setPosition(a,RACE_START[0]+110,RACE_START[1],RACE_START[2]);
  w.callbacks.api.setPosition(b,RACE_START[0]+80,RACE_START[1],RACE_START[2]);
  w.callbacks.api.setPosition(c,RACE_START[0]+20,RACE_START[1],RACE_START[2]); w.advance(50);
  w.callbacks.api.setPosition(a,RACE_START[0]-10,RACE_START[1],RACE_START[2]); w.advance(50);
  w.callbacks.api.setPosition(b,RACE_START[0]+81,RACE_START[1],RACE_START[2]);
  w.callbacks.api.setPosition(c,RACE_START[0]+21,RACE_START[1],RACE_START[2]); w.advance(60_000);
  assert.deepEqual(scores(w,3),[30,15,15]); assert.equal(wins(w,"p1","snow_race"),1);
});

test("Present Panic ranks the active gift holder behind other survivors at timeout",()=>{
  const w=setup("present_panic",3); shifts(w,3); w.advance(10_000); // p1 receives the gift with deterministic RNG.
  shifts(w,3); w.advance(100_000);
  assert.deepEqual(scores(w,3),[10,25,25]); assert.equal(wins(w,"p2","present_panic"),0);
});

test("simultaneous Ice Floor falls are ranked by height before spectator teleport",()=>{
  const w=setup("ice_floor",3);
  for(const [id,y] of [["p1",-5],["p2",0],["p3",-10]]){const p=w.state.players.get(id).pos;w.setPosition(id,[p[0]+1,y,p[2]]);}
  w.advance(1); assert.equal(w.callbacks.RotationParty.state().phase,"intermission");
  assert.deepEqual(scores(w,3),[20,30,10]); assert.equal(wins(w,"p2","ice_floor"),1);
});

test("Christmas Parkour ranks surviving players by furthest platform reached",()=>{
  const w=setup("christmas_parkour",3);
  for(const id of ["p1","p2","p3"])w.setPosition(id,[-946,1010,1040]); w.advance(250);
  w.callbacks.onBlockStandStart("p1",-947,1009,1040);
  w.callbacks.onBlockStandStart("p2",-943,1010,1041);
  w.callbacks.onBlockStandStart("p3",-938,1009,1040);
  for(const [id,x] of [["p1",-945.5],["p2",-942],["p3",-937]])w.setPosition(id,[x,1010,1040]);
  w.advance(109_750);
  assert.deepEqual(scores(w,3),[11,21,31]); assert.equal(wins(w,"p3","christmas_parkour"),1);
});

test("Gift Factory breaks equal point totals using completed orders",()=>{
  const w=setup("gift_factory",2), start=w.state.now;
  function advance(ms){shifts(w,2);w.advance(ms);}
  function click(pos,block){advance(301);w.callbacks.onPlayerClick("p1",false,...pos,block,null);}
  function send(name) {
    click([1,2,3],name);
    const slot=(w.state.inventories.get("p1")||[]).findIndex(item=>item?.item===name);
    assert.ok(slot>=0,"missing "+name); w.state.selectedSlots.set("p1",slot);
    click([13,4,20],"Any Belt");
  }
  function batch(names){for(const name of names)send(name);}
  batch(["Green Planks","Green Carpet","Pink Ceramic"]);
  for(let i=0;i<3;i++){advance(16_250);batch(["Red Planks","Green Carpet","Pink Ceramic"]);}
  advance(28_000);
  for(let i=0;i<4;i++)click([35,4,11],"Green Present");
  assert.match(w.text("p1"),/ORDER FILLED/);
  assert.equal((w.text("p1").match(/WRONG ORDER/g)||[]).length,3);
  advance(110_000-(w.state.now-start));
  assert.deepEqual(scores(w,2),[20,10]); assert.equal(wins(w,"p1","gift_factory"),1);
});

test("Ice Floor keeps previously eliminated players behind height-ranked survivors",()=>{
  const w=setup("ice_floor",3); w.setPosition("p3",[192,0,72]); w.advance(1);
  assert.equal(w.state.gamemodes.get("p3"),"spectator");
  w.setPosition("p1",[190,75,72]); w.setPosition("p2",[193,70,72]); w.advance(109_999);
  assert.deepEqual(scores(w,3),[30,20,10]); assert.equal(wins(w,"p1","ice_floor"),1);
});

test("Present Panic keeps a genuine tie when no one holds the gift",()=>{
  const w=setup("present_panic",2); shifts(w,2); w.advance(110_000);
  assert.deepEqual(scores(w,2),[15,15]); assert.equal(wins(w,"p1","present_panic"),0);
});
