import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

const ORDERS = [
  ["Dirt", "Dirt", "Dirt"],
  ["Stone", "Stone", "Grass Block"],
  ["Block of Gold", "Block of Diamond"],
  ["Dirt", "Stone", "Block of Gold"],
];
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
function all(w, id) { for (const order of ORDERS) { pack(w, id, order); submit(w, id); } }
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
  submit(w, "p1"); assert.match(w.text("p1"), /Garden basics/);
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

test("wrong gifts are retained, incorrect submissions clamp points at zero, and forged gifts cannot score", () => {
  const w = setup(); start(w);
  pack(w, "p1", ["Dirt"]); submit(w, "p1");
  assert.match(w.text("p1"), /WRONG ORDER/);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Factory points: 0/);
  assert.equal(inv(w, "p1").filter(Boolean).length, 1);
  const gift = slot(w, "p1", x => x.attrs?.customDisplayName === "Christmas Gift");
  gift.attrs.customDescription = "Contains: Dirt x3";
  submit(w, "p1"); assert.doesNotMatch(w.text("p1"), /Garden basics  \+3/);
  use(w, "p1", "Pine Trapdoor");
  inv(w, "p1")[0] = { item: "Red Concrete", amount: 1, attrs: { customDisplayName: "Christmas Gift", customDescription: "Contains: Dirt x3" } };
  submit(w, "p1"); assert.match(w.text("p1"), /packed by you/);
});

test("each player races independently, first finisher starts 60-second timer and results use placement points", () => {
  const w = setup(3); start(w); all(w, "p2");
  assert.equal(w.state.gamemodes.get("p2"), "spectator");
  assert.match(w.text("p1"), /p2 packed every order! 60 seconds/);
  assert.equal(score(w, "p2"), 0);
  all(w, "p1"); assert.equal(w.state.gamemodes.get("p1"), "spectator");
  w.advance(60_000);
  assert.deepEqual([score(w, "p2"), score(w, "p1"), score(w, "p3")], [30, 20, 10]);
  assert.match(w.text("p3"), /#1 p2\s+\+30 points/);
  assert.equal(w.state.gamemodes.get("p2"), "peacefuladventure");
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  assert.ok(w.state.removedEffects.some(([id, name]) => id === "p1" && name === "Factory Order"));
  w.advance(1); assert.equal(score(w, "p1"), 20);
});

test("unfinished players tie after the grace period and late arrivals are spectators with no score", () => {
  const w = setup(3); start(w); join(w, "late");
  assert.equal(w.state.gamemodes.get("late"), "spectator"); use(w, "late", "Dirt"); assert.equal(inv(w, "late").length, 0);
  all(w, "p1"); w.advance(59_999); assert.equal(score(w, "p1"), 0);
  w.advance(1); assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3"), score(w, "late")], [30, 15, 15, 0]);
  assert.equal(w.state.gamemodes.get("late"), "peacefuladventure");
});

test("same timestamp finishes tie and a disconnect pays last place exactly once", () => {
  const w = setup(3); start(w);
  for (const order of ORDERS.slice(0, 3)) { pack(w, "p1", order); submit(w, "p1"); pack(w, "p2", order); submit(w, "p2"); }
  pack(w, "p1", ORDERS[3]); pack(w, "p2", ORDERS[3]);
  slot(w, "p1", x => x.attrs?.customDisplayName === "Christmas Gift"); slot(w, "p2", x => x.attrs?.customDisplayName === "Christmas Gift");
  w.advance(301); w.callbacks.onPlayerClick("p1", false, 1, 2, 3, "Green Concrete Slab", null);
  w.callbacks.onPlayerClick("p2", false, 1, 2, 3, "Green Concrete Slab", null);
  w.removePlayer("p3");
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3")], [25, 25, 10]);
  w.advance(1000); assert.equal(score(w, "p3"), 10);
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

test("countdown cancellation, no-winner cancellation and preparation failures are safe", () => {
  const w = setup(); w.advance(20_000); w.removePlayer("p2"); w.advance(30_000);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Waiting for 2/);
  join(w, "p2"); w.state.failClearFor.add("p2"); w.advance(30_000);
  use(w, "p1", "Dirt", 0); assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  w.state.failClearFor.clear(); w.advance(1000); use(w, "p1", "Dirt");
  assert.equal(inv(w, "p1").filter(Boolean).length, 1);
  w.removePlayer("p1"); w.removePlayer("p2");
  assert.equal(score(w, "p1"), 10); assert.equal(score(w, "p2"), 0);
});

test("a participant who leaves during the race cannot rejoin as an active competitor", () => {
  const w = setup(3); start(w); w.removePlayer("p3"); assert.equal(score(w, "p3"), 10);
  join(w, "p3", "db-p3"); assert.equal(w.state.gamemodes.get("p3"), "spectator");
  use(w, "p3", "Dirt"); assert.equal(inv(w, "p3").length, 0);
  all(w, "p1"); w.advance(60_000);
  assert.deepEqual([score(w, "p1"), score(w, "p2"), score(w, "p3")], [30, 20, 10]);
});

test("a finished player who leaves gets their placement queued if DB is unavailable", () => {
  const w = setup(); start(w); all(w, "p1");
  w.state.unavailablePlayerDbId.add("p1"); w.removePlayer("p1"); w.advance(60_000);
  assert.equal(score(w, "p1"), 0); assert.match(w.lobbyDb("cp.pendingScores"), /db-p1/);
  w.state.unavailablePlayerDbId.delete("p1"); join(w, "p1", "db-p1");
  assert.equal(score(w, "p1"), 20);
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

test("gift tokens are bound to the player and cannot be redeemed twice", () => {
  const w = setup(); start(w); const gift = pack(w, "p1", ORDERS[0]);
  inv(w, "p2")[0] = { item: gift.item, amount: 1, attrs: gift.attrs };
  w.state.selectedSlots.set("p2", 0); use(w, "p2", "Green Concrete Slab");
  assert.match(w.text("p2"), /packed by you/);
  submit(w, "p1");
  inv(w, "p1")[0] = { item: gift.item, amount: 1, attrs: gift.attrs };
  w.state.selectedSlots.set("p1", 0); use(w, "p1", "Green Concrete Slab");
  assert.match(w.text("p1"), /packed by you/);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Factory points: 3/);
});

test("production failures do not grant materials, and order effects are removed on finish", () => {
  const w = setup(); start(w);
  w.state.failGiveFor.add("p1"); use(w, "p1", "Dirt");
  assert.equal(inv(w, "p1").filter(Boolean).length, 0);
  w.state.failGiveFor.clear(); all(w, "p1");
  const effects = w.state.effects.filter(e => e.playerId === "p1" && e.name === "Factory Order");
  assert.ok(effects.length >= 1);
  assert.ok(w.state.removedEffects.some(([id, name]) => id === "p1" && name === "Factory Order"));
  const sounds = w.state.sounds.filter(s => s.id === "p1").map(s => s.name);
  assert.ok(sounds.includes("pickUp") && sounds.includes("chestOpen") && sounds.includes("levelup"));
});
