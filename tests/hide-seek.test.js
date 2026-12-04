import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

function setup(count = 3) {
  const world = createWorld();
  world.setVariation("hide_seek");
  for (let i = 1; i <= count; i++) {
    world.addPlayer("p" + i, "Player" + i);
    world.callbacks.onPlayerJoin("p" + i);
  }
  // Les futurs Hiders se sont éloignés pendant l'attente.
  for (let i = 1; i <= count; i++) world.setPosition("p" + i, [1132.5 + i * 4, 1003, 1120.5]);
  return world;
}
function start(world) {
  world.advance(30_000);
  // Le début retéléporte tout le monde ; les Hiders se cachent pendant le gel.
  for (const id of world.state.players.keys()) if (id !== "p1") {
    world.setPosition(id, [1142.5 + Number(id.slice(1)) * 5, 1003, 1120.5]);
  }
}
function role(world, playerId) { return visibleText(world.option(playerId, "RightInfoText")); }
function grants(world, playerId, item) {
  return world.state.items.filter(([id, name]) => id === playerId && name === item);
}

test("entrée, inventaire fermé partout, délai de deux joueurs", () => {
  const w = setup(1);
  assert.equal(w.state.gamemodes.get("p1"), "peacefuladventure");
  assert.equal(w.option("p1", "useFullInventory"), false);
  assert.match(role(w, "p1"), /Waiting for 2 players/);
  assert.equal(w.state.clientOptions.some(([id, key]) => id === "p1" && key === "rightInfoText"), false);
  w.advance(60_000);
  assert.match(role(w, "p1"), /Waiting for 2 players/);
  w.addPlayer("p2", "Player2");
  w.callbacks.onPlayerJoin("p2");
  assert.deepEqual(w.state.players.get("p2").pos, [1122.5, 1003, 1120.5]);
  w.setPosition("p2", [1142.5, 1003, 1120.5]);
  w.advance(29_999);
  assert.match(role(w, "p2"), /Starts in/);
  w.advance(1);
  assert.match(role(w, "p1"), /Seeker/);
  assert.match(role(w, "p2"), /Hider/);
  assert.deepEqual(w.state.players.get("p1").pos, [1122.5, 1003, 1120.5]);
  const spawn = createWorld();
  spawn.addPlayer("p", "Alice");
  spawn.callbacks.onPlayerJoin("p");
  assert.equal(spawn.option("p", "useFullInventory"), false);
  assert.equal(spawn.state.gamemodes.get("p"), "peacefuladventure");
});

test("le compte à rebours est annulé quand un joueur part", () => {
  const w = setup(2);
  w.advance(10_000);
  w.removePlayer("p2");
  w.advance(30_000);
  assert.match(role(w, "p1"), /Waiting for 2 players/);
  w.addPlayer("p3", "Player3");
  w.callbacks.onPlayerJoin("p3");
  w.setPosition("p3", [1142.5, 1003, 1120.5]);
  w.advance(29_999);
  assert.match(role(w, "p1"), /Starts in/);
  w.advance(1);
  assert.match(role(w, "p1"), /Seeker/);
});

test("objets personnalisés aux intervalles propres à chaque rôle", () => {
  const w = setup(2);
  start(w);
  w.advance(8_000);
  assert.equal(grants(w, "p1", "Snowdash").length, 1);
  assert.equal(grants(w, "p2", "Snowdash").length, 0);
  w.advance(2_000);
  assert.equal(grants(w, "p2", "Snowdash").length, 1);
  w.advance(5_000);
  assert.equal(grants(w, "p1", "Updraft").length, 1);
  assert.equal(grants(w, "p2", "Updraft").length, 0);
  w.advance(1_000);
  assert.equal(grants(w, "p1", "Snowdash").length, 2);
  w.advance(4_000);
  assert.equal(grants(w, "p2", "Snowdash").length, 2);
  w.advance(10_000);
  assert.equal(grants(w, "p2", "Updraft").length, 1);
  assert.ok(grants(w, "p2", "Updraft")[0][3].customDisplayName);
  assert.ok(grants(w, "p2", "Updraft")[0][3].customDescription);
});

test("clic proche et contact convertissent les Hiders ; fin si tous trouvés", () => {
  const w = setup(3);
  start(w);
  w.advance(10_000);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  assert.match(role(w, "p2"), /Hider/); // trop loin
  w.setPosition("p2", [1124.5, 1003, 1120.5]);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  assert.match(role(w, "p2"), /Seeker/);
  assert.deepEqual(w.state.players.get("p2").pos, [1122.5, 1003, 1120.5]);
  w.callbacks.onEntityCollision("p3", "p2");
  assert.match(w.text("p3"), /Seekers win/);
  assert.match(role(w, "p1"), /Starts in/);
});

test("la proximité déclenche le contact et une arrivée tardive devient Seeker", () => {
  const w = setup(3);
  start(w);
  w.addPlayer("p4", "Player4");
  w.callbacks.onPlayerJoin("p4");
  assert.match(role(w, "p4"), /Seeker/);
  assert.deepEqual(w.state.players.get("p4").pos, [1122.5, 1003, 1120.5]);
  w.advance(10_000);
  w.setPosition("p2", [1123, 1003, 1120.5]);
  w.advance(50);
  assert.match(role(w, "p2"), /Seeker/);
});

test("révélation des seuls Hiders aux Seekers pendant quatre secondes sans distance", () => {
  const w = setup(3);
  start(w);
  const reveal = () => [...w.state.arrows.values()].filter((a) => a.id.startsWith("hide-seek-hider-"));
  w.advance(59_999);
  assert.equal(reveal().length, 0);
  w.advance(1);
  assert.equal(reveal().length, 2);
  for (const a of reveal()) {
    assert.equal(a.playerId, "p1");
    assert.equal(a.showDistance, false);
  }
  w.setPosition("p2", [1191.5, 1003, 1120.5]);
  w.advance(1_000);
  assert.deepEqual(w.state.arrows.get("p1:hide-seek-hider-p2").pos, [1191.5, 1003, 1120.5]);
  w.advance(2_999);
  assert.equal(reveal().length, 2);
  w.advance(1);
  assert.equal(reveal().length, 0);
});

test("un Hider converti reçoit les objets au rythme Seeker", () => {
  const w = setup(3);
  start(w);
  w.advance(10_000);
  w.setPosition("p2", [1124.5, 1003, 1120.5]);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  const previous = grants(w, "p2", "Snowdash").length;
  w.advance(7_999);
  assert.equal(grants(w, "p2", "Snowdash").length, previous);
  w.advance(1);
  assert.equal(grants(w, "p2", "Snowdash").length, previous + 1);
  w.advance(7_000);
  assert.equal(grants(w, "p2", "Updraft").length, 1);
});

test("les autres variations ne lancent pas de partie Hide & Seek", () => {
  const w = createWorld();
  w.setVariation("default");
  w.addPlayer("p1", "Alice");
  w.addPlayer("p2", "Bob");
  w.callbacks.onPlayerJoin("p1");
  w.callbacks.onPlayerJoin("p2");
  w.advance(60_000);
  assert.equal(w.state.items.length, 0);
  assert.equal(w.state.arrows.size, 0);
  assert.equal(w.option("p1", "RightInfoText"), undefined);
});

test("fin après huit minutes, et remplacement du Seeker qui quitte", () => {
  const w = setup(3);
  start(w);
  w.removePlayer("p1");
  assert.match(role(w, "p2"), /Seeker/);
  assert.match(role(w, "p3"), /Hider/);
  w.advance(480_000);
  assert.match(w.text("p3"), /Hiders win/);
  assert.match(role(w, "p3"), /Starts in/);
  assert.deepEqual(w.state.players.get("p3").pos, [1122.5, 1003, 1120.5]);
});

test("départ au canapé, rôles colorés, gel et immunité pendant dix secondes", () => {
  const w = setup(3);
  w.state.clientOptions.push(["p1", "speedMultiplier", 1.7], ["p1", "jumpAmount", 11], ["p1", "middleTextUpper", "Texte précédent"]);
  w.advance(30_000);
  for (const id of ["p1", "p2", "p3"]) assert.deepEqual(w.state.players.get(id).pos, [1122.5, 1003, 1120.5]);
  assert.equal(w.option("p1", "middleTextUpper")[0].str, "Seeker");
  assert.equal(w.option("p1", "middleTextUpper")[0].style.color, "red");
  assert.equal(w.option("p2", "middleTextUpper")[0].str, "Hider");
  assert.equal(w.option("p2", "middleTextUpper")[0].style.color, "lightblue");
  assert.equal(w.option("p1", "speedMultiplier"), 0);
  assert.equal(w.option("p1", "jumpAmount"), 0);
  assert.equal(w.state.effects.length, 1);
  assert.equal(w.state.effects[0].playerId, "p1");
  assert.equal(w.state.effects[0].name, "Blindness");
  assert.equal(w.state.effects[0].duration, 10_000);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  w.callbacks.onEntityCollision("p1", "p2");
  w.advance(3_999);
  assert.match(role(w, "p2"), /Hider/);
  w.advance(1);
  assert.equal(w.option("p1", "middleTextUpper"), "Texte précédent");
  w.advance(5_999);
  assert.equal(w.option("p1", "speedMultiplier"), 0);
  assert.match(role(w, "p2"), /Hider/);
  w.setPosition("p2", [1192.5, 1003, 1120.5]);
  w.setPosition("p3", [1202.5, 1003, 1120.5]);
  w.advance(1);
  assert.equal(w.option("p1", "speedMultiplier"), 1.7);
  assert.equal(w.option("p1", "jumpAmount"), 11);
  assert.equal(w.state.removedEffects.length, 0); // expiration naturelle
});

test("captures automatiques multiples dans une sphère de cinq blocs et autour de chaque Seeker", () => {
  const w = setup(6);
  start(w);
  w.addPlayer("p7", "Player7");
  w.callbacks.onPlayerJoin("p7"); // autre Seeker
  w.setPosition("p7", [1192.5, 1003, 1120.5]);
  w.advance(10_000);
  w.setPosition("p2", [1125.5, 1007, 1120.5]); // exactement 5, en 3D
  w.setPosition("p3", [1122.5, 1003, 1125.49]);
  w.setPosition("p4", [1122.5, 1008.01, 1120.5]); // trop haut
  w.setPosition("p5", [1197.5, 1003, 1120.5]); // près de l'autre Seeker
  w.setPosition("p6", [1125.5, 1007, 1120.6]); // plus de 5 en diagonale
  w.advance(50);
  for (const id of ["p2", "p3", "p5"]) {
    assert.match(role(w, id), /Role: Seeker/);
    assert.deepEqual(w.state.players.get(id).pos, [1122.5, 1003, 1120.5]);
  }
  for (const id of ["p4", "p6"]) assert.match(role(w, id), /Role: Hider/);
});

test("marqueurs permanents de tous les Seekers, révélations et alertes sont indépendants", () => {
  const w = setup(4);
  start(w);
  const marker = (viewer, type, target) => w.state.arrows.get(`${viewer}:hide-seek-${type}-${target}`);
  assert.ok(marker("p2", "seeker", "p1"));
  assert.equal(marker("p1", "hider", "p2"), undefined);
  w.advance(10_000);
  w.setPosition("p2", [1124.5, 1003, 1120.5]);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  assert.equal(marker("p2", "seeker", "p1"), undefined);
  assert.ok(marker("p3", "seeker", "p1"));
  assert.ok(marker("p3", "seeker", "p2"));
  w.setPosition("p2", [1132.5, 1003, 1120.5]);
  w.advance(250);
  assert.deepEqual(marker("p3", "seeker", "p2").pos, [1132.5, 1003, 1120.5]);
  w.advance(49_750);
  for (const id of ["p3", "p4"]) assert.match(w.text(id), /Seekers can see your position/);
  for (const id of ["p1", "p2"]) assert.doesNotMatch(w.text(id), /Seekers can see your position/);
  assert.ok(marker("p1", "hider", "p3"));
  assert.ok(marker("p2", "hider", "p4"));
  assert.ok(marker("p3", "seeker", "p2"));
  w.advance(4_000);
  assert.equal(marker("p1", "hider", "p3"), undefined);
  assert.ok(marker("p3", "seeker", "p2"));
  w.removePlayer("p2");
  assert.equal(marker("p3", "seeker", "p2"), undefined);
  w.advance(420_000);
  assert.equal(w.state.arrows.size, 0);
});

test("fin prématurée et départ du Seeker restaurent options, cécité et marqueurs", () => {
  const w = setup(2);
  w.state.clientOptions.push(["p1", "speedMultiplier", 2], ["p1", "jumpAmount", 12], ["p1", "middleTextUpper", "Ancien"]);
  w.advance(30_000);
  w.removePlayer("p2");
  assert.equal(w.option("p1", "speedMultiplier"), 2);
  assert.equal(w.option("p1", "jumpAmount"), 12);
  assert.equal(w.option("p1", "middleTextUpper"), "Ancien");
  assert.deepEqual(w.state.removedEffects, [["p1", "Blindness"]]);
  assert.equal(w.state.arrows.size, 0);

  const w2 = setup(3);
  w2.advance(30_000);
  w2.removePlayer("p1");
  assert.equal(w2.option("p1", "speedMultiplier"), 1);
  assert.equal(w2.option("p1", "jumpAmount"), 8);
  assert.deepEqual(w2.state.removedEffects, [["p1", "Blindness"]]);
  assert.ok(![...w2.state.arrows.values()].some((a) => a.playerId === "p1" || a.id === "hide-seek-seeker-p1"));
  assert.match(role(w2, "p2"), /Role: Seeker/);
});

const personalScore = (w, id) => w.playerDb(id, "cp.score") || 0;

test("capture bonuses reward only the finding Seeker, once per Hider, plus placement points", () => {
  const w = setup(4); start(w);
  w.setPosition("p2", [1123.5, 1003, 1120.5]);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  w.callbacks.onEntityCollision("p1", "p2");
  assert.equal(personalScore(w, "p1"), 0); // still in the initial freeze
  w.setPosition("p2", [1162.5, 1003, 1120.5]); w.advance(10_000);
  w.setPosition("p2", [1123.5, 1003, 1120.5]);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  assert.equal(personalScore(w, "p1"), 10);
  assert.equal(personalScore(w, "p2"), 20); // placement, not the finder's bonus
  assert.match(w.text("p1"), /\+10 points for finding a Hider/);
  assert.match(w.lobbyDb("cp.top20"), /Player1.*,10/);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  w.callbacks.onEntityCollision("p1", "p2");
  assert.equal(personalScore(w, "p1"), 10);
  w.callbacks.onEntityCollision("p2", "p3"); // converted Hider is now a Seeker
  assert.equal(personalScore(w, "p2"), 30); // 20 placement + 10 capture
  w.callbacks.onEntityCollision("p1", "p4");
  assert.deepEqual(["p1", "p2", "p3", "p4"].map((id) => personalScore(w, id)), [30, 30, 30, 40]);
  assert.match(w.text("p1"), /#4 Player1\s+\+10 points\s+\(\+20 capture bonus\)/);
  assert.match(w.text("p1"), /#3 Player2\s+\+20 points\s+\(\+10 capture bonus\)/);
  w.callbacks.onEntityCollision("p1", "p4"); // round ended
  assert.equal(personalScore(w, "p1"), 30);
});

test("automatic proximity credits a late Seeker, without adding them to placement ranking", () => {
  const w = setup(3); start(w);
  w.addPlayer("late", "Late"); w.callbacks.onPlayerJoin("late");
  w.setPosition("late", [1192.5, 1003, 1120.5]);
  w.advance(10_000);
  w.setPosition("p2", [1193.5, 1003, 1120.5]); w.advance(50);
  assert.equal(personalScore(w, "late"), 10);
  assert.equal(personalScore(w, "p1"), 0);
  w.callbacks.onEntityCollision("late", "p3");
  assert.equal(personalScore(w, "late"), 20);
  assert.match(w.text("p1"), /ROUND RESULTS/);
  assert.doesNotMatch(w.text("p1"), /#\d+ Late/);
  assert.equal(personalScore(w, "p1"), 10); // original Seeker's last-place award
});

test("departures and automatic Seeker replacement do not count as finds", () => {
  const w = setup(4); start(w);
  w.removePlayer("p4");
  assert.equal(personalScore(w, "p1"), 0);
  w.removePlayer("p1");
  assert.equal(personalScore(w, "p1"), 10); // last-place award only
  assert.equal(personalScore(w, "p2"), 30); // converted by replacement, no capture bonus
  assert.doesNotMatch(w.text("p2"), /HIDER FOUND/);
});

test("failed capture bonus writes are queued and recovered along with placement points", () => {
  const w = setup(3); start(w); w.advance(10_000);
  w.state.failPlayerDbFor.add("p1");
  w.callbacks.onEntityCollision("p1", "p2");
  assert.equal(personalScore(w, "p1"), 0);
  assert.match(w.text("p1"), /10 points pending/);
  w.callbacks.onEntityCollision("p1", "p3");
  assert.equal(personalScore(w, "p1"), 0);
  assert.match(w.lobbyDb("cp.pendingScores"), /"db-p1":30/);
  w.state.failPlayerDbFor.delete("p1");
  w.callbacks.onPlayerJoin("p1");
  assert.equal(personalScore(w, "p1"), 30);
  w.callbacks.onPlayerJoin("p1");
  assert.equal(personalScore(w, "p1"), 30);
});

test("nearby Seekers cannot both claim the same Hider", () => {
  const w = setup(3); start(w);
  w.addPlayer("late", "Late"); w.callbacks.onPlayerJoin("late");
  w.advance(10_000);
  w.setPosition("p2", [1123.5, 1003, 1120.5]);
  w.advance(50); // p1 and late are both next to p2
  assert.equal(personalScore(w, "p1"), 10);
  assert.equal(personalScore(w, "late"), 0);
  w.advance(50);
  assert.equal(personalScore(w, "p1"), 10);
  assert.equal(personalScore(w, "late"), 0);
});

test("expired rounds and invalid captures never award a find bonus", () => {
  const w = setup(3); start(w); w.advance(10_000);
  w.callbacks.onPlayerClick("p2", false, 0, 0, 0, "Air", "p1");
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2"); // too far
  assert.equal(personalScore(w, "p1"), 0);
  w.state.now += 480_000; // clock reaches the end before another tick
  w.callbacks.onEntityCollision("p1", "p2");
  assert.equal(personalScore(w, "p1"), 10); // last place only
  assert.doesNotMatch(w.text("p1"), /HIDER FOUND/);
});

const inventory = (w, id) => (w.state.inventories.get(id) || []).filter(Boolean);
test("every Hide & Seek round starts with all inventories empty, including late joiners from the previous round", () => {
  const w = setup(3);
  w.callbacks.api.giveItem("p1", "Diamond", 2);
  w.callbacks.api.giveItem("p2", "Snowdash", 5);
  w.callbacks.api.giveItem("p3", "Updraft", 3);
  w.advance(29_999); assert.equal(inventory(w, "p2").length, 1);
  w.advance(1);
  for (const id of ["p1", "p2", "p3"]) assert.deepEqual(inventory(w,id), []);
  assert.match(role(w,"p1"), /Seeker/); assert.match(role(w,"p2"), /Hider/);
  w.setPosition("p2", [1192.5, 1003, 1120.5]); w.setPosition("p3", [1202.5, 1003, 1120.5]);
  w.addPlayer("p4", "Late"); w.callbacks.onPlayerJoin("p4"); w.setPosition("p4", [1212.5, 1003, 1120.5]);
  w.advance(30_000);
  for (const id of ["p1", "p2", "p3", "p4"]) assert.ok(inventory(w,id).length > 0, id);
  w.callbacks.onEntityCollision("p1", "p2"); w.callbacks.onEntityCollision("p1", "p3");
  assert.match(role(w,"p1"),/Waiting/);
  w.advance(29_999); assert.ok(inventory(w,"p2").length > 0);
  w.advance(1);
  for (const id of ["p1", "p2", "p3", "p4"]) assert.deepEqual(inventory(w,id), [], id);
  assert.match(role(w,"p1"),/Seeker/); assert.match(role(w,"p4"),/Hider/);
  w.setPosition("p2", [1192.5, 1003, 1120.5]); w.setPosition("p3", [1202.5, 1003, 1120.5]); w.setPosition("p4", [1212.5, 1003, 1120.5]);
  w.advance(8_000); assert.equal(inventory(w,"p1").filter(item => item.item === "Snowdash").length, 1);
  assert.equal(inventory(w,"p2").length, 0);
  w.advance(2_000); assert.equal(inventory(w,"p2").filter(item => item.item === "Snowdash").length, 1);
});

test("round start waits and retries every inventory clear if one fails", () => {
  const w = setup(3); for (const id of ["p1","p2","p3"]) w.callbacks.api.giveItem(id,"Snowdash",3);
  w.state.failClearFor.add("p2"); w.advance(30_000);
  assert.match(role(w,"p1"),/Waiting/); assert.equal(inventory(w,"p1").length,0);
  assert.equal(inventory(w,"p2").length,1); assert.equal(inventory(w,"p3").length,1);
  assert.equal(w.state.arrows.size,0); assert.equal(w.state.effects.length,0);
  assert.ok(w.state.logs.some(line => line.includes("clear round inventories")));
  w.addPlayer("p4","Late"); w.callbacks.onPlayerJoin("p4"); assert.match(role(w,"p4"),/Waiting/);
  w.callbacks.api.giveItem("p1","Diamond",1); w.state.failClearFor.clear();
  w.advance(999); assert.match(role(w,"p1"),/Waiting/); assert.equal(inventory(w,"p1").length,1);
  w.advance(1);
  for (const id of ["p1","p2","p3","p4"]) assert.deepEqual(inventory(w,id),[],id);
  assert.match(role(w,"p1"),/Seeker/); assert.match(role(w,"p4"),/Hider/);
});

test("Hide & Seek round cleanup does not clear inventories in other variations", () => {
  const w = createWorld(); w.setVariation("default");
  for (const id of ["p1","p2"]) { w.addPlayer(id,id); w.callbacks.onPlayerJoin(id); w.callbacks.api.giveItem(id,"Diamond",1); }
  const clears = w.state.clearInventoryCalls.length; w.advance(60_000);
  assert.equal(w.state.clearInventoryCalls.length,clears);
  assert.equal(inventory(w,"p1")[0].item,"Diamond"); assert.equal(inventory(w,"p2")[0].item,"Diamond");
});
