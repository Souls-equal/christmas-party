import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

function setup(count = 2) {
  const w = createWorld(); w.setVariation("present_panic");
  for (let i = 1; i <= count; i++) { w.addPlayer("p" + i, "Player " + i, undefined, [10*i,100,0]); w.callbacks.onPlayerJoin("p" + i); }
  return w;
}
function start(w) { w.advance(30_000); w.advance(10_000); }
function gift(w, id) { return (w.state.inventories.get(id) || [])[0]?.item; }
function hit(w, a, b, cause = "Melee") { return w.callbacks.onPlayerDamagingOtherPlayer(a, b, 20, "Red Present", "Body", null, { cause }); }
function panel(w, id) { return visibleText(w.option(id, "RightInfoText")); }
function points(w, id) { return w.playerDb(id, "cp.score") || 0; }

test("waiting, survival adventure, configured spawn and one selected gift with particles", () => {
  const w = setup(1); assert.deepEqual(w.state.players.get("p1").pos, [2026.5,1001,-1978.5]);
  assert.equal(w.state.gamemodes.get("p1"), "survivaladventure"); w.advance(60_000);
  assert.match(panel(w, "p1"), /Waiting for 2/);
  w.addPlayer("p2", "Bob"); w.callbacks.onPlayerJoin("p2"); w.advance(29_999); assert.equal(gift(w, "p1"), undefined);
  w.advance(1); assert.match(panel(w, "p1"), /Move! Gift in: 10s/);
  assert.equal(gift(w, "p1"), undefined); w.advance(10_000); assert.equal(gift(w, "p1"), "Red Present"); assert.equal(gift(w, "p2"), undefined);
  assert.equal(w.state.selectedSlots.get("p1"), 0); assert.equal(w.state.gamemodes.get("p2"), "survivaladventure");
  assert.equal(w.state.particles.at(-1).texture, "glint");
  assert.match(panel(w, "p1"), /YOU HAVE THE GIFT.*20s/s);
  assert.deepEqual(w.state.players.get("p1").pos, [2026.5,1001,-1978.5]);
});

test("melee passes gift without damage, maintains the fuse and ignores unrelated hits", () => {
  const w = setup(3); start(w); w.advance(5000);
  assert.equal(hit(w, "p3", "p2"), 0); assert.equal(hit(w, "p1", "p2", "Projectile"), 0); assert.equal(gift(w, "p1"), "Red Present");
  assert.equal(hit(w, "p1", "p2"), 0); assert.equal(gift(w, "p1"), undefined); assert.equal(gift(w, "p2"), "Red Present");
  assert.equal(hit(w, "p2", "p1"), 0); assert.equal(gift(w, "p2"), "Red Present");
  w.advance(14_999); assert.equal(points(w, "p2"), 0); assert.match(panel(w, "p1"), /1s/);
  w.advance(1); assert.equal(points(w, "p2"), 10); assert.equal(w.state.gamemodes.get("p2"), "spectator");
  assert.equal(gift(w, "p2"), undefined); assert.equal(gift(w, "p1"), "Red Present");
  assert.equal(w.state.particles.filter(p => p.texture === "square_particle").length, 4); assert.match(panel(w, "p1"), /20s/);
  w.advance(20_000); assert.deepEqual([points(w,"p1"), points(w,"p2"), points(w,"p3")], [20,10,30]);
  assert.equal(w.state.gamemodes.get("p2"), "survivaladventure"); assert.match(w.text("p3"), /wins!/);
});

test("late spectators cannot receive or pass the gift, inventory cannot be moved or dropped", () => {
  const w = setup(2); start(w); w.addPlayer("late", "Late"); w.callbacks.onPlayerJoin("late");
  assert.equal(w.state.gamemodes.get("late"), "spectator"); w.advance(1000);
  assert.equal(hit(w, "p1", "late"), 0); assert.equal(gift(w, "p1"), "Red Present");
  assert.equal(w.callbacks.onPlayerDropItem("p1", 0,0,0,"Red Present"), "preventDrop");
  assert.equal(w.callbacks.onPlayerSwapInvenSlots("p1",0,1), "preventChange");
  assert.equal(w.callbacks.onPlayerMoveItemIntoIdxs("p1",0,2,0,1), "preventChange");
  assert.equal(w.callbacks.onPlayerMoveItemOutOfInventory("p1","Red Present",1,0,"Chest"), "preventChange");
  w.state.selectedSlots.set("p1", 4); w.advance(50); assert.equal(w.state.selectedSlots.get("p1"), 0);
  w.state.inventories.set("p1", []); w.advance(50); assert.equal(gift(w, "p1"), "Red Present");
});

test("departures transfer or end the round and clean up the gift", () => {
  const w = setup(3); start(w); w.removePlayer("p1");
  assert.equal(points(w, "p1"), 10); assert.equal(gift(w, "p1"), undefined); assert.equal(gift(w, "p2"), "Red Present");
  w.removePlayer("p3"); assert.equal(points(w, "p2"), 30); assert.equal(gift(w, "p2"), undefined);
  assert.match(panel(w, "p2"), /Waiting for 2/);
});

test("failed item writes do not transfer ownership and retry, particle failures are contained", () => {
  const w = setup(2); w.state.failSlotWritesFor.add("p1"); start(w);
  assert.equal(gift(w,"p1"), undefined); w.state.failSlotWritesFor.clear(); w.advance(1000); assert.equal(gift(w,"p1"), "Red Present");
  w.state.failSlotWritesFor.add("p1"); assert.equal(hit(w,"p1","p2"), 0);
  assert.equal(gift(w,"p1"), "Red Present"); assert.equal(gift(w,"p2"), undefined);
  w.state.failSlotWritesFor.clear(); w.state.failParticles = true; w.advance(800);
  assert.equal(hit(w,"p1","p2"), 0); assert.equal(gift(w,"p2"), "Red Present");
  assert.ok(w.state.logs.some(x => x.includes("[Present Panic] particles")));
});

test("a hit at the exact deadline explodes rather than passing the present", () => {
  const w = setup(); start(w); w.state.now += 20_000;
  assert.equal(hit(w,"p1","p2"), 0); assert.equal(points(w,"p1"),10); assert.equal(points(w,"p2"),20);
  assert.equal(gift(w,"p2"),undefined);
});

test("close clears gifts and restores spectator state and options", () => {
  const w = setup(2); start(w); w.addPlayer("late","Late"); w.callbacks.onPlayerJoin("late");
  w.callbacks.onClose(); assert.equal(gift(w,"p1"),undefined); assert.equal(w.state.gamemodes.get("late"),"survivaladventure");
  assert.equal(w.option("p1","canPickUpItems"),true);
});

test("the holder can pass again after cooldown, particles follow the new holder, and fuse is not reset", () => {
  const w = setup(3); start(w); w.setPosition("p1", [1,1002,3]); w.setPosition("p2", [11,1012,13]);
  w.advance(1000); hit(w,"p1","p2"); w.advance(400);
  const emitted = w.state.particles.at(-1); assert.equal(emitted.texture,"glint");
  assert.ok(emitted.pos1[0] > 10 && emitted.pos1[2] > 12);
  hit(w,"p2","p3"); assert.equal(gift(w,"p2"),"Red Present");
  w.advance(350); hit(w,"p2","p3"); assert.equal(gift(w,"p3"),"Red Present");
  w.advance(18_250); assert.equal(points(w,"p3"),10); assert.equal(w.state.gamemodes.get("p3"),"spectator");
});

test("new round starts with clean state and former spectators rejoin", () => {
  const w = setup(2); start(w); w.advance(20_000);
  assert.equal(w.state.gamemodes.get("p1"),"survivaladventure");
  start(w); assert.equal(gift(w,"p1"),"Red Present");
  assert.match(panel(w,"p1"), /20s/); assert.equal(points(w,"p1"),10);
});

test("a failed recipient write keeps the gift with its holder until a successful hit", () => {
  const w = setup(2); start(w); w.advance(1000);
  w.state.failSlotWritesFor.add("p2"); hit(w,"p1","p2");
  assert.equal(gift(w,"p1"),"Red Present"); assert.equal(gift(w,"p2"),undefined);
  w.state.failSlotWritesFor.clear(); hit(w,"p1","p2"); assert.equal(gift(w,"p2"),"Red Present");
});

test("players spawn at round start and move freely for exactly ten seconds before the first fuse", () => {
  const w = setup(3); w.setPosition("p1", [77,150,55]); w.setPosition("p2", [88,150,55]);
  w.advance(30_000);
  for (const id of ["p1", "p2", "p3"]) assert.deepEqual(w.state.players.get(id).pos, [2026.5,1001,-1978.5]);
  assert.match(panel(w,"p1"), /Move! Gift in: 10s/); assert.equal(w.state.particles.length, 0);
  w.setPosition("p1", [2031,1001,-1978]); w.advance(9999);
  assert.deepEqual(w.state.players.get("p1").pos, [2031,1001,-1978]);
  assert.equal(gift(w,"p1"), undefined); assert.match(panel(w,"p1"), /Move! Gift in: 1s/);
  assert.equal(hit(w,"p1","p2"), 0); assert.equal(points(w,"p1"),0);
  w.advance(1); assert.equal(gift(w,"p1"), "Red Present");
  assert.deepEqual(w.state.players.get("p1").pos, [2031,1001,-1978]);
  assert.match(panel(w,"p1"), /Explosion in: 20s/);
  w.advance(19_999); assert.equal(points(w,"p1"),0);
  w.advance(1); assert.equal(points(w,"p1"),10);
  assert.equal(gift(w,"p2"),"Red Present"); assert.match(panel(w,"p2"), /Explosion in: 20s/);
});

test("leaving or joining during the movement phase never releases the gift early", () => {
  const w = setup(3); w.advance(30_000); w.advance(4000);
  w.addPlayer("late", "Late"); w.callbacks.onPlayerJoin("late");
  assert.equal(w.state.gamemodes.get("late"),"spectator");
  assert.deepEqual(w.state.players.get("late").pos,[2026.5,1001,-1978.5]);
  w.removePlayer("p1"); assert.equal(points(w,"p1"), 10);
  assert.equal(gift(w,"p2"),undefined); assert.match(panel(w,"p2"), /Gift in: 6s/);
  w.advance(5999); assert.equal(gift(w,"p2"),undefined); assert.equal(gift(w,"p3"),undefined);
  w.advance(1); assert.equal(gift(w,"p2"),"Red Present"); assert.equal(gift(w,"late"),undefined);
});

test("when too few players remain during movement, the round finishes without a gift", () => {
  const w = setup(2); w.advance(30_000); w.advance(2000); w.removePlayer("p1");
  assert.equal(points(w,"p1"),10); assert.equal(points(w,"p2"),20);
  assert.match(panel(w,"p2"), /Waiting for 2/);
  w.advance(15_000); assert.equal(gift(w,"p2"),undefined); assert.equal(w.state.particles.length,0);
});

test("small sparks follow the holder and explosion emits a single large four-colour burst", () => {
  const w = setup(3); start(w); w.setPosition("p1", [40, 1060, 80]); w.advance(400);
  const sparks = w.state.particles.at(-1);
  assert.equal(sparks.texture, "glint"); assert.equal(sparks.manualEmitCount, 5);
  assert.equal(sparks.minSize, 0.07); assert.equal(sparks.maxSize, 0.14);
  assert.ok(sparks.pos1[0] > 39 && sparks.pos1[2] > 79);
  w.state.particles.length = 0; w.advance(19_600);
  const burst = w.state.particles.filter(p => p.texture === "square_particle");
  assert.equal(burst.length, 4);
  assert.deepEqual(burst.map(p => Array.from(p.colorGradients[0].minColor)), [
    [255,225,20,1], [255,100,0,1], [230,25,10,1], [0,0,0,1],
  ]);
  for (const effect of burst) {
    assert.ok(effect.minSize > sparks.maxSize); assert.equal(effect.maxSize, 1.3);
    assert.equal(effect.manualEmitCount, 20); assert.equal(effect.blendMode, 1);
    assert.ok(effect.pos1[0] > 39 && effect.pos1[2] > 79);
  }
  assert.equal(points(w,"p1"),10); assert.equal(gift(w,"p2"),"Red Present");
  w.advance(400); assert.equal(w.state.particles.filter(p => p.texture === "square_particle").length, 4);
  assert.equal(w.state.blockWrites.length, 0);
});

test("failed explosion particles do not block elimination or awarding the next gift", () => {
  const w = setup(3); start(w); w.state.failParticles = true; w.advance(20_000);
  assert.equal(points(w,"p1"), 10); assert.equal(w.state.gamemodes.get("p1"), "spectator");
  assert.equal(gift(w,"p2"), "Red Present");
  for (const kind of ["sparks custom", "sparks fallback", "explosion custom", "explosion fallback"]) {
    assert.equal(w.state.logs.filter(x => x.includes("[Present Panic] particles " + kind)).length, 1);
  }
});

const marker = (w, id) => w.state.arrows.get(id + ":present-panic-target");
test("private arrows track the bomb carrier and the carrier tracks the nearest active player", () => {
  const w = setup(4); w.advance(30_000);
  assert.equal(w.state.arrows.size, 0); // No bomb during the movement phase.
  w.advance(10_000);
  w.setPosition("p1", [0, 1010, 0]); w.setPosition("p2", [5, 1010, 0]);
  w.setPosition("p3", [0, 1014, 0]); w.setPosition("p4", [0, 1010, 10]); w.advance(250);
  assert.deepEqual(marker(w, "p1").pos, [0, 1014, 0]); // 3D nearest is p3
  assert.equal(marker(w, "p1").text, "Nearest player"); assert.equal(marker(w, "p1").showDistance, false);
  for (const id of ["p2", "p3", "p4"]) {
    assert.deepEqual(marker(w, id).pos, [0,1010,0]); assert.equal(marker(w,id).text, "Explosive present");
  }
  w.setPosition("p2", [1, 1010, 0]); w.setPosition("p1", [0, 1010, 2]); w.advance(250);
  assert.deepEqual(marker(w,"p1").pos,[1,1010,0]);
  assert.deepEqual(marker(w,"p3").pos,[0,1010,2]);
  w.advance(250); assert.equal(hit(w,"p1","p2"),0); // update immediately on pass
  assert.deepEqual(marker(w,"p1").pos,[1,1010,0]);
  assert.equal(marker(w,"p1").text,"Explosive present");
  assert.deepEqual(marker(w,"p2").pos,[0,1010,2]);
  assert.equal(marker(w,"p2").text,"Nearest player");
  assert.deepEqual(marker(w,"p3").pos,[1,1010,0]);
});

test("spectators, dead players and failed mode reads are never nearest targets or arrow recipients", () => {
  const w = setup(4); start(w);
  w.setPosition("p1",[0,1001,0]); w.setPosition("p2",[1,1001,0]); w.setPosition("p3",[2,1001,0]); w.setPosition("p4",[3,1001,0]);
  w.addPlayer("late", "Late"); w.callbacks.onPlayerJoin("late"); w.setPosition("late",[0,1001,0]);
  w.state.gamemodes.set("p2", "spectator"); w.state.players.get("p3").alive = false;
  w.advance(250); assert.deepEqual(marker(w,"p1").pos,[3,1001,0]);
  assert.equal(marker(w,"p2"),undefined); assert.equal(marker(w,"p3"),undefined); assert.equal(marker(w,"late"),undefined);
  w.state.failGamemodeReadsFor.add("p4"); w.advance(250); assert.equal(marker(w,"p1"),undefined);
  w.state.failGamemodeReadsFor.clear(); w.advance(250); assert.deepEqual(marker(w,"p1").pos,[3,1001,0]);
});

test("arrows update on explosion and departures and are cleared at round end and close", () => {
  const w = setup(4); start(w); w.setPosition("p2",[2,1001,0]); w.setPosition("p3",[3,1001,0]);
  w.setPosition("p4",[4,1001,0]); w.advance(20_000);
  assert.equal(marker(w,"p1"),undefined); assert.equal(w.state.gamemodes.get("p1"),"spectator");
  assert.equal(marker(w,"p2").text,"Nearest player"); assert.deepEqual(marker(w,"p2").pos,[3,1001,0]);
  assert.deepEqual(marker(w,"p3").pos,[2,1001,0]);
  w.removePlayer("p3"); assert.equal(marker(w,"p3"),undefined); assert.deepEqual(marker(w,"p2").pos,[4,1001,0]);
  w.removePlayer("p4"); assert.equal(marker(w,"p2"),undefined); assert.equal(w.state.arrows.size,0);
  const v = setup(3); start(v); assert.ok(marker(v,"p1")); v.callbacks.onClose(); assert.equal(v.state.arrows.size,0);
});

test("arrow API and position failures clear stale markers and retry without affecting gameplay", () => {
  const w = setup(3); const key = "p2:present-panic-target";
  w.state.failSetArrowFor.add(key); start(w);
  assert.equal(marker(w,"p2"),undefined); assert.ok(marker(w,"p3"));
  assert.ok(w.state.logs.some(s => s.includes("[Present Panic] set marker")));
  w.state.failSetArrowFor.clear(); w.advance(250); assert.ok(marker(w,"p2"));
  w.state.failPositionReadsFor.add("p1"); w.advance(250);
  for (const id of ["p1","p2","p3"]) assert.equal(marker(w,id),undefined);
  w.state.failPositionReadsFor.clear(); w.advance(250); assert.ok(marker(w,"p2"));
  w.state.failClearArrowFor.add(key); w.advance(20_000);
  assert.ok(marker(w,"p2")); // p2 now has a new target, not removed
  assert.equal(marker(w,"p1"),undefined);
  w.removePlayer("p3"); assert.ok(marker(w,"p2")); // cleanup failed at round end
  w.state.failClearArrowFor.clear(); w.advance(250); assert.equal(marker(w,"p2"),undefined);
  assert.equal(points(w,"p1"),10);
});

test("a failed gift reassignment clears the old bomb marker until the gift can be assigned", () => {
  const w = setup(3); start(w); assert.ok(marker(w,"p3"));
  w.state.failSlotWritesFor.add("p2"); w.advance(20_000);
  assert.equal(gift(w,"p2"),undefined);
  assert.equal(marker(w,"p1"),undefined); assert.equal(marker(w,"p2"),undefined); assert.equal(marker(w,"p3"),undefined);
  w.state.failSlotWritesFor.clear(); w.advance(250);
  assert.equal(gift(w,"p2"),"Red Present"); assert.equal(marker(w,"p2").text,"Nearest player");
  assert.equal(marker(w,"p3").text,"Explosive present");
});

test("five blocks below spawn is the exact fall threshold, and the fallen spectator is rescued", () => {
  const w = setup(3); start(w);
  w.setPosition("p2", [2027, 996.001, -1978]); w.advance(1);
  assert.equal(points(w,"p2"),0); assert.equal(w.state.gamemodes.get("p2"),"survivaladventure");
  w.setPosition("p2", [2027, 996, -1978]); w.advance(1);
  assert.equal(points(w,"p2"),10); assert.equal(w.state.gamemodes.get("p2"),"spectator");
  assert.deepEqual(w.state.players.get("p2").pos,[2026.5,1001,-1978.5]);
  assert.equal(marker(w,"p2"),undefined); assert.match(w.text("p2"),/fell off the map/i);
  assert.equal(gift(w,"p1"),"Red Present"); assert.match(panel(w,"p1"),/20s/);
  w.advance(1); assert.equal(points(w,"p2"),10); // only one elimination
});

test("a falling holder loses the gift; another survivor gets a new fuse and arrows", () => {
  const w = setup(3); start(w); w.advance(5_000);
  w.setPosition("p1", [2026.5, 995, -1978.5]); w.advance(1);
  assert.equal(points(w,"p1"),10); assert.equal(gift(w,"p1"),undefined);
  assert.equal(w.state.gamemodes.get("p1"),"spectator"); assert.equal(marker(w,"p1"),undefined);
  assert.equal(gift(w,"p2"),"Red Present"); assert.match(panel(w,"p2"),/Explosion in: 20s/);
  assert.equal(marker(w,"p2").text,"Nearest player"); assert.equal(marker(w,"p3").text,"Explosive present");
  w.advance(19_999); assert.equal(points(w,"p2"),0);
  w.advance(1); assert.equal(points(w,"p2"),20); assert.equal(points(w,"p3"),30);
});

test("falls in the initial movement phase do not start the gift early; waiting is safe and spectators are ignored", () => {
  const w = setup(4); w.setPosition("p1", [0,900,0]); w.advance(1);
  assert.equal(points(w,"p1"),0); // waiting, not a participant yet
  assert.deepEqual(w.state.players.get("p1").pos, [2026.5,1001,-1978.5]);
  w.advance(29_999); w.addPlayer("late","Late"); w.callbacks.onPlayerJoin("late");
  w.setPosition("late", [0,900,0]); w.setPosition("p1", [0,995,0]); w.advance(1);
  assert.equal(points(w,"p1"),10); assert.equal(points(w,"late"),0);
  assert.equal(gift(w,"p2"),undefined); assert.match(panel(w,"p2"),/Gift in: 10s/);
  assert.deepEqual(w.state.players.get("p1").pos,[2026.5,1001,-1978.5]);
  w.advance(9_998); assert.equal(gift(w,"p2"),undefined); w.advance(1); assert.equal(gift(w,"p2"),"Red Present");
});

test("simultaneous falls tie and cannot award a false winner", () => {
  const w = setup(3); start(w); w.setPosition("p1",[0,995,0]); w.setPosition("p2",[0,995,0]); w.advance(1);
  assert.deepEqual([points(w,"p1"),points(w,"p2"),points(w,"p3")],[15,15,30]);
  assert.match(w.text("p3"),/Player 3 wins!/); assert.equal(w.state.arrows.size,0);
  const t = setup(2); start(t); t.setPosition("p1",[0,996,0]); t.setPosition("p2",[0,996,0]); t.advance(1);
  assert.deepEqual([points(t,"p1"),points(t,"p2")],[15,15]); assert.doesNotMatch(t.text("p1"),/wins!/);
});

test("fall is enforced on a hit even before the next tick and unreadable positions never cause eliminations", () => {
  const w = setup(3); start(w); w.advance(1000);
  w.setPosition("p2",[0,995,0]); w.state.failPositionReadsFor.add("p2");
  w.advance(1); assert.equal(points(w,"p2"),0);
  w.state.failPositionReadsFor.clear(); assert.equal(hit(w,"p1","p2"),0);
  assert.equal(points(w,"p2"),10); assert.equal(gift(w,"p1"),"Red Present"); assert.equal(gift(w,"p2"),undefined);
});

test("failed fall teleport retries after round end and blocks restarting until recovery", () => {
  const w = setup(2); start(w); w.setPosition("p1",[0,995,0]); w.state.failPlayerPositionFor.add("p1"); w.advance(1);
  assert.equal(points(w,"p1"),10); assert.equal(points(w,"p2"),20);
  w.advance(30_000); assert.match(panel(w,"p2"),/Starts in: 0s/); assert.equal(gift(w,"p2"),undefined);
  w.state.failPlayerPositionFor.clear(); w.advance(1);
  assert.deepEqual(w.state.players.get("p1").pos,[2026.5,1001,-1978.5]);
  assert.match(panel(w,"p2"),/Move! Gift in: 10s/); assert.equal(points(w,"p1"),10);
});

test("waiting players falling five blocks are returned without elimination, points or a countdown reset", () => {
  const w = setup(1);
  w.setPosition("p1", [1, 996.001, 2]); w.advance(1);
  assert.deepEqual(w.state.players.get("p1").pos, [1,996.001,2]);
  w.setPosition("p1", [1, 996, 2]); w.state.velocities.set("p1", [1,-10,2]); w.advance(1);
  assert.deepEqual(w.state.players.get("p1").pos, [2026.5,1001,-1978.5]);
  assert.deepEqual(w.state.velocities.get("p1"), [0,0,0]);
  assert.equal(w.state.gamemodes.get("p1"),"survivaladventure"); assert.equal(points(w,"p1"),0);
  assert.doesNotMatch(w.text("p1"), /ELIMINATED|ROUND RESULTS/);
  w.addPlayer("p2", "Player 2"); w.callbacks.onPlayerJoin("p2"); w.advance(10_000);
  w.setPosition("p1",[0,900,0]); w.setPosition("p2",[0,950,0]); w.advance(1);
  assert.deepEqual(w.state.players.get("p1").pos,[2026.5,1001,-1978.5]);
  assert.deepEqual(w.state.players.get("p2").pos,[2026.5,1001,-1978.5]);
  assert.match(panel(w,"p1"),/Starts in: 20s/); assert.equal(points(w,"p2"),0);
  w.advance(19_999); assert.match(panel(w,"p1"),/Move! Gift in: 10s/);
});

test("waiting fall teleport failures retry and prevent starting until the player is rescued", () => {
  const w = setup(2); w.setPosition("p1",[0,995,0]); w.state.failPlayerPositionFor.add("p1");
  w.advance(1); assert.deepEqual(w.state.players.get("p1").pos,[0,995,0]); assert.equal(points(w,"p1"),0);
  w.advance(29_999); assert.match(panel(w,"p2"), /Starts in: 0s/); assert.equal(gift(w,"p1"),undefined);
  assert.equal(w.state.logs.filter(s => s.includes("[Present Panic] fall rescue")).length,1);
  w.state.failPlayerPositionFor.clear(); w.advance(1);
  assert.deepEqual(w.state.players.get("p1").pos,[2026.5,1001,-1978.5]);
  assert.match(panel(w,"p2"),/Move! Gift in: 10s/); assert.equal(points(w,"p1"),0);
});

test("unreadable waiting positions do not cause a reset; another game's falling players are untouched", () => {
  const w = setup(1); w.setPosition("p1",[0,995,0]); w.state.failPositionReadsFor.add("p1"); w.advance(1);
  assert.deepEqual(w.state.players.get("p1").pos,[0,995,0]);
  w.state.failPositionReadsFor.clear(); w.advance(1); assert.deepEqual(w.state.players.get("p1").pos,[2026.5,1001,-1978.5]);
  const other = createWorld(); other.setVariation("christmas_parkour"); other.addPlayer("p1","Player",undefined,[0,995,0]);
  other.callbacks.onPlayerJoin("p1"); other.setPosition("p1",[0,995,0]); other.advance(1); assert.deepEqual(other.state.players.get("p1").pos,[0,995,0]);
});

const speedLevel = (w, id) => w.callbacks.api.getEffectLevel(id, "Speed");
test("Speed follows the gift, lasts only for the remaining fuse, and ends after explosion", () => {
  const w = setup(3); w.advance(30_000); assert.equal(speedLevel(w,"p1"),0);
  w.advance(10_000); assert.equal(speedLevel(w,"p1"),1); assert.equal(speedLevel(w,"p2"),0);
  const initial = w.state.effects.find(e => e.playerId === "p1" && e.name === "Speed");
  assert.equal(initial.duration,20_000); assert.equal(initial.opts.inbuiltLevel,1);
  w.advance(5000); hit(w,"p1","p2");
  assert.equal(speedLevel(w,"p1"),0); assert.equal(speedLevel(w,"p2"),1);
  assert.equal(w.state.effects.filter(e => e.playerId === "p2" && e.name === "Speed").at(-1).duration,15_000);
  w.advance(15_000); assert.equal(speedLevel(w,"p2"),0); assert.equal(speedLevel(w,"p1"),1);
  w.advance(20_000); assert.equal(speedLevel(w,"p1"),0); assert.equal(speedLevel(w,"p3"),0);
});

test("Speed is removed on fall, departure and close, without stripping pre-existing Speed", () => {
  const w = setup(3); w.callbacks.api.applyEffect("p2","Speed",null,{inbuiltLevel:2}); start(w);
  w.advance(1000); hit(w,"p1","p2");
  assert.equal(speedLevel(w,"p1"),0); assert.equal(speedLevel(w,"p2"),2);
  assert.equal(w.state.effects.filter(e => e.playerId === "p2" && e.name === "Speed").length,1);
  w.advance(1000); hit(w,"p2","p3"); assert.equal(speedLevel(w,"p2"),2); assert.equal(speedLevel(w,"p3"),1);
  w.setPosition("p3",[0,995,0]); w.advance(1); assert.equal(speedLevel(w,"p3"),0);
  assert.equal(speedLevel(w,"p1"),1); w.removePlayer("p1"); assert.equal(speedLevel(w,"p1"),0);
  assert.equal(speedLevel(w,"p2"),2);
  const other = setup(2); start(other); other.callbacks.onClose(); assert.equal(speedLevel(other,"p1"),0);
});

test("Speed errors retry without blocking transfers and missing carrier Speed is restored", () => {
  const w = setup(3); w.state.failEffectsFor.add("p1:Speed"); start(w);
  assert.equal(speedLevel(w,"p1"),0); assert.ok(w.state.logs.some(s => s.includes("apply Speed")));
  w.state.failEffectsFor.clear(); w.advance(1000); assert.equal(speedLevel(w,"p1"),1);
  w.callbacks.api.removeEffect("p1","Speed"); w.advance(1000); assert.equal(speedLevel(w,"p1"),1);
  w.state.failRemoveEffectsFor.add("p1:Speed"); hit(w,"p1","p2"); assert.equal(gift(w,"p2"),"Red Present");
  assert.equal(speedLevel(w,"p2"),1); assert.equal(speedLevel(w,"p1"),1);
  w.state.failRemoveEffectsFor.clear(); w.advance(1000); assert.equal(speedLevel(w,"p1"),0);
  assert.equal(speedLevel(w,"p2"),1);
});

test("failed effect reads never overwrite unknown Speed and are retried", () => {
  const w = setup(); w.state.failEffectReadsFor.add("p1:Speed"); start(w);
  assert.equal(w.state.effects.filter(e => e.name === "Speed").length,0);
  w.state.failEffectReadsFor.clear(); w.advance(1000); assert.equal(speedLevel(w,"p1"),1);
});

test("particle calls use documented arguments and fall back to all four native colours when custom systems fail", () => {
  const w = setup(3); w.state.rejectCustomParticles = true; start(w);
  assert.equal(w.state.particles.at(-1).presetId,"redFirecrackerSmall");
  assert.equal(w.state.particleAttempts.filter(a => !a.opts.presetId && a.opts.texture === "glint").length,1);
  w.advance(400); assert.equal(w.state.particleAttempts.filter(a => !a.opts.presetId && a.opts.texture === "glint").length,1);
  w.state.particles.length = 0; w.advance(19_600);
  assert.deepEqual(w.state.particles.filter(p => p.presetId?.endsWith("Large")).map(p => p.presetId), [
    "yellowFirecrackerLarge","orangeFirecrackerLarge","redFirecrackerLarge","blackFirecrackerLarge",
  ]);
  assert.equal(w.state.particleAttempts.filter(a => !a.opts.presetId && a.opts.texture === "square_particle").length,1);
  assert.ok(w.state.particleAttempts.every(a => a.clientPredictedBy === null));
  assert.equal(points(w,"p1"),10); assert.equal(gift(w,"p2"),"Red Present");
  assert.ok(w.state.logs.some(s => s.includes("particles sparks custom: particles failed")));
});

test("custom particle gradients use the documented min and max colours", () => {
  const w = setup(3); start(w); w.advance(20_000);
  const custom = w.state.particleAttempts.filter(a => !a.opts.presetId);
  assert.ok(custom.length >= 5);
  for (const {opts, clientPredictedBy} of custom) {
    assert.equal(clientPredictedBy,null);
    for (const gradient of opts.colorGradients) {
      assert.equal(gradient.minColor.length,4); assert.equal(gradient.maxColor.length,4);
    }
  }
});

test("custom sparks recover after a temporary particle failure and backoff", () => {
  const w = setup(3); w.state.rejectCustomParticles = true; start(w);
  assert.equal(w.state.particles.at(-1).presetId,"redFirecrackerSmall");
  w.state.rejectCustomParticles = false; w.advance(1000);
  assert.equal(w.state.particles.at(-1).presetId,"redFirecrackerSmall");
  w.advance(20_000); w.advance(9_000);
  assert.equal(w.state.particles.at(-1).texture,"glint");
});
