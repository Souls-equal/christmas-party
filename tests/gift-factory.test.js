import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

function join(w, id, db) { w.addPlayer(id, id, db); w.callbacks.onPlayerJoin(id); }
function setup(count = 2) {
  const w = createWorld(); w.setVariation("gift_factory");
  for (let i = 1; i <= count; i++) join(w, "p" + i);
  return w;
}
function start(w) { w.advance(30_000); }
function inv(w, id) { return w.state.inventories.get(id) || []; }
function slot(w, id, predicate) {
  const index = inv(w, id).findIndex(x => x && predicate(x));
  assert.ok(index >= 0, "item not found for " + id + ": " + JSON.stringify(inv(w, id)));
  w.state.selectedSlots.set(id, index); return inv(w, id)[index];
}
function use(w, id, block, elapsed = 301) { w.advance(elapsed); w.callbacks.onPlayerClick(id, false, 1, 2, 3, block, null); }
function materials(w, id, names) {
  for (const name of names) {
    use(w, id, name);
    slot(w, id, x => x.item === name);
    use(w, id, "Red Concrete");
  }
}
function pack(w, id, names) {
  materials(w, id, names); use(w, id, "Red Concrete Slab"); w.advance(3000);
  return slot(w, id, x => x.attrs?.customDisplayName === "Christmas Gift");
}
function submit(w, id) { slot(w, id, x => x.attrs?.customDisplayName === "Christmas Gift"); use(w, id, "Green Concrete Slab"); }
function deliver(w, id, names = ["Dirt"]) { pack(w, id, names); submit(w, id); }
function score(w, id) { return w.playerDb(id, "cp.score") || 0; }

test("factory waits for two, starts after 30 seconds, and does not set coordinates or edit blocks", () => {
  const w = setup(1); const original = w.state.players.get("p1").pos.slice();
  use(w, "p1", "Dirt"); assert.equal(inv(w, "p1").length, 0);
  w.advance(60_000); join(w, "p2"); w.advance(29_999);
  use(w, "p1", "Dirt", 0); assert.equal(inv(w, "p1").length, 0);
  w.advance(1); use(w, "p1", "Dirt"); assert.equal(inv(w, "p1")[0].amount, 1);
  assert.deepEqual(w.state.players.get("p1").pos, original);
  assert.equal(w.state.blockWrites.length, 0);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /GIFT FACTORY/);
  assert.ok(w.state.effects.some(e => e.name === "Factory Order" && e.playerId === "p1"));
  assert.equal(w.callbacks.onPlayerDamagingOtherPlayer("p1", "p2", 5, "Stick", "Body", "db-p1", {}), 0);
  assert.equal(w.callbacks.onPlayerDropItem("p1", 0, 0, 0, "Dirt"), "preventDrop");
});

test("production caps each material, deposits one item, bins a stack and never places blocks", () => {
  const w = setup(); start(w);
  for (let i = 0; i < 5; i++) use(w, "p1", "Dirt");
  assert.equal(slot(w, "p1", x => x.item === "Dirt").amount, 3);
  use(w, "p1", "Red Concrete|meta|rot2");
  assert.equal(slot(w, "p1", x => x.item === "Dirt").amount, 2);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Box: Dirt x1/);
  use(w, "p1", "Pine Trapdoor|meta|rot1");
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  assert.equal(w.state.blockWrites.length, 0);
});

test("packaging snapshots a player's box and preserves new deposits during processing", () => {
  const w = setup(); start(w); materials(w, "p1", ["Dirt", "Dirt", "Dirt"]);
  use(w, "p1", "Red Concrete Slab"); materials(w, "p1", ["Stone"]); w.advance(3000);
  const gift = slot(w, "p1", x => x.attrs?.customDisplayName === "Christmas Gift");
  assert.match(gift.attrs.customDescription, /Dirt x3/);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Box: Stone x1/);
  submit(w, "p1"); assert.match(w.text("p1"), /WRONG ORDER/);
  assert.doesNotMatch(visibleText(w.option("p2", "RightInfoText")), /Box: Stone x1/);
});

test("machine failure is retried without losing the snapshot or granting false completion", () => {
  const w = setup(); start(w); materials(w, "p1", ["Dirt", "Dirt", "Dirt"]);
  use(w, "p1", "Red Concrete Slab"); w.state.fullInventories.add("p1"); w.advance(3000);
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  assert.match(w.text("p1"), /Make room/);
  w.state.fullInventories.delete("p1"); w.advance(999);
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  w.advance(1); assert.match(slot(w, "p1", x => x.attrs?.customDisplayName === "Christmas Gift").attrs.customDescription, /Dirt x3/);
});

test("clicks, hold and mobile callbacks are deduplicated, then rearmed on release", () => {
  const w = setup(); start(w);
  const fire = () => { w.callbacks.onPlayerAttemptAltAction("p1", 1, 2, 3, "Dirt", null); w.callbacks.onPlayerClick("p1", true, 1, 2, 3, "Dirt", null); w.callbacks.onPlayerAltAction("p1", 1, 2, 3, "Dirt", null); };
  fire(); for (let i = 0; i < 25; i++) { w.advance(100); fire(); }
  assert.equal(slot(w, "p1", x => x.item === "Dirt").amount, 1);
  w.callbacks.onPlayerClickUp("p1", false); w.advance(301); fire();
  assert.equal(slot(w, "p1", x => x.item === "Dirt").amount, 2);
  assert.equal(w.callbacks.onPlayerAttemptAltAction("p1", 1, 2, 3, "Stone", null), "preventAction");
});

test("failed slot changes do not deposit items or hand in gifts", () => {
  const w = setup(); start(w); use(w, "p1", "Dirt"); slot(w, "p1", x => x.item === "Dirt");
  w.state.failSlotWritesFor.add("p1"); use(w, "p1", "Red Concrete");
  assert.equal(inv(w, "p1")[0].amount, 1);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Box: nothing/);
  w.state.failSlotWritesFor.clear(); use(w, "p1", "Red Concrete");
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Box: Dirt x1/);
});

test("factory chat/reset and game routing are scoped to the factory variation", () => {
  const w = setup(); start(w); materials(w, "p1", ["Dirt"]);
  assert.equal(w.callbacks.onPlayerChat("p1", "!box"), false); assert.match(w.text("p1"), /BOX.*Dirt x1/);
  assert.equal(w.callbacks.onPlayerChat("p1", "hello"), undefined);
  assert.equal(w.callbacks.onPlayerChat("p1", "!reset"), false);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Box: nothing/);
  const outside = createWorld(); outside.setVariation("christmas_parkour"); join(outside, "p1");
  outside.callbacks.onPlayerClick("p1", false, 1, 2, 3, "Dirt", null);
  assert.equal(outside.callbacks.onPlayerChat("p1", "!box"), undefined);
  assert.equal(inv(outside, "p1").length, 0);
});

test("countdown cancellation, departure and preparation failures are safe", () => {
  const w = setup(); w.advance(20_000); w.removePlayer("p2"); w.advance(30_000);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Waiting for 2/);
  join(w, "p2"); w.state.failClearFor.add("p2"); w.advance(30_000);
  use(w, "p1", "Dirt", 0); assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  w.state.failClearFor.clear(); w.advance(1000); use(w, "p1", "Dirt");
  assert.equal(inv(w, "p1").filter(Boolean).length, 1);
  w.removePlayer("p1"); w.removePlayer("p2");
  assert.equal(score(w, "p1"), 10); assert.equal(score(w, "p2"), 20);
});

test("press fallback uses targeted block but ignores entity clicks and other variations", () => {
  const w = setup(); start(w);
  w.state.targets = new Map([["p1", { position: [1, 2, 3] }]]);
  w.state.blocks.set("1,2,3", "Dirt");
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "entity");
  assert.equal(inv(w, "p1").length, 0);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", null);
  assert.equal(slot(w, "p1", x => x.item === "Dirt").amount, 1);
});

test("production failures do not grant materials, and order effects are removed on finish", () => {
  const w = setup(); start(w);
  w.state.failGiveFor.add("p1"); use(w, "p1", "Dirt");
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  w.state.failGiveFor.clear(); deliver(w, "p1"); w.advance(180_000);
  const effects = w.state.effects.filter(e => e.playerId === "p1" && e.name === "Factory Order");
  assert.ok(effects.length >= 1);
  assert.ok(w.state.removedEffects.some(([id, name]) => id === "p1" && name === "Factory Order"));
  const sounds = w.state.sounds.filter(s => s.id === "p1").map(s => s.name);
  assert.ok(sounds.includes("pickUp") && sounds.includes("chestOpen") && sounds.includes("levelup"));
});

test("orders are independent, bounded, and replaced endlessly after successful deliveries", () => {
  const w = setup();
  // Deterministic different orders: p1 gets Dirt x1, p2 gets a different order.
  w.state.randomSequence = [...Array(12).fill(0), ...Array(30).fill(0.99)]; start(w);
  const one = visibleText(w.option("p1", "RightInfoText")), two = visibleText(w.option("p2", "RightInfoText"));
  assert.match(one, /1\. Dirt x1/); assert.notEqual(one, two);
  for (const line of two.split("\n").filter(x => /^\d\. /.test(x))) {
    const amounts = [...line.matchAll(/x(\d+)/g)].map(x => Number(x[1]));
    assert.ok(amounts.length >= 1 && amounts.length <= 3);
    assert.ok(amounts.every(n => n >= 1 && n <= 3));
    assert.ok(amounts.reduce((a, b) => a + b, 0) <= 5);
  }
  w.state.randomSequence = []; w.state.random = 0;
  for (let i = 0; i < 5; i++) deliver(w, "p1");
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Factory points: 15.*Packed: 5/);
  assert.match(w.text("p1"), /NEW ORDER.*#8/);
  assert.equal((visibleText(w.option("p1", "RightInfoText")).match(/\n\d\. /g) || []).length, 3);
  assert.equal(visibleText(w.option("p2", "RightInfoText")).split("Time left:")[0], two.split("Time left:")[0]);
});

test("wrong gifts and non-gifts are consumed, wrong score clamps to zero, and forgeries do not score", () => {
  const w = setup(); start(w);
  deliver(w, "p1");
  pack(w, "p1", ["Stone"]); submit(w, "p1");
  assert.match(w.text("p1"), /WRONG ORDER/);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Factory points: 2/);
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  for (let i = 0; i < 3; i++) { pack(w, "p1", ["Stone"]); submit(w, "p1"); }
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Factory points: 0/);
  use(w, "p1", "Dirt"); slot(w, "p1", x => x.item === "Dirt"); use(w, "p1", "Green Concrete Slab");
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  inv(w, "p1")[0] = { item: "Red Concrete", amount: 1, attrs: { customDisplayName: "Christmas Gift", customDescription: "Contains: Dirt x1" } };
  submit(w, "p1"); assert.match(w.text("p1"), /only your packed gifts can score/);
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Factory points: 0/);
});

test("three-minute round ranks by factory points, tied scores split placements, late spectators excluded", () => {
  const w = setup(4); start(w); const deadline = w.state.now + 180_000;
  join(w, "late"); use(w, "late", "Dirt"); assert.equal(inv(w, "late").length, 0);
  deliver(w, "p1"); deliver(w, "p1"); deliver(w, "p2"); deliver(w, "p3");
  assert.equal(score(w, "p1"), 0);
  w.advance(deadline - w.state.now - 1); assert.equal(score(w, "p1"), 0);
  w.advance(1);
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3"), score(w, "p4"), score(w, "late")], [40, 25, 25, 10, 0]);
  assert.match(w.text("p1"), /#1 p1\s+\+40 points/);
  assert.equal(w.state.gamemodes.get("late"), "peacefuladventure");
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  assert.ok(w.state.removedEffects.some(([id, name]) => id === "p1" && name === "Factory Order"));
  w.advance(1); assert.equal(score(w, "p1"), 40);
});

test("zero-score players tie at deadline, including if nobody completes an order", () => {
  const w = setup(3); start(w); w.advance(180_000);
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3")], [20, 20, 20]);
});

test("a submission at the deadline is too late even before the next tick", () => {
  const w = setup(); start(w); const deadline = w.state.now + 180_000;
  pack(w, "p1", ["Dirt"]); w.state.now = deadline;
  w.callbacks.onPlayerClick("p1", false, 1, 2, 3, "Green Concrete Slab", null);
  assert.doesNotMatch(w.text("p1"), /ORDER FILLED/);
  assert.deepEqual([score(w, "p1"), score(w, "p2")], [15, 15]);
});

test("departures eliminate once and rejoiners spectate until the next round", () => {
  const w = setup(3); start(w); w.removePlayer("p3"); assert.equal(score(w, "p3"), 10);
  join(w, "p3", "db-p3"); assert.equal(w.state.gamemodes.get("p3"), "spectator");
  use(w, "p3", "Dirt"); assert.equal(inv(w, "p3").length, 0);
  deliver(w, "p1"); w.advance(180_000);
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3")], [30, 20, 10]);
});

test("failed delivery writes leave the gift and points untouched", () => {
  const w = setup(); start(w); pack(w, "p1", ["Dirt"]);
  w.state.failSlotWritesFor.add("p1"); submit(w, "p1");
  assert.equal(inv(w, "p1").filter(Boolean).length, 1);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Factory points: 0/);
  w.state.failSlotWritesFor.clear(); submit(w, "p1");
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Factory points: 3/);
});

test("gift tokens are player-bound, single-use and cannot be forged by changing description", () => {
  const w = setup(); start(w); const gift = pack(w, "p1", ["Stone"]);
  gift.attrs.customDescription = "Contains: Dirt x1";
  inv(w, "p2")[0] = { item: gift.item, amount: 1, attrs: gift.attrs };
  w.state.selectedSlots.set("p2", 0); use(w, "p2", "Green Concrete Slab");
  assert.match(w.text("p2"), /only your packed gifts can score/);
  submit(w, "p1"); assert.match(w.text("p1"), /WRONG ORDER/);
  inv(w, "p1")[0] = { item: gift.item, amount: 1, attrs: gift.attrs };
  w.state.selectedSlots.set("p1", 0); use(w, "p1", "Green Concrete Slab");
  assert.match(w.text("p1"), /only your packed gifts can score/);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Factory points: 0/);
});

test("native spectators and failed mode reads cannot interact even with active role", () => {
  const w = setup(); start(w); w.state.gamemodes.set("p1", "spectator");
  use(w, "p1", "Dirt"); assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  w.state.gamemodes.set("p1", "peacefuladventure"); w.state.failGamemodeReadsFor.add("p1");
  use(w, "p1", "Dirt"); assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  w.state.failGamemodeReadsFor.clear(); use(w, "p1", "Dirt"); assert.equal(inv(w, "p1")[0].amount, 1);
});

test("orders remain bounded across varied random rolls and reset is private", () => {
  const w = setup(); w.state.random = 0.37; start(w);
  for (let j = 0; j < 25; j++) {
    const panel = visibleText(w.option("p1", "RightInfoText"));
    const lines = panel.split("\n").filter(x => /^\d\. /.test(x));
    assert.equal(lines.length, 3);
    for (const line of lines) {
      const amounts = [...line.matchAll(/x(\d+)/g)].map(x => Number(x[1]));
      assert.ok(amounts.length >= 1 && amounts.length <= 3);
      assert.ok(amounts.every(n => n >= 1 && n <= 3));
      assert.ok(amounts.reduce((a, b) => a + b, 0) <= 5);
    }
    w.state.random = (j * 0.173) % 1;
    w.callbacks.onPlayerChat("p1", "!reset");
  }
  assert.match(visibleText(w.option("p2", "RightInfoText")), /Factory points: 0.*Packed: 0/);
});

test("machine jobs finishing at or after the deadline do not create gifts", () => {
  const w = setup(); start(w); const deadline = w.state.now + 180_000;
  materials(w, "p1", ["Dirt"]); w.state.now = deadline - 3000;
  w.callbacks.onPlayerClick("p1", false, 1, 2, 3, "Red Concrete Slab", null);
  w.advance(3000);
  assert.doesNotMatch(w.text("p1"), /PACKED/);
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
});

test("a departure after the deadline is ranked by earned score instead of as an early leaver", () => {
  const w = setup(3); start(w); const deadline = w.state.now + 180_000;
  deliver(w, "p1"); w.state.now = deadline; w.removePlayer("p1");
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3")], [30, 15, 15]);
});
