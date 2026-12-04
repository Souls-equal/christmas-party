import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

const SPAWNS = [[-1967,1005,-1981], [-1989,1005,-1977], [-1955,1005,-1959], [-1967,1005,-1948]];
const RECIPE = ["Green Planks", "Green Carpet", "Pink Ceramic"];
const INPUT_MS = 12_250, OUTPUT_MS = 11_500, MACHINE = 4000;
function join(w, id, db) { w.addPlayer(id, id, db); w.callbacks.onPlayerJoin(id); }
function setup(count = 2) { const w = createWorld(); w.setVariation("gift_factory"); for (let i = 1; i <= count; i++) join(w, "p" + i); return w; }
function start(w) { w.advance(30_000); }
function inv(w, id) { return w.state.inventories.get(id) || []; }
function slot(w, id, name) { const i = inv(w, id).findIndex(x => x?.item === name); assert.ok(i >= 0, "missing " + name); w.state.selectedSlots.set(id, i); return inv(w, id)[i]; }
function click(w, id, pos, block, advance = 301) { w.advance(advance); w.callbacks.onPlayerClick(id, false, ...pos, block, null); }
function source(w, id, name) { click(w, id, [1, 2, 3], name); slot(w, id, name); }
function send(w, id, name) { source(w, id, name); click(w, id, [-1987, 1005, -1980], "Any Belt"); }
function sendAll(w, id, recipe = RECIPE) { for (const name of recipe) send(w, id, name); }
function waitReady(w) { w.advance(INPUT_MS + MACHINE + OUTPUT_MS); }
function submit(w, id, name = "Green Present", pos = [-1965,1005,-1989]) { click(w, id, pos, name); }
function score(w, id) { return w.playerDb(id, "cp.score") || 0; }
function panel(w, id) { return visibleText(w.option(id, "RightInfoText")); }
function meshes(w, name) { return [...w.state.meshes.values()].filter(x => x.type === "BloxdBlock" && (!name || x.opts.blockName === name)); }

test("factory rounds last five minutes after the unchanged countdown", () => {
  const w = setup(); start(w);
  assert.match(panel(w, "p1"), /Time left: 300s/);
  w.advance(180_000); assert.match(panel(w, "p1"), /Time left: 120s/);
  assert.equal(score(w, "p1"), 0);
  w.advance(119_999); assert.match(panel(w, "p1"), /Time left: 1s/);
  w.advance(1); assert.match(panel(w, "p1"), /Starts in: 30s/);
  assert.deepEqual([score(w, "p1"), score(w, "p2")], [15,15]);
});

test("the four specified spawns are used on arrival, round start and late spectator arrival", () => {
  const w = setup(4);
  for (let i = 1; i <= 4; i++) { assert.deepEqual(w.state.players.get("p" + i).pos, SPAWNS[i-1]); w.setPosition("p" + i, [0, 0, 0]); }
  start(w);
  for (let i = 1; i <= 4; i++) assert.deepEqual(w.state.players.get("p" + i).pos, SPAWNS[i-1]);
  join(w, "late"); assert.deepEqual(w.state.players.get("late").pos, SPAWNS[0]);
  assert.equal(w.state.gamemodes.get("late"), "spectator");
  w.setPosition("late", [9000, 1200, 9000]); w.advance(1000);
  assert.deepEqual(w.state.players.get("late").pos, [9000, 1200, 9000]);
  assert.equal(w.state.blockWrites.length, 0);
});

test("materials have separate moving meshes along each segment, before the 4-second machine", () => {
  const w = setup(); start(w); send(w, "p1", RECIPE[0]);
  let m = meshes(w, RECIPE[0])[0]; assert.deepEqual(m.pos, [-1986.5,1005.5,-1979.5]);
  w.advance(500); assert.deepEqual(m.pos, [-1986.5,1005.5,-1977.5]);
  w.advance(500); assert.deepEqual(m.pos, [-1986.5,1005.5,-1975.5]);
  w.advance(2000); assert.deepEqual(m.pos, [-1978.5,1005.5,-1975.5]);
  w.advance(2750); assert.deepEqual(m.pos, [-1978.5,1005.5,-1964.5]);
  w.advance(2500); assert.deepEqual(m.pos, [-1988.5,1005.5,-1964.5]);
  w.advance(1500); assert.deepEqual(m.pos, [-1988.5,1005.5,-1958.5]);
  w.advance(2499); assert.equal(meshes(w, RECIPE[0]).length, 1);
  w.advance(1); assert.equal(meshes(w, RECIPE[0]).length, 0);
  w.advance(5000); assert.equal(meshes(w, "Green Present").length, 0); // incomplete batch
  send(w, "p1", RECIPE[1]); send(w, "p1", RECIPE[2]);
  assert.equal(meshes(w, RECIPE[1]).length, 1); assert.equal(meshes(w, RECIPE[2]).length, 1);
  w.advance(INPUT_MS + MACHINE - 1); assert.equal(meshes(w, "Green Present").length, 0);
  w.advance(1); m = meshes(w, "Green Present")[0]; assert.deepEqual(m.pos, [-1965.5,1005.225,-1958.5]);
});

test("gift mesh traverses the second conveyor and only then can be delivered", () => {
  const w = setup(); start(w); sendAll(w, "p1");
  w.advance(INPUT_MS + MACHINE); const m = meshes(w, "Green Present")[0];
  submit(w, "p1", "Red Present", [-1954,1013,-1980]); assert.match(w.text("p1"), /No gift has reached/);
  // Recover elapsed click delay, then check every corner in order.
  w.advance(1750 - 301); assert.deepEqual(m.pos, [-1958.5,1005.225,-1958.5]);
  w.advance(2000); assert.deepEqual(m.pos, [-1958.5,1005.225,-1966.5]);
  w.advance(2000); assert.deepEqual(m.pos, [-1966.5,1005.225,-1966.5]);
  w.advance(1750); assert.deepEqual(m.pos, [-1966.5,1005.225,-1973.5]);
  w.advance(2000); assert.deepEqual(m.pos, [-1958.5,1005.225,-1973.5]);
  w.advance(1999); assert.equal(meshes(w, "Green Present").length, 1);
  w.advance(1); assert.equal(meshes(w, "Green Present").length, 0);
  assert.match(panel(w, "p1"), /Ready to deliver: 1/);
  submit(w, "p1", "Blue Present"); assert.match(panel(w, "p1"), /Factory points: 3.*Packed: 1/);
  assert.match(w.text("p1"), /NEW ORDER.*#2/);
  submit(w, "p1"); assert.match(panel(w, "p1"), /Factory points: 3.*Packed: 1/);
});

test("a delayed tick catches up both paths while no item can score at or past deadline", () => {
  const w = setup(); start(w); sendAll(w, "p1");
  w.advance(INPUT_MS + MACHINE + OUTPUT_MS + 5000);
  assert.equal(meshes(w).length, 0); assert.match(panel(w, "p1"), /Ready to deliver: 1/);
  submit(w, "p1"); assert.match(panel(w, "p1"), /Factory points: 3/);
  sendAll(w, "p1"); w.state.now += 300_000;
  submit(w, "p1", "Red Present", [-1965,1005,-1989], 0);
  assert.deepEqual([score(w, "p1"), score(w, "p2")], [20, 10]);
  assert.equal(meshes(w).length, 0);
});

test("each order requires exactly one box, ribbon and toy from the configured lists", () => {
  const w = setup(); start(w);
  assert.match(panel(w, "p1"), /Box: +Green Gift Box.*Ribbon: +Green Ribbon.*Toy: +Pink Toy/s);
  for (let i = 0; i < 5; i++) {
    sendAll(w, "p1"); waitReady(w); submit(w, "p1");
  }
  assert.match(panel(w, "p1"), /Factory points: 15.*Packed: 5/);
  assert.match(w.text("p1"), /NEW ORDER.*#6/);
  assert.equal((panel(w, "p1").match(/ORDER #/g) || []).length, 1);
  assert.match(panel(w, "p2"), /Factory points: 0.*Packed: 0/);
});

test("players share the conveyors but batches, scores, and delivery queues are private", () => {
  const w = setup(3); start(w);
  sendAll(w, "p1"); sendAll(w, "p2", ["Red Planks", "Blue Carpet", "Block of Gold"]);
  assert.equal(meshes(w).length, 6); waitReady(w);
  assert.equal(meshes(w).length, 0);
  submit(w, "p3"); assert.match(w.text("p3"), /No gift has reached/);
  submit(w, "p1"); submit(w, "p2");
  assert.match(panel(w, "p1"), /Factory points: 3/); assert.match(panel(w, "p2"), /Factory points: 0/);
  assert.match(w.text("p2"), /WRONG ORDER/);
});

test("wrong recipes cost a point, clamp at zero, and consume only the player's ready gift", () => {
  const w = setup(); start(w); sendAll(w, "p1"); waitReady(w); submit(w, "p1");
  sendAll(w, "p1", ["Red Planks", "Green Carpet", "Pink Ceramic"]); waitReady(w); submit(w, "p1");
  assert.match(panel(w, "p1"), /Factory points: 2/);
  submit(w, "p1"); assert.match(panel(w, "p1"), /Factory points: 2/);
  for (let i = 0; i < 3; i++) { sendAll(w, "p1", ["Red Planks", "Green Carpet", "Pink Ceramic"]); waitReady(w); submit(w, "p1"); }
  assert.match(panel(w, "p1"), /Factory points: 0/);
});

test("only the first belt coordinates accept deposits, including turns and metadata", () => {
  const w = setup(); start(w); source(w, "p1", "Green Planks");
  click(w, "p1", [-1987,1004,-1980], "Any Belt"); assert.equal(meshes(w).length, 0);
  click(w, "p1", [-1986,1005,-1979], "Any Belt"); assert.equal(meshes(w).length, 0);
  click(w, "p1", [-1985,1005,-1976], "Green Planks|meta"); assert.equal(meshes(w, "Green Planks").length, 1);
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
});

test("only the four Present block names inside the supplied inclusive zone validate", () => {
  const w = setup(); start(w); sendAll(w, "p1"); waitReady(w);
  submit(w, "p1", "Green Present", [-1966,1005,-1989]);
  submit(w, "p1", "Stone", [-1965,1005,-1989]);
  submit(w, "p1", "Green Present", [-1965,1014,-1989]);
  submit(w, "p1", "Green Present", [-1965,1005,-1979]);
  assert.match(panel(w, "p1"), /Ready to deliver: 1/);
  submit(w, "p1", "Yellow Present|meta", [-1954,1013,-1980]);
  assert.match(panel(w, "p1"), /Factory points: 3/);
});

test("sources provide the specified materials anywhere, with carry cap and no terrain writes", () => {
  const w = setup(); start(w);
  const names = ["Green Planks","Red Planks","Yellow Planks","Blue Planks","Green Carpet","Red Carpet","Yellow Carpet","Blue Carpet","Pink Ceramic","Red Ceramic","Yellow Ceramic","Blue Ceramic","Green Ceramic","Block of Moonstone","Block of Gold","Block of Diamond","Ancient Maple Log","Bowling Alley Floor","Crystal Block","Ice Bricks"];
  for (const name of names) { source(w, "p1", name); assert.equal(slot(w, "p1", name).amount, 1); }
  for (let i = 0; i < 4; i++) source(w, "p2", "Green Planks");
  assert.equal(slot(w, "p2", "Green Planks").amount, 3); assert.equal(w.state.blockWrites.length, 0);
});

test("each batch accepts only one of each category while allowing new work after machine output", () => {
  const w = setup(); start(w); send(w, "p1", "Green Planks"); source(w, "p1", "Red Planks");
  click(w, "p1", [-1987,1005,-1979], "Belt"); assert.equal(slot(w, "p1", "Red Planks").amount, 1);
  send(w, "p1", "Green Carpet"); send(w, "p1", "Pink Ceramic");
  w.advance(INPUT_MS + MACHINE); slot(w, "p1", "Red Planks");
  click(w, "p1", [-1987,1005,-1980], "Belt"); assert.equal(meshes(w, "Red Planks").length, 1);
  assert.equal(meshes(w, "Green Present").length, 1);
});

test("mesh and inventory failures never consume materials or create phantom batches", () => {
  const w = setup(); start(w); source(w, "p1", "Green Planks");
  w.state.failMeshAt = w.state.meshCreateCount + 1; click(w, "p1", [-1987,1005,-1980], "Belt");
  assert.equal(slot(w, "p1", "Green Planks").amount, 1); assert.equal(meshes(w).length, 0);
  w.state.failMeshPosition = true; click(w, "p1", [-1987,1005,-1980], "Belt");
  assert.equal(slot(w, "p1", "Green Planks").amount, 1); assert.equal(meshes(w).length, 0);
  w.state.failMeshPosition = false; w.state.failSlotWritesFor.add("p1"); click(w, "p1", [-1987,1005,-1980], "Belt");
  assert.equal(slot(w, "p1", "Green Planks").amount, 1); assert.equal(meshes(w).length, 0);
  w.state.failSlotWritesFor.clear(); click(w, "p1", [-1987,1005,-1980], "Belt");
  assert.equal(meshes(w, "Green Planks").length, 1);
});

test("gift mesh creation failures retry without skipping its journey or losing recipe", () => {
  const w = setup(); start(w); sendAll(w, "p1");
  w.state.failMeshAt = w.state.meshCreateCount + 1; w.advance(INPUT_MS + MACHINE);
  assert.equal(meshes(w).length, 0); assert.match(panel(w, "p1"), /Ready to deliver: 0/);
  w.advance(999); assert.equal(meshes(w).length, 0);
  w.advance(1); assert.deepEqual(meshes(w, "Green Present")[0].pos, [-1965.5,1005.225,-1958.5]);
  w.advance(OUTPUT_MS); submit(w, "p1"); assert.match(panel(w, "p1"), /Factory points: 3/);
});

test("mesh cleanup retries on failure and runs on reset, departure, end and close", () => {
  const w = setup(3); start(w); send(w, "p1", "Green Planks"); send(w, "p2", "Green Planks");
  w.state.failMeshDelete = true; w.callbacks.onPlayerChat("p1", "!reset"); assert.equal(meshes(w).length, 2);
  w.state.failMeshDelete = false; w.advance(50); assert.equal(meshes(w).length, 1);
  w.removePlayer("p2"); assert.equal(meshes(w).length, 0);
  send(w, "p1", "Green Planks"); w.callbacks.onClose(); assert.equal(meshes(w).length, 0);
  send(w, "p1", "Green Planks"); w.advance(300_000); assert.equal(meshes(w).length, 0);
});

test("source and alt callbacks are deduplicated; target fallback and entity clicks are handled", () => {
  const w = setup(); start(w); w.state.targets = new Map([["p1", { position: [1,2,3] }]]); w.state.blocks.set("1,2,3", "Green Planks");
  w.callbacks.onPlayerClick("p1", false, 1,2,3, "Air", "entity"); assert.equal(inv(w, "p1").length, 0);
  const fire = () => { w.callbacks.onPlayerAttemptAltAction("p1", 0,0,0,"Air",null); w.callbacks.onPlayerClick("p1",true,0,0,0,"Air",null); w.callbacks.onPlayerAltAction("p1",0,0,0,"Air",null); };
  fire(); for (let i = 0; i < 25; i++) { w.advance(100); fire(); }
  assert.equal(slot(w, "p1", "Green Planks").amount, 1);
  w.callbacks.onPlayerClickUp("p1"); w.advance(301); fire(); assert.equal(slot(w, "p1", "Green Planks").amount, 2);
});

test("native spectators, late players and failed mode reads cannot interact", () => {
  const w = setup(); start(w); join(w, "late"); source(w, "p1", "Green Planks");
  w.state.gamemodes.set("p1", "spectator"); click(w, "p1", [-1987,1005,-1980], "Belt"); assert.equal(meshes(w).length, 0);
  click(w, "late", [1,2,3], "Green Planks"); assert.equal(inv(w, "late").filter(Boolean).length, 0);
  w.state.gamemodes.set("p1", "peacefuladventure"); w.state.failGamemodeReadsFor.add("p1");
  click(w, "p1", [-1987,1005,-1980], "Belt"); assert.equal(meshes(w).length, 0);
  w.state.failGamemodeReadsFor.clear(); click(w, "p1", [-1987,1005,-1980], "Belt"); assert.equal(meshes(w).length, 1);
});

test("score ranking, ties, departure and late joiners follow shared round rules", () => {
  const w = setup(4); start(w); const deadline = w.state.now + 300_000; join(w, "late");
  sendAll(w, "p1"); sendAll(w, "p2"); waitReady(w); submit(w, "p1"); submit(w, "p2");
  w.advance(deadline - w.state.now);
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3"), score(w, "p4"), score(w, "late")], [35,35,15,15,0]);
  assert.equal(w.state.gamemodes.get("late"), "peacefuladventure");
  w.advance(1); assert.equal(score(w, "p1"), 35);
  const other = setup(3); start(other); other.removePlayer("p3"); assert.equal(score(other, "p3"), 10);
  join(other, "p3", "db-p3"); assert.equal(other.state.gamemodes.get("p3"), "spectator");
});

test("countdown, inventory preparation, reset and other variations remain isolated", () => {
  const w = setup(1); w.advance(60_000); join(w, "p2"); w.state.failClearFor.add("p2"); start(w);
  assert.match(panel(w, "p1"), /Starts in/); assert.equal(meshes(w).length, 0);
  w.state.failClearFor.clear(); w.advance(1000); send(w, "p1", "Green Planks");
  assert.equal(w.callbacks.onPlayerChat("p1", "!box"), false); assert.match(w.text("p1"), /Green Gift Box/);
  assert.equal(w.callbacks.onPlayerChat("p1", "!reset"), false); assert.equal(meshes(w).length, 0);
  assert.equal(w.callbacks.onPlayerChat("p1", "hello"), undefined);
  const out = createWorld(); out.setVariation("christmas_parkour"); join(out, "p1");
  click(out, "p1", [1,2,3], "Green Planks"); assert.equal(inv(out, "p1").length, 0);
  assert.equal(out.callbacks.onPlayerChat("p1", "!box"), undefined);
});

test("each player's multiple queued gifts are delivered in arrival order", () => {
  const w = setup(); start(w);
  sendAll(w, "p1", ["Red Planks", "Green Carpet", "Pink Ceramic"]);
  w.advance(INPUT_MS + MACHINE); assert.equal(meshes(w, "Red Present").length, 1);
  sendAll(w, "p1"); waitReady(w);
  assert.match(panel(w, "p1"), /Ready to deliver: 2/);
  submit(w, "p1"); assert.match(w.text("p1"), /WRONG ORDER/); assert.match(panel(w, "p1"), /Factory points: 0/);
  submit(w, "p1"); assert.match(panel(w, "p1"), /Factory points: 3.*Packed: 1/);
});

test("bin discards only held materials and handles failed inventory writes", () => {
  const w = setup(); start(w); source(w, "p1", "Green Planks");
  w.state.failSlotWritesFor.add("p1"); assert.equal(w.callbacks.onPlayerChat("p1", "!bin"), false);
  assert.equal(slot(w, "p1", "Green Planks").amount, 1);
  w.state.failSlotWritesFor.clear(); w.callbacks.onPlayerChat("p1", "!bin");
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  inv(w, "p1")[0] = { item: "Other", amount: 1 }; w.state.selectedSlots.set("p1", 0);
  w.callbacks.onPlayerChat("p1", "!bin"); assert.equal(inv(w, "p1")[0].item, "Other");
});

test("random recipes cover configured materials and always contain exactly one of each category", () => {
  const w = setup(); start(w);
  for (let i = 0; i < 25; i++) {
    w.state.random = (i * 0.173) % 1;
    w.callbacks.onPlayerChat("p1", "!reset");
    const rich = w.option("p1", "RightInfoText");
    const begin = rich.findIndex(x => x.str?.includes("ORDER #"));
    const end = rich.findIndex(x => x.str?.includes("ON THE BELT"));
    const names = rich.slice(begin, end).filter(x => x.icon).map(x => x.icon);
    assert.equal((panel(w, "p1").match(/ORDER #/g) || []).length, 1);
    assert.equal(names.length, 3);
    assert.ok(["Green Planks","Red Planks","Yellow Planks","Blue Planks"].includes(names[0]));
    assert.ok(["Green Carpet","Red Carpet","Yellow Carpet","Blue Carpet"].includes(names[1]));
    assert.ok(["Pink Ceramic","Red Ceramic","Yellow Ceramic","Blue Ceramic","Green Ceramic","Block of Moonstone","Block of Gold","Block of Diamond","Ancient Maple Log","Bowling Alley Floor","Crystal Block","Ice Bricks"].includes(names[2]));
  }
});

test("clicking delivery after the scheduled arrival works even before the next tick", () => {
  const w = setup(); start(w); sendAll(w, "p1");
  w.state.now += INPUT_MS + MACHINE + OUTPUT_MS;
  w.callbacks.onPlayerClick("p1", false, -1965,1005,-1989,"Green Present",null);
  assert.match(panel(w, "p1"), /Factory points: 3.*Packed: 1/);
  assert.equal(meshes(w).length, 0);
});

test("empty or unloaded coordinates cannot launch materials on the belt", () => {
  const w = setup(); start(w); source(w, "p1", "Green Planks");
  click(w, "p1", [-1987,1005,-1980], "Air");
  click(w, "p1", [-1987,1005,-1980], "Unloaded");
  assert.equal(meshes(w).length, 0); assert.equal(slot(w, "p1", "Green Planks").amount, 1);
});

test("Block of Diamond can be requested, transported as a toy and delivered for points", () => {
  const w = setup();
  w.state.randomSequence = [0, 0, 0.55];
  start(w);
  assert.match(panel(w, "p1"), /ORDER #1.*Box: +Green Gift Box.*Ribbon: +Green Ribbon.*Toy: +Diamond Toy/s);
  sendAll(w, "p1", ["Green Planks", "Green Carpet", "Block of Diamond"]);
  assert.equal(meshes(w, "Block of Diamond").length, 1);
  waitReady(w); submit(w, "p1");
  assert.match(panel(w, "p1"), /Factory points: 3.*Packed: 1/);
});

test("inventory items have themed names while preserving every original material identity", () => {
  const w = setup(); start(w);
  const items = {
    "Green Planks": "Green Gift Box", "Red Planks": "Red Gift Box", "Yellow Planks": "Yellow Gift Box", "Blue Planks": "Blue Gift Box",
    "Green Carpet": "Green Ribbon", "Red Carpet": "Red Ribbon", "Yellow Carpet": "Yellow Ribbon", "Blue Carpet": "Blue Ribbon",
    "Pink Ceramic": "Pink Toy", "Red Ceramic": "Red Toy", "Yellow Ceramic": "Yellow Toy", "Blue Ceramic": "Blue Toy", "Green Ceramic": "Green Toy",
    "Block of Moonstone": "Moonstone Toy", "Block of Gold": "Gold Toy", "Block of Diamond": "Diamond Toy", "Ancient Maple Log": "Ancient Maple Toy",
    "Bowling Alley Floor": "Bowling Toy", "Crystal Block": "Crystal Toy", "Ice Bricks": "Ice Toy",
  };
  for (const [raw, display] of Object.entries(items)) {
    source(w, "p1", raw);
    assert.equal(slot(w, "p1", raw).attrs.customDisplayName, display);
  }
  // Stacked renamed materials still decrement correctly and retain their name.
  source(w, "p2", "Green Planks"); source(w, "p2", "Green Planks");
  click(w, "p2", [-1987,1005,-1980], "Belt");
  assert.equal(slot(w, "p2", "Green Planks").amount, 1);
  assert.equal(slot(w, "p2", "Green Planks").attrs.customDisplayName, "Green Gift Box");
  assert.equal(meshes(w, "Green Planks").length, 1);
});

test("sidebar shows one color-styled order with untinted native icons and tracks deposited materials", () => {
  const w = setup(); start(w);
  const rich = w.option("p1", "RightInfoText");
  for (const [raw, display, color] of [
    ["Green Planks", "Green Gift Box", "#79E49C"],
    ["Green Carpet", "Green Ribbon", "#79E49C"],
    ["Pink Ceramic", "Pink Toy", "#FF9AD2"],
  ]) {
    assert.ok(rich.some(x => x.icon === raw && !x.style));
    assert.ok(rich.some(x => x.str?.trim() === display && x.style?.color === color));
  }
  assert.equal((panel(w, "p1").match(/ORDER #/g) || []).length, 1);
  send(w, "p1", "Green Planks");
  const updated = w.option("p1", "RightInfoText");
  assert.equal(updated.filter(x => x.icon === "Green Planks").length, 2); // order + belt
  assert.match(panel(w, "p1"), /ON THE BELT.*Box: +Green Gift Box/s);
});

test("only the shown order scores; a new order appears after success and is independent per player", () => {
  const w = setup(); start(w);
  const before = w.state.messages.length;
  w.callbacks.onPlayerChat("p1", "!orders");
  assert.equal(w.state.messages.slice(before).filter(([id, msg]) => id === "p1" && visibleText(msg).includes("ORDER ")).length, 1);
  sendAll(w, "p1", ["Red Planks", "Red Carpet", "Pink Ceramic"]); waitReady(w); submit(w, "p1");
  assert.match(panel(w, "p1"), /Factory points: 0/);
  assert.match(panel(w, "p1"), /ORDER #1.*Green Gift Box.*Green Ribbon/s);
  sendAll(w, "p1"); waitReady(w);
  w.state.randomSequence = [0.26, 0.26, 0.55]; submit(w, "p1");
  assert.match(panel(w, "p1"), /ORDER #2.*Red Gift Box.*Red Ribbon.*Diamond Toy/s);
  assert.match(panel(w, "p2"), /ORDER #1.*Green Gift Box.*Green Ribbon.*Pink Toy/s);
  assert.match(w.text("p1"), /NEW ORDER.*Red Gift Box \/ Red Ribbon \/ Diamond Toy/);
});

const inputArrow = (w, id) => w.state.arrows.get(id + ":gift-factory-input");
const deliveryArrow = (w, id) => w.state.arrows.get(id + ":gift-factory-delivery");

test("each material starts where it was deposited and follows the remaining path at four blocks per second", () => {
  for (const [point, expected] of [
    [[-1987,1005,-1978], [-1986.5,1005.5,-1975.5]], // first segment, turns after 0.5s
    [[-1983,1005,-1976], [-1980.5,1005.5,-1975.5]],
    [[-1979,1005,-1970], [-1978.5,1005.5,-1967.5]],
    [[-1984,1005,-1965], [-1985.5,1005.5,-1964.5]],
    [[-1989,1005,-1962], [-1988.5,1005.5,-1959.5]],
    [[-1984,1005,-1959], [-1981.5,1005.5,-1958.5]],
  ]) {
    const w = setup(); start(w); source(w, "p1", "Green Planks");
    click(w, "p1", point, "Belt");
    const m = meshes(w, "Green Planks")[0]; assert.deepEqual(m.pos, point.map(n => n + 0.5));
    w.advance(500); assert.deepEqual(m.pos, expected);
  }
});

test("the machine waits for the slowest material's actual arrival and then exactly four seconds", () => {
  const w = setup(); start(w); send(w, "p1", "Green Planks"); const slowStart = w.state.now;
  source(w, "p1", "Green Carpet"); click(w, "p1", [-1984,1005,-1959], "Belt");
  source(w, "p1", "Pink Ceramic"); click(w, "p1", [-1979,1005,-1959], "Belt");
  assert.deepEqual(meshes(w, "Pink Ceramic")[0].pos, [-1978.5,1005.5,-1958.5]);
  w.advance(1); assert.equal(meshes(w, "Pink Ceramic").length, 0);
  w.advance(slowStart + INPUT_MS - w.state.now);
  assert.equal(meshes(w, "Green Planks").length, 0);
  assert.equal(meshes(w, "Green Present").length, 0);
  w.advance(MACHINE - 1); assert.equal(meshes(w, "Green Present").length, 0);
  w.advance(1); assert.equal(meshes(w, "Green Present").length, 1);
  w.advance(OUTPUT_MS); submit(w, "p1"); assert.match(panel(w, "p1"), /Factory points: 3/);
});

test("guidance arrows are player-specific, track materials and ready gifts, and can coexist", () => {
  const w = setup(); start(w);
  source(w, "p1", "Green Planks"); source(w, "p1", "Green Carpet");
  assert.equal(inputArrow(w, "p1"), undefined);
  source(w, "p1", "Pink Ceramic");
  assert.deepEqual(inputArrow(w, "p1").pos, [-1986.5,1005.5,-1979.5]);
  assert.equal(inputArrow(w, "p2"), undefined);
  for (const name of RECIPE) {
    slot(w, "p1", name); click(w, "p1", [-1987,1005,-1980], "Belt");
    if (name !== "Pink Ceramic") assert.ok(inputArrow(w, "p1"));
  }
  assert.equal(inputArrow(w, "p1"), undefined);
  assert.equal(deliveryArrow(w, "p1"), undefined);
  waitReady(w);
  assert.deepEqual(deliveryArrow(w, "p1").pos, [-1958.5,1005.5,-1983.5]);
  assert.equal(deliveryArrow(w, "p2"), undefined);
  for (const name of RECIPE) source(w, "p1", name);
  assert.ok(inputArrow(w, "p1")); assert.ok(deliveryArrow(w, "p1"));
  submit(w, "p1");
  assert.equal(deliveryArrow(w, "p1"), undefined); assert.ok(inputArrow(w, "p1"));
  w.callbacks.onPlayerChat("p1", "!reset");
  assert.equal(inputArrow(w, "p1"), undefined); assert.equal(deliveryArrow(w, "p1"), undefined);
});

test("arrows clear for native spectators, departure, round end and world close", () => {
  for (const ending of ["spectator", "leave", "finish", "close"]) {
    const w = setup(3); start(w); for (const name of RECIPE) source(w, "p1", name);
    assert.ok(inputArrow(w, "p1"));
    if (ending === "spectator") { w.state.gamemodes.set("p1", "spectator"); w.advance(1000); }
    if (ending === "leave") w.removePlayer("p1");
    if (ending === "finish") w.advance(300_000);
    if (ending === "close") w.callbacks.onClose();
    assert.equal(inputArrow(w, "p1"), undefined, ending);
    assert.equal(deliveryArrow(w, "p1"), undefined, ending);
  }
});

test("arrow and inventory API errors are logged, contained and retried", () => {
  const w = setup(); start(w); source(w, "p1", "Green Planks"); source(w, "p1", "Green Carpet");
  w.state.failSetArrowFor.add("p1:gift-factory-input"); source(w, "p1", "Pink Ceramic");
  assert.equal(inputArrow(w, "p1"), undefined); assert.ok(w.state.logs.some(s => s.includes("arrow gift-factory-input")));
  w.state.failSetArrowFor.clear(); w.advance(1000); assert.ok(inputArrow(w, "p1"));
  w.state.failInventoryReadsFor.add("p1"); w.advance(1000); assert.equal(inputArrow(w, "p1"), undefined);
  w.state.failInventoryReadsFor.clear(); w.advance(1000); assert.ok(inputArrow(w, "p1"));
  w.state.failClearArrowFor.add("p1:gift-factory-input"); w.callbacks.onPlayerChat("p1", "!reset");
  assert.ok(inputArrow(w, "p1"));
  w.state.failClearArrowFor.clear(); w.advance(1000); assert.equal(inputArrow(w, "p1"), undefined);
});

test("a ready-gift arrow remains until the last queued delivery and is removed on exit", () => {
  const w = setup(3); start(w); sendAll(w, "p1"); w.advance(INPUT_MS + MACHINE);
  sendAll(w, "p1"); waitReady(w);
  assert.match(panel(w, "p1"), /Ready to deliver: 2/); assert.ok(deliveryArrow(w, "p1"));
  submit(w, "p1"); assert.match(panel(w, "p1"), /Ready to deliver: 1/); assert.ok(deliveryArrow(w, "p1"));
  w.removePlayer("p1"); assert.equal(deliveryArrow(w, "p1"), undefined);
});

test("an arrival late in the conveyor reaches the machine sooner without moving earlier pieces", () => {
  const w = setup(); start(w);
  source(w, "p1", "Green Planks"); click(w, "p1", [-1984,1005,-1959], "Belt"); const t = w.state.now;
  const m = meshes(w, "Green Planks")[0]; w.advance(1249);
  assert.ok(Math.abs(m.pos[0] - (-1978.504)) < 1e-7);
  w.advance(1); assert.equal(meshes(w, "Green Planks").length, 0);
  assert.equal(w.state.now - t, 1250);
});

const sourceArrow = (w, id, kind) => w.state.arrows.get(id + ":gift-factory-source-" + kind);
test("material source arrows point to each exact toy station from the map", () => {
  const toys = [
    ["Pink Ceramic", [-1974,1006,-1995]], ["Red Ceramic", [-1970,1006,-1995]],
    ["Yellow Ceramic", [-1983,1009,-1995]], ["Blue Ceramic", [-1984,1011,-1995]],
    ["Block of Moonstone", [-1984,1005,-1995]], ["Block of Gold", [-1984,1007,-1995]],
    ["Block of Diamond", [-1988,1008,-1971]], ["Ancient Maple Log", [-1958,1010,-1941]],
    ["Bowling Alley Floor", [-1958,1008,-1941]], ["Crystal Block", [-1972,1008,-1975]],
    ["Ice Bricks", [-1958,1006,-1941]], ["Green Ceramic", [-1978,1008,-1981]],
  ];
  for (let i = 0; i < toys.length; i++) {
    const w = setup(); w.state.randomSequence = [0, 0, (i + 0.1) / toys.length]; start(w);
    assert.ok(w.option("p1", "RightInfoText").some(entry => entry.icon === toys[i][0]), toys[i][0]);
    assert.deepEqual(sourceArrow(w, "p1", "box").pos, [-1985,1006,-1945]);
    assert.deepEqual(sourceArrow(w, "p1", "ribbon").pos, [-1963,1006,-1954]);
    assert.deepEqual(sourceArrow(w, "p1", "toy").pos, toys[i][1], toys[i][0]);
    assert.match(sourceArrow(w, "p1", "toy").text, /^Collect /);
    assert.equal(sourceArrow(w, "late", "toy"), undefined);
  }
});

test("box arrows point to the correctly coloured Planks for every order", () => {
  const boxes = [
    ["Green Planks", [-1985,1006,-1945]], ["Red Planks", [-1982,1006,-1945]],
    ["Yellow Planks", [-1979,1006,-1945]], ["Blue Planks", [-1977,1006,-1945]],
  ];
  for (let i = 0; i < boxes.length; i++) {
    const w = setup(); w.state.randomSequence = [(i + 0.1) / boxes.length, 0, 0]; start(w);
    assert.ok(w.option("p1", "RightInfoText").some(entry => entry.icon === boxes[i][0]));
    assert.deepEqual(sourceArrow(w, "p1", "box").pos, boxes[i][1]);
    source(w, "p1", boxes[i][0]); assert.equal(sourceArrow(w, "p1", "box"), undefined);
  }
});

test("source arrows guide only missing order items, are private, and coexist with existing arrows", () => {
  const w = setup(); start(w);
  assert.ok(sourceArrow(w, "p1", "box")); assert.ok(sourceArrow(w, "p2", "box"));
  source(w, "p1", "Red Planks"); assert.ok(sourceArrow(w, "p1", "box")); // wrong colour
  source(w, "p1", "Green Planks"); assert.equal(sourceArrow(w, "p1", "box"), undefined);
  assert.ok(sourceArrow(w, "p2", "box"));
  source(w, "p1", "Green Carpet"); assert.equal(sourceArrow(w, "p1", "ribbon"), undefined);
  source(w, "p1", "Pink Ceramic"); assert.equal(sourceArrow(w, "p1", "toy"), undefined);
  assert.ok(inputArrow(w, "p1"));
  for (const name of RECIPE) { slot(w, "p1", name); click(w, "p1", [-1987,1005,-1980], "Belt"); }
  assert.equal(sourceArrow(w, "p1", "box"), undefined);
  w.advance(INPUT_MS + MACHINE);
  assert.equal(sourceArrow(w, "p1", "box"), undefined); // matching gift is in transit
  w.advance(OUTPUT_MS); assert.ok(deliveryArrow(w, "p1"));
  assert.equal(sourceArrow(w, "p1", "toy"), undefined); // ready, not collected twice
  w.state.randomSequence = [0.5, 0.75, 0.99]; submit(w, "p1");
  assert.equal(sourceArrow(w, "p1", "box").text, "Collect Yellow Gift Box");
  assert.deepEqual(sourceArrow(w, "p1", "box").pos, [-1979,1006,-1945]);
  assert.equal(sourceArrow(w, "p1", "ribbon").text, "Collect Blue Ribbon");
  assert.deepEqual(sourceArrow(w, "p1", "toy").pos, [-1978,1008,-1981]);
  assert.equal(sourceArrow(w, "p1", "toy").text, "Collect Green Toy");
  assert.match(panel(w, "p2"), /ORDER #1.*Green Gift Box.*Pink Toy/s);
});

test("iron blocks no longer give factory materials and Ancient Maple Log works as a toy", () => {
  const w = setup(); w.state.randomSequence = [0, 0, 0.6]; start(w);
  assert.match(panel(w, "p1"), /Toy: +Ancient Maple Toy/);
  click(w, "p1", [1,2,3], "Block of Iron"); assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  sendAll(w, "p1", ["Green Planks", "Green Carpet", "Ancient Maple Log"]);
  assert.equal(meshes(w, "Ancient Maple Log").length, 1);
  waitReady(w); submit(w, "p1"); assert.match(panel(w, "p1"), /Factory points: 3/);
});

test("material station arrows are removed on spectator mode, reset, departure and round end", () => {
  for (const ending of ["spectator", "reset", "leave", "finish", "close"]) {
    const w = setup(3); start(w); assert.ok(sourceArrow(w, "p1", "toy"));
    if (ending === "spectator") { w.state.gamemodes.set("p1", "spectator"); w.advance(1000); }
    if (ending === "reset") {
      w.callbacks.onPlayerChat("p1", "!reset"); // reset immediately generates a fresh order
      assert.ok(sourceArrow(w, "p1", "toy"));
      w.setVariation("default"); w.callbacks.onClose();
    }
    if (ending === "leave") w.removePlayer("p1");
    if (ending === "finish") w.advance(300_000);
    if (ending === "close") w.callbacks.onClose();
    for (const kind of ["box", "ribbon", "toy"]) assert.equal(sourceArrow(w, "p1", kind), undefined, ending + ": " + kind);
  }
});

test("Green Ceramic completes an order through both conveyors", () => {
  const w = setup(); w.state.randomSequence = [0, 0, 0.99]; start(w);
  sendAll(w, "p1", ["Green Planks", "Green Carpet", "Green Ceramic"]);
  assert.equal(meshes(w, "Green Ceramic").length, 1);
  waitReady(w); submit(w, "p1"); assert.match(panel(w, "p1"), /Factory points: 3/);
});

test("source arrows retry API failures and track discarded or externally changed inventory", () => {
  const w = setup(); const key = "p1:gift-factory-source-toy";
  w.state.failSetArrowFor.add(key); start(w);
  assert.equal(sourceArrow(w, "p1", "toy"), undefined);
  assert.ok(w.state.logs.some(s => s.includes("arrow gift-factory-source-toy")));
  w.state.failSetArrowFor.clear(); w.advance(1000); assert.ok(sourceArrow(w, "p1", "toy"));
  w.state.failClearArrowFor.add(key); source(w, "p1", "Pink Ceramic");
  assert.ok(sourceArrow(w, "p1", "toy"));
  w.state.failClearArrowFor.clear(); w.advance(1000); assert.equal(sourceArrow(w, "p1", "toy"), undefined);
  w.callbacks.onPlayerChat("p1", "!bin"); assert.ok(sourceArrow(w, "p1", "toy"));
  w.state.failInventoryReadsFor.add("p1"); w.advance(1000); assert.equal(sourceArrow(w, "p1", "toy"), undefined);
  w.state.failInventoryReadsFor.clear(); w.advance(1000); assert.ok(sourceArrow(w, "p1", "toy"));
  source(w, "p1", "Pink Ceramic"); w.state.inventories.set("p1", []); w.advance(1000);
  assert.ok(sourceArrow(w, "p1", "toy"));
  w.state.randomSequence = [0, 0, 0.99]; w.callbacks.onPlayerChat("p1", "!reset");
  assert.deepEqual(sourceArrow(w, "p1", "toy").pos, [-1978,1008,-1981]);
});


test("factory nametags follow deliveries, penalties and reset without showing global score", () => {
  const w = setup(); start(w);
  const subtitle = () => visibleText(w.state.entitySettings.get("p2:p1:nameTagInfo").subtitle);
  assert.equal(subtitle(), "Factory points: 0");
  join(w, "late"); assert.equal(visibleText(w.state.entitySettings.get("late:p1:nameTagInfo").subtitle), "Factory points: 0");
  assert.equal(w.state.entitySettings.has("p1:late:nameTagInfo"), false);
  sendAll(w, "p1"); waitReady(w); submit(w, "p1"); assert.equal(subtitle(), "Factory points: 3");
  sendAll(w, "p1", ["Red Planks", "Green Carpet", "Pink Ceramic"]); waitReady(w); submit(w, "p1");
  assert.equal(subtitle(), "Factory points: 2");
  assert.equal(w.callbacks.onPlayerChat("p1", "!reset"), false); assert.equal(subtitle(), "Factory points: 0");
  w.advance(300_000); assert.equal(w.state.entitySettings.get("p2:p1:nameTagInfo"), null);
  assert.ok(score(w, "p1") > 0);
});

test("factory departure, close and external nametag changes are respected", () => {
  const w = setup(3); start(w);
  const external = { content: [{str:"Changed"}], subtitle: [{str:"Elsewhere"}] };
  w.state.entitySettings.set("p2:p1:nameTagInfo", external);
  w.removePlayer("p1"); assert.equal(w.state.entitySettings.get("p2:p1:nameTagInfo"), external);
  assert.equal(w.state.entitySettings.get("p3:p1:nameTagInfo"), null);
  w.callbacks.onClose(); assert.equal(w.state.entitySettings.get("p3:p2:nameTagInfo"), null);
});
