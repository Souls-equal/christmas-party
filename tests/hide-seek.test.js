import test from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "./support/harness.js";

function setup(count = 3) {
  const world = createWorld();
  world.setVariation("hide_seek");
  for (let i = 1; i <= count; i++) {
    world.addPlayer("p" + i, "Player" + i);
    world.callbacks.onPlayerJoin("p" + i);
  }
  // Les futurs Hiders se sont éloignés pendant l'attente.
  for (let i = 1; i <= count; i++) world.setPosition("p" + i, [1140 + i * 4, 1028, 1097]);
  return world;
}
function start(world) { world.advance(30_000); }
function role(world, playerId) { return world.option(playerId, "RightInfoText"); }
function grants(world, playerId, item) {
  return world.state.items.filter(([id, name]) => id === playerId && name === item);
}

test("entrée, inventaire fermé partout, délai de deux joueurs", () => {
  const w = setup(1);
  assert.equal(w.state.gamemodes.get("p1"), "peacefuladventure");
  assert.equal(w.option("p1", "useFullInventory"), false);
  assert.match(role(w, "p1"), /2 joueurs minimum/);
  assert.equal(w.state.clientOptions.some(([id, key]) => id === "p1" && key === "rightInfoText"), false);
  w.advance(60_000);
  assert.match(role(w, "p1"), /2 joueurs minimum/);
  w.addPlayer("p2", "Player2");
  w.callbacks.onPlayerJoin("p2");
  assert.deepEqual(w.state.players.get("p2").pos, [1130, 1028, 1097]);
  w.setPosition("p2", [1150, 1028, 1097]);
  w.advance(29_999);
  assert.match(role(w, "p2"), /Départ/);
  w.advance(1);
  assert.match(role(w, "p1"), /Seeker/);
  assert.match(role(w, "p2"), /Hider/);
  assert.deepEqual(w.state.players.get("p1").pos, [1130, 1028, 1097]);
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
  assert.match(role(w, "p1"), /2 joueurs minimum/);
  w.addPlayer("p3", "Player3");
  w.callbacks.onPlayerJoin("p3");
  w.setPosition("p3", [1150, 1028, 1097]);
  w.advance(29_999);
  assert.match(role(w, "p1"), /Départ/);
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
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  assert.match(role(w, "p2"), /Hider/); // trop loin
  w.setPosition("p2", [1132, 1028, 1097]);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  assert.match(role(w, "p2"), /Seeker/);
  assert.deepEqual(w.state.players.get("p2").pos, [1130, 1028, 1097]);
  w.callbacks.onEntityCollision("p3", "p2");
  assert.match(w.text("p3"), /Seekers gagnent/);
  assert.match(role(w, "p1"), /Départ/);
});

test("la proximité déclenche le contact et une arrivée tardive devient Seeker", () => {
  const w = setup(3);
  start(w);
  w.addPlayer("p4", "Player4");
  w.callbacks.onPlayerJoin("p4");
  assert.match(role(w, "p4"), /Seeker/);
  assert.deepEqual(w.state.players.get("p4").pos, [1130, 1028, 1097]);
  w.setPosition("p2", [1130.5, 1028, 1097]);
  w.advance(50);
  assert.match(role(w, "p2"), /Seeker/);
});

test("révélation des seuls Hiders aux Seekers pendant quatre secondes sans distance", () => {
  const w = setup(3);
  start(w);
  w.advance(59_999);
  assert.equal(w.state.arrows.size, 0);
  w.advance(1);
  assert.equal(w.state.arrows.size, 2);
  for (const a of w.state.arrows.values()) {
    assert.equal(a.playerId, "p1");
    assert.equal(a.showDistance, false);
  }
  w.setPosition("p2", [1199, 1028, 1097]);
  w.advance(1_000);
  assert.deepEqual(w.state.arrows.get("p1:hide-seek-p2").pos, [1199, 1028, 1097]);
  w.advance(2_999);
  assert.equal(w.state.arrows.size, 2);
  w.advance(1);
  assert.equal(w.state.arrows.size, 0);
});

test("un Hider converti reçoit les objets au rythme Seeker", () => {
  const w = setup(3);
  start(w);
  w.setPosition("p2", [1132, 1028, 1097]);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  w.advance(7_999);
  assert.equal(grants(w, "p2", "Snowdash").length, 0);
  w.advance(1);
  assert.equal(grants(w, "p2", "Snowdash").length, 1);
  w.advance(7_000);
  assert.equal(grants(w, "p2", "Updraft").length, 1);
});

test("les autres variations ne lancent pas de partie Hide & Seek", () => {
  const w = createWorld();
  w.setVariation("gift_rain");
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
  assert.match(w.text("p3"), /Hiders gagnent/);
  assert.match(role(w, "p3"), /Départ/);
  assert.deepEqual(w.state.players.get("p3").pos, [1130, 1028, 1097]);
});
