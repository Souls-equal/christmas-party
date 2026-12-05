import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

function setup(n = 3) {
  const w = createWorld(); w.setVariation("christmas_parkour");
  for (let i = 1; i <= n; i++) { w.addPlayer("p"+i, "Player"+i); w.callbacks.onPlayerJoin("p"+i); }
  return w;
}
function start(w) { w.advance(30_000); }
function approach(w,id="p1") { w.setPosition(id,[2082,1002,2076]); w.advance(250); }
function block(w,x,y,z) { return w.callbacks.api.getBlock(x,y,z); }
function score(w,id) { return w.playerDb(id,"cp.score") || 0; }
function panel(w,id) { return visibleText(w.option(id,"RightInfoText")); }
function stand(w,id,x,y,z) { w.setPosition(id,[x+0.5,y+1,z+0.5]); w.callbacks.onBlockStandStart(id,x,y,z); }
const first = [2095,1001,2076], second = [2099,1002,2077], third = [2104,1001,2076], fourth = [2107,1000,2075], fifth = [2111,1001,2076];
const b = (w,pos) => block(w,...pos);

test("spawn and 30-second multiplayer countdown; waiting falls reset without points", () => {
  const w = setup(2); assert.deepEqual(w.state.players.get("p1").pos,[2075.5,1002,2072.5]);
  w.setPosition("p1",[2095,997,2076]); w.advance(1000);
  assert.deepEqual(w.state.players.get("p1").pos,[2075.5,1002,2072.5]); assert.equal(score(w,"p1"),0);
  w.advance(28_999); assert.match(panel(w,"p1"),/Starts in/); assert.equal(w.state.blockWrites.length,0);
  w.advance(1); assert.match(panel(w,"p1"),/Players left: 2/); assert.equal(w.state.blockWrites.length,0);
});

test("lifetimes decline by half a second per platform and regenerated platforms keep their indexed lifetime", () => {
  const w = setup(); start(w); approach(w);
  for (const id of ["p1", "p2", "p3"]) w.setPosition(id, [first[0], first[1]+1, first[2]]);
  assert.equal(b(w,first),"Red Wool"); assert.equal(b(w,second),"Green Wool"); assert.equal(b(w,third),"Red Wool"); assert.equal(b(w,fourth),"Green Wool");
  w.advance(13_499); assert.equal(b(w,fourth),"Green Wool");
  w.advance(1); assert.equal(b(w,fourth),"Air"); assert.equal(b(w,third),"Red Wool");
  w.advance(500); assert.equal(b(w,third),"Air"); assert.equal(b(w,second),"Green Wool");
  w.advance(500); assert.equal(b(w,second),"Air"); assert.equal(b(w,first),"Red Wool");
  w.advance(500); assert.equal(b(w,first),"Air");
  w.advance(1250); assert.equal(b(w,first),"Red Wool");
  w.advance(14_999); assert.equal(b(w,first),"Red Wool"); w.advance(1); assert.equal(b(w,first),"Air");
});

test("the minimum platform lifetime is 3.5 seconds from index 23 onwards", () => {
  const w = setup(); start(w); w.setPosition("p1",[2188,1003,2077]); w.advance(250);
  const twentyFourth = [2188,1002,2077], twentyFifth = [2191,1001,2076];
  assert.equal(b(w,twentyFourth),"Green Wool"); assert.equal(b(w,twentyFifth),"Red Wool");
  w.advance(3499); assert.equal(b(w,twentyFourth),"Green Wool"); assert.equal(b(w,twentyFifth),"Red Wool");
  w.advance(1); assert.equal(b(w,twentyFourth),"Air"); assert.equal(b(w,twentyFifth),"Air");
});

test("sizes, direction and height vary while neighbouring platform edges remain close", () => {
  const w = setup(); start(w); approach(w);
  const entries = [[first,2,2],[second,3,3],[third,1,2],[fourth,2,2],[fifth,3,3]];
  stand(w,"p1",...fourth); w.advance(250);
  for (const [[x,y,z],width,depth] of entries) {
    for (let dx=0;dx<width;dx++) for (let dz=0;dz<depth;dz++) assert.notEqual(block(w,x+dx,y,z+dz),"Air");
    assert.equal(block(w,x+width,y,z),"Air"); assert.equal(block(w,x,y,z+depth),"Air");
  }
  for (let i=1;i<entries.length;i++) {
    const [[x,y,z]] = entries[i], [[px,py,pz],width,depth] = entries[i-1];
    assert.ok(x > px && x-(px+width) <= 2); assert.ok(Math.abs(y-py) <= 1);
    assert.ok(z <= pz+depth-1 && pz <= z+entries[i][2]-1);
  }
});

test("progress credits each newly reached generated platform once per player, then ranking credits last survivor", () => {
  const w = setup(); start(w); approach(w);
  stand(w,"p1",...first); stand(w,"p1",...first); stand(w,"p1",...second);
  stand(w,"p2",...first); assert.deepEqual([score(w,"p1"),score(w,"p2"),score(w,"p3")],[2,1,0]);
  w.setPosition("p2",[2099,997,2077]); w.advance(1);
  assert.deepEqual([score(w,"p1"),score(w,"p2"),score(w,"p3")],[2,11,0]);
  assert.equal(w.state.gamemodes.get("p2"),"spectator");
  stand(w,"p2",...second); assert.equal(score(w,"p2"),11);
  w.setPosition("p3",[2100,996,2076]); w.advance(1);
  assert.deepEqual([score(w,"p1"),score(w,"p2"),score(w,"p3")],[32,11,20]);
  assert.match(w.text("p1"),/#1 Player1.*\+30 points.*\+2 parkour bonus/);
  assert.match(panel(w,"p1"),/Starts in/); assert.equal(w.state.gamemodes.get("p2"),"peacefuladventure");
  assert.deepEqual(w.state.players.get("p1").pos,[2075.5,1002,2072.5]);
});

test("simultaneous falls tie and arrivals during a round spectate without scoring", () => {
  const w = setup(); start(w); approach(w);
  w.addPlayer("p4","Late"); w.callbacks.onPlayerJoin("p4"); assert.equal(w.state.gamemodes.get("p4"),"spectator");
  stand(w,"p4",...first); assert.equal(score(w,"p4"),0);
  w.setPosition("p1",[0,996,0]); w.setPosition("p2",[0,996,0]); w.advance(1);
  assert.deepEqual([score(w,"p1"),score(w,"p2"),score(w,"p3"),score(w,"p4")],[15,15,30,0]);
  assert.match(w.text("p4"),/#2 Player1/); assert.match(w.text("p4"),/#2 Player2/);
});

test("leaving counts as elimination; next round resets visited platforms and inventories", () => {
  const w = setup(); start(w); approach(w); stand(w,"p1",...first);
  w.removePlayer("p3"); assert.equal(score(w,"p3"),10);
  w.removePlayer("p2"); assert.equal(score(w,"p2"),20); assert.equal(score(w,"p1"),31);
  w.addPlayer("p4","Player4"); w.callbacks.onPlayerJoin("p4"); w.callbacks.api.giveItem("p1","Diamond",1);
  start(w); assert.deepEqual(w.state.inventories.get("p1"),[]); approach(w); stand(w,"p1",...first); assert.equal(score(w,"p1"),32);
});

test("failed scoring retries without double award or losing unsaved bonus across rounds", () => {
  const w = setup(); start(w); approach(w);
  w.state.failPlayerDbFor.add("p1"); w.state.failLobbyDbWrites = true;
  stand(w,"p1",...first); stand(w,"p1",...second); assert.equal(score(w,"p1"),0);
  w.state.failPlayerDbFor.clear(); w.state.failLobbyDbWrites = false; w.advance(1);
  assert.equal(score(w,"p1"),2); w.advance(1000); assert.equal(score(w,"p1"),2);
});

test("occupied or unloaded cells are not replaced, and partial builds and cleanup retry", () => {
  const w = setup(); start(w); w.state.blocks.set(first.join(","),"Stone"); w.state.unloadedNpcPositions.add(second.join(","));
  w.state.failedBlockWrites.add("2104,1001,2077"); approach(w);
  assert.equal(b(w,first),"Stone"); assert.equal(b(w,second),"Unloaded"); assert.equal(b(w,third),"Red Wool");
  w.advance(1); assert.equal(b(w,third),"Air");
  w.state.blocks.set(first.join(","),"Air"); w.state.unloadedNpcPositions.clear(); w.state.failedBlockWrites.clear(); w.advance(1250);
  assert.equal(b(w,first),"Red Wool"); assert.equal(b(w,second),"Green Wool"); assert.equal(b(w,third),"Red Wool");
  w.state.blocks.set(first.join(","),"Stone"); w.state.failedBlockWrites.add("2096,1001,2076"); w.advance(15_000);
  assert.equal(b(w,first),"Stone"); assert.equal(block(w,2096,1001,2076),"Red Wool");
  w.state.failedBlockWrites.clear(); w.advance(1); assert.equal(block(w,2096,1001,2076),"Air");
  assert.ok(w.state.logs.some(line => line.includes("[Christmas Parkour] build")));
  assert.ok(w.state.logs.some(line => line.includes("[Christmas Parkour] cleanup")));
});

test("other variations are untouched, and close cleans generated blocks", () => {
  const w = setup(); start(w); approach(w); w.state.blocks.set(first.join(","),"Stone"); w.callbacks.onClose();
  assert.equal(b(w,first),"Stone"); assert.equal(block(w,2096,1001,2076),"Air"); assert.equal(b(w,second),"Air");
  const other = createWorld(); other.setVariation("christmas_parkour"); other.addPlayer("p1","P1"); other.callbacks.onPlayerJoin("p1");
  other.setPosition("p1",[2095,1002,2076]); other.setVariation("default"); other.advance(40_000);
  assert.equal(other.state.blockWrites.length,0);
});

test("round preparation retries failed clears, and aborted countdowns do not produce points or platforms", () => {
  const w = setup(2); w.state.failClearFor.add("p1"); start(w);
  assert.match(panel(w,"p1"),/Starts in/); assert.equal(score(w,"p1"),0);
  assert.equal(w.state.blockWrites.length,0);
  w.state.failClearFor.clear(); w.advance(999); assert.match(panel(w,"p1"),/Starts in/);
  w.advance(1); assert.match(panel(w,"p1"),/Players left: 2/);
  const waiting = setup(2); waiting.removePlayer("p2"); waiting.advance(60_000);
  assert.equal(score(waiting,"p1"),0); assert.equal(waiting.state.blockWrites.length,0);
  assert.match(panel(waiting,"p1"),/Waiting for 2 players/);
});

test("progress credits queued in lobby storage are recovered once on rejoin", () => {
  const w = setup(); start(w); approach(w); w.state.failPlayerDbFor.add("p1");
  stand(w,"p1",...first); stand(w,"p1",...second); assert.equal(score(w,"p1"),0);
  assert.match(w.lobbyDb("cp.pendingScores"),/"db-p1":2/);
  w.removePlayer("p1"); w.state.failPlayerDbFor.clear();
  w.addPlayer("p1","Player1"); w.callbacks.onPlayerJoin("p1");
  assert.equal(score(w,"p1"),12); // two bonus points and last-place points
  w.callbacks.onPlayerJoin("p1"); assert.equal(score(w,"p1"),12);
  assert.equal(w.state.gamemodes.get("p1"),"spectator");
  stand(w,"p1",...first); assert.equal(score(w,"p1"),12);
});

test("failed cleanup prevents a new round until owned blocks are removed", () => {
  const w = setup(2); start(w); approach(w);
  w.state.failedBlockWrites.add(first.join(",")); w.setPosition("p1",[0,996,0]); w.advance(1);
  assert.equal(b(w,first),"Red Wool"); w.advance(30_000); assert.match(panel(w,"p2"),/Starts in/);
  w.state.failedBlockWrites.clear(); w.advance(1); assert.equal(b(w,first),"Air");
  assert.match(panel(w,"p2"),/Players left: 2/);
});

test("a late spectator or a player outside the course cannot generate platforms", () => {
  const w = setup(2); start(w); w.addPlayer("late","Late"); w.callbacks.onPlayerJoin("late");
  w.setPosition("late",[2095,1002,2076]); w.setPosition("p1",[2095,1002,2200]);
  w.state.failPositionReadsFor.add("p2"); w.advance(250); assert.equal(w.state.blockWrites.length,0);
  w.state.failPositionReadsFor.clear(); w.setPosition("p1",[2095,1002,2076]); w.advance(250);
  assert.ok(w.state.blockWrites.length > 0);
});

const arrowKey = id => id + ":christmas-parkour-last-platform";
const arrow = (w,id) => w.state.arrows.get(arrowKey(id));
test("all players including fall spectators and late arrivals track the furthest existing platform", () => {
  const w = setup(3); start(w); assert.equal(arrow(w,"p1"),undefined); approach(w);
  for (const id of ["p1","p2","p3"]) assert.deepEqual(arrow(w,id).pos,[2108,1001,2076]);
  w.setPosition("p2",[2100,996,2076]); w.advance(1);
  assert.equal(w.state.gamemodes.get("p2"),"spectator");
  assert.deepEqual(w.state.players.get("p2").pos,[2075.5,1002,2072.5]);
  assert.deepEqual(arrow(w,"p2").pos,[2108,1001,2076]);
  w.addPlayer("late","Late"); w.callbacks.onPlayerJoin("late");
  assert.equal(w.state.gamemodes.get("late"),"spectator"); assert.deepEqual(arrow(w,"late").pos,[2108,1001,2076]);
  stand(w,"p1",...fourth); w.advance(250);
  for (const id of ["p1","p2","p3","late"]) assert.deepEqual(arrow(w,id).pos,[2112.5,1002,2077.5]);
  w.setPosition("p1",[2075.5,1002,2072.5]); w.advance(13_000);
  for (const id of ["p1","p2","p3","late"]) assert.deepEqual(arrow(w,id).pos,[2108,1001,2076]);
  w.advance(250); assert.deepEqual(arrow(w,"p2").pos,[2104.5,1002,2077]);
  w.advance(1500); for (const id of ["p1","p2","p3","late"]) assert.equal(arrow(w,id),undefined);
});

test("arrow ignores partial builds, changed blocks and unloaded platforms, and updates after retry", () => {
  const w = setup(); start(w); w.state.failedBlockWrites.add("2108,1000,2075"); approach(w);
  assert.deepEqual(arrow(w,"p1").pos,[2104.5,1002,2077]);
  w.state.failedBlockWrites.clear(); w.advance(1); w.advance(1250); assert.deepEqual(arrow(w,"p1").pos,[2108,1001,2076]);
  w.state.blocks.set(fourth.join(","),"Stone"); w.advance(1); assert.deepEqual(arrow(w,"p1").pos,[2104.5,1002,2077]);
  w.state.unloadedNpcPositions.add(third.join(",")); w.advance(1);
  assert.deepEqual(arrow(w,"p1").pos,[2100.5,1003,2078.5]);
  w.state.unloadedNpcPositions.clear(); w.advance(1); assert.deepEqual(arrow(w,"p1").pos,[2104.5,1002,2077]);
});

test("arrows retry API errors and clear on leave, round end and close", () => {
  const w = setup(3); start(w); w.state.failSetArrowFor.add(arrowKey("p1")); approach(w);
  assert.equal(arrow(w,"p1"),undefined); assert.ok(arrow(w,"p2"));
  w.state.failSetArrowFor.clear(); w.advance(1); assert.ok(arrow(w,"p1"));
  w.state.failClearArrowFor.add(arrowKey("p1")); w.setPosition("p2",[0,996,0]); w.setPosition("p3",[0,996,0]); w.advance(1);
  assert.ok(arrow(w,"p1")); assert.equal(arrow(w,"p2"),undefined); assert.equal(arrow(w,"p3"),undefined);
  w.state.failClearArrowFor.clear(); w.advance(1); assert.equal(arrow(w,"p1"),undefined);
  assert.ok(w.state.logs.some(s => s.includes("set arrow"))); assert.ok(w.state.logs.some(s => s.includes("clear arrow")));
  start(w); approach(w); assert.ok(arrow(w,"p1")); w.removePlayer("p3"); assert.equal(arrow(w,"p3"),undefined);
  w.callbacks.onClose(); assert.equal(arrow(w,"p1"),undefined); assert.equal(arrow(w,"p2"),undefined);
});

test("fallen players are teleported to spawn and enter spectator mode, retrying failures without duplicate placement", () => {
  const w = setup(3); start(w); approach(w);
  w.state.failPlayerPositionFor.add("p2"); w.state.failGamemodeFor.add("p2:spectator");
  w.setPosition("p2",[2100,996,2076]); w.advance(1);
  assert.equal(score(w,"p2"),10); assert.deepEqual(w.state.players.get("p2").pos,[2100,996,2076]);
  assert.equal(w.state.gamemodes.get("p2"),"peacefuladventure"); assert.ok(arrow(w,"p2"));
  w.state.failPlayerPositionFor.clear(); w.state.failGamemodeFor.clear(); w.advance(1000);
  assert.equal(w.state.gamemodes.get("p2"),"spectator"); assert.deepEqual(w.state.players.get("p2").pos,[2075.5,1002,2072.5]);
  w.advance(1000); assert.equal(score(w,"p2"),10); assert.ok(arrow(w,"p2"));
});

test("the lifetime is 4 seconds immediately before the minimum", () => {
  const w = setup(); start(w); w.setPosition("p1",[2183,1002,2076]); w.advance(250);
  const beforeCap = [2183,1001,2076], atCap = [2188,1002,2077];
  assert.equal(b(w,beforeCap),"Red Wool"); assert.equal(b(w,atCap),"Green Wool");
  w.advance(3500); assert.equal(b(w,beforeCap),"Red Wool"); assert.equal(b(w,atCap),"Air");
  w.advance(499); assert.equal(b(w,beforeCap),"Red Wool"); w.advance(1); assert.equal(b(w,beforeCap),"Air");
});

test("the fifth platform stays for 13 seconds from its own creation", () => {
  const w = setup(); start(w); approach(w); stand(w,"p1",...fourth); w.advance(250);
  assert.equal(b(w,fifth),"Red Wool"); w.advance(12_999); assert.equal(b(w,fifth),"Red Wool");
  w.advance(1); assert.equal(b(w,fifth),"Air");
});


test("first platform disappearance eliminates starting-side players together with falls", () => {
  const w = setup(4); start(w); approach(w);
  w.setPosition("p1", [first[0], first[1]+1, first[2]]); // the boundary is safe
  w.setPosition("p2", [first[0]-0.01, first[1]+1, first[2]]);
  w.setPosition("p3", [first[0]+4, first[1]+1, first[2]]);
  w.addPlayer("late","Late"); w.callbacks.onPlayerJoin("late");
  w.advance(14_999); assert.equal(score(w,"p2"),0); assert.equal(score(w,"p4"),0);
  w.setPosition("p3", [first[0]+4, first[1]-5, first[2]]);
  w.advance(1);
  assert.deepEqual([score(w,"p1"), score(w,"p2"), score(w,"p3"), score(w,"p4"), score(w,"late")], [40,20,20,20,0]);
  assert.match(w.text("p1"), /#2 Player2/); assert.match(w.text("p1"), /#2 Player3/); assert.match(w.text("p1"), /#2 Player4/);
  assert.match(panel(w,"p1"), /Starts in/);
  // The restriction resets for the next round and does not affect waiting.
  start(w); assert.match(panel(w,"p1"), /Players left/); assert.equal(score(w,"p1"),40);
  w.advance(1000); assert.match(panel(w,"p1"), /Players left/);
});

test("first platform cleanup retries before the starting side closes, then remains closed", () => {
  const w = setup(4); start(w); approach(w);
  w.setPosition("p1", [first[0], first[1]+1, first[2]]);
  w.setPosition("p2", [first[0]+4, first[1]+1, first[2]]);
  w.setPosition("p3", [first[0]+4, first[1]+1, first[2]]);
  w.state.failedBlockWrites.add(first.join(","));
  w.advance(15_000); assert.equal(score(w,"p4"),0); assert.equal(b(w,first),"Red Wool");
  w.state.failPositionReadsFor.add("p4"); w.state.failedBlockWrites.clear(); w.advance(1);
  assert.equal(b(w,first),"Air"); assert.equal(score(w,"p4"),0);
  w.state.failPositionReadsFor.clear(); w.advance(1);
  assert.equal(score(w,"p4"),10); assert.equal(w.state.gamemodes.get("p4"),"spectator");
  w.setPosition("p3", [first[0]-1, first[1]+1, first[2]]); w.advance(1);
  assert.equal(score(w,"p3"),20); assert.equal(w.state.gamemodes.get("p4"),"spectator");
});

test("without a generated first platform no starting-side deadline is triggered", () => {
  const w = setup(2); start(w); w.advance(60_000);
  assert.match(panel(w,"p1"), /Players left: 2/); assert.equal(score(w,"p1"),0);
  assert.equal(w.state.blockWrites.length,0);
});
