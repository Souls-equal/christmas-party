/*
 * Test de bout en bout du bundle réel.
 *
 * `world-code/worldCode.js` est chargé dans un contexte `vm` avec une fausse
 * `api` : c'est exactement le fichier qui sera collé dans Bloxd. Ce test
 * vérifie ce que les tests unitaires ne peuvent pas voir — le virus qui se
 * répand d'un lobby à l'autre, les portails qui envoient dans la bonne
 * variation, les callbacks qui ne lèvent jamais.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { MINIGAMES, SPAWN } from "../src/config.js";
import { unpackTop } from "../src/core/leaderboard.js";
import { createWorld } from "./support/harness.js";

test("the bundle loads and defines every expected callback", () => {
  const world = createWorld();
  for (const name of ["tick", "onPlayerJoin", "onPlayerLeave", "onBlockStandStart", "playerCommand"]) {
    assert.equal(typeof world.callbacks[name], "function", "missing callback: " + name);
  }
  assert.equal(typeof world.api.enter, "function");
  assert.equal(typeof world.api.addScore, "function");
});

test("joining the spawn : virus sync, teleport to spawn, top shown", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.callbacks.onPlayerJoin("p1");

  /* Le joueur est téléporté au spawn et le top lui est affiché. */
  assert.deepEqual(world.state.players.get("p1").pos, SPAWN.spawn);
  assert.match(world.text("p1"), /Top 20/);
  assert.match(world.text("p1"), /Alice/);

  /* Le lobby est contaminé et le joueur transporte le top. */
  const lobbyTop = unpackTop(world.lobbyDb("cp.top20"));
  assert.deepEqual(lobbyTop, [{ id: "db-p1", name: "Alice", score: 0 }]);
  assert.equal(world.playerDb("p1", "cp.top"), world.lobbyDb("cp.top20"));
});

test("the virus spreads : a champion contaminates a fresh lobby, then a newcomer", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.addPlayer("p2", "Bob");

  /* Alice joue et devient championne dans le lobby du spawn. */
  world.callbacks.onPlayerJoin("p1");
  world.api.addScore("p1", 500);
  assert.deepEqual(unpackTop(world.lobbyDb("cp.top20"))[0], { id: "db-p1", name: "Alice", score: 500 });

  /* Un nouveau lobby (nouvelle variation) : sa base repart de zéro… */
  world.newLobby();
  assert.equal(world.lobbyDb("cp.top20"), null);

  /* …mais Alice y arrive avec son top transporté : le lobby est contaminé. */
  world.joinInVariation("p1", "golf");
  assert.deepEqual(unpackTop(world.lobbyDb("cp.top20"))[0], { id: "db-p1", name: "Alice", score: 500 });

  /* Bob, qui n'a jamais joué, arrive dans ce lobby : il repart avec Alice. */
  world.joinInVariation("p2", "golf");
  const carried = unpackTop(world.playerDb("p2", "cp.top"));
  assert.deepEqual(carried[0], { id: "db-p1", name: "Alice", score: 500 });
  assert.match(world.text("p2"), /Alice - 500/);

  /* Et Bob contamine à son tour le lobby suivant qu'il visite. */
  world.newLobby();
  world.joinInVariation("p2", "dungeon");
  assert.deepEqual(unpackTop(world.lobbyDb("cp.top20"))[0], { id: "db-p1", name: "Alice", score: 500 });
});

test("a portal pad sends the player to the right variation, virus first", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.callbacks.onPlayerJoin("p1");
  world.api.addScore("p1", 42);

  const game = MINIGAMES[0];
  const center = [
    Math.floor((game.portal.min[0] + game.portal.max[0]) / 2),
    Math.floor((game.portal.min[1] + game.portal.max[1]) / 2),
    Math.floor((game.portal.min[2] + game.portal.max[2]) / 2),
  ];
  world.callbacks.onBlockStandStart("p1", center[0], center[1], center[2]);

  assert.deepEqual(world.state.matchmakes, [["p1", game.variation]]);
  /* Le top transporté est à jour avant le départ. */
  assert.deepEqual(unpackTop(world.playerDb("p1", "cp.top"))[0], { id: "db-p1", name: "Alice", score: 42 });

  /* Le moteur reconnecte le joueur dans la variation : il arrive au spawn
   * du mini-jeu, et le top du nouveau lobby contient Alice. */
  world.newLobby();
  world.joinInVariation("p1", game.variation);
  assert.deepEqual(world.state.players.get("p1").pos, game.spawn);
  assert.deepEqual(unpackTop(world.lobbyDb("cp.top20"))[0], { id: "db-p1", name: "Alice", score: 42 });
});

test("the return pad sends back to the spawn variation", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.setVariation(MINIGAMES[0].variation);
  world.callbacks.onPlayerJoin("p1");

  const game = MINIGAMES[0];
  const center = [
    Math.floor((game.returnPortal.min[0] + game.returnPortal.max[0]) / 2),
    Math.floor((game.returnPortal.min[1] + game.returnPortal.max[1]) / 2),
    Math.floor((game.returnPortal.min[2] + game.returnPortal.max[2]) / 2),
  ];
  world.callbacks.onBlockStandStart("p1", center[0], center[1], center[2]);
  assert.deepEqual(world.state.matchmakes, [["p1", "default"]]);
});

test("standing somewhere else does nothing, and portals are debounced", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.callbacks.onPlayerJoin("p1");

  world.callbacks.onBlockStandStart("p1", 100, 100, 100);
  assert.deepEqual(world.state.matchmakes, []);

  const game = MINIGAMES[0];
  const center = [
    Math.floor((game.portal.min[0] + game.portal.max[0]) / 2),
    Math.floor((game.portal.min[1] + game.portal.max[1]) / 2),
    Math.floor((game.portal.min[2] + game.portal.max[2]) / 2),
  ];
  world.callbacks.onBlockStandStart("p1", center[0], center[1], center[2]);
  world.callbacks.onBlockStandStart("p1", center[0], center[1], center[2]);
  assert.equal(world.state.matchmakes.length, 1, "the second stand must be swallowed by the cooldown");
});

test("commands : /cp golf, /cp spawn, /cp top, /cp score", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.callbacks.onPlayerJoin("p1");

  assert.equal(world.callbacks.playerCommand("p1", "/cp golf"), true);
  assert.deepEqual(world.state.matchmakes, [["p1", "golf"]]);

  assert.equal(world.callbacks.playerCommand("p1", "/cp spawn"), true);
  assert.deepEqual(world.state.matchmakes[1], ["p1", "default"]);

  assert.equal(world.callbacks.playerCommand("p1", "/cp top"), true);
  assert.match(world.text("p1"), /Top 20/);

  world.api.addScore("p1", 7);
  assert.equal(world.callbacks.playerCommand("p1", "/cp score"), true);
  assert.match(world.text("p1"), /Ton score : 7/);

  assert.equal(world.callbacks.playerCommand("p1", "/cp mini-jeu-inconnu"), true);
  assert.match(world.text("p1"), /Mini-jeu inconnu/);

  /* Une commande qui n'est pas la nôtre n'est pas consommée. */
  assert.equal(world.callbacks.playerCommand("p1", "/spawn"), false);
});

test("addScore / setScore : le score personnel et le top suivent", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.addPlayer("p2", "Bob");
  world.callbacks.onPlayerJoin("p1");
  world.callbacks.onPlayerJoin("p2");

  assert.equal(world.api.addScore("p1", 10), 10);
  assert.equal(world.api.addScore("p1", 5), 15);
  assert.equal(world.api.setScore("p2", 100), 100);
  assert.equal(world.api.getScore("p1"), 15);

  const top = unpackTop(world.lobbyDb("cp.top20"));
  assert.deepEqual(top, [
    { id: "db-p2", name: "Bob", score: 100 },
    { id: "db-p1", name: "Alice", score: 15 },
  ]);

  /* Un score négatif ne fait jamais passer en dessous de 0. */
  assert.equal(world.api.addScore("p1", -999), 0);
});

test("a corrupt database never breaks a join", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.state.lobbyDb.set("cp.top20", "%%% pas du json %%%");
  world.state.playerDb.set("p1", new Map([["cp.top", "[1,2,3]"], ["cp.score", "abc"]]));

  world.callbacks.onPlayerJoin("p1");
  assert.deepEqual(unpackTop(world.lobbyDb("cp.top20")), [{ id: "db-p1", name: "Alice", score: 0 }]);
  assert.deepEqual(world.state.logs, [], "no error should have been logged");
});

test("leaving forgets the portal cooldown", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.callbacks.onPlayerJoin("p1");

  const game = MINIGAMES[0];
  const center = [
    Math.floor((game.portal.min[0] + game.portal.max[0]) / 2),
    Math.floor((game.portal.min[1] + game.portal.max[1]) / 2),
    Math.floor((game.portal.min[2] + game.portal.max[2]) / 2),
  ];
  world.callbacks.onBlockStandStart("p1", center[0], center[1], center[2]);
  assert.equal(world.state.matchmakes.length, 1);

  world.callbacks.onPlayerLeave("p1");
  world.callbacks.onPlayerJoin("p1");
  world.callbacks.onBlockStandStart("p1", center[0], center[1], center[2]);
  assert.equal(world.state.matchmakes.length, 2, "after leaving, the portal must work again");
});
