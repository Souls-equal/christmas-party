/*
 * Test de bout en bout du bundle réel.
 *
 * `world-code/worldCode-v2.js` est chargé dans un contexte `vm` avec une fausse
 * `api` : c'est exactement le fichier qui sera collé dans Bloxd. Ce test
 * vérifie ce que les tests unitaires ne peuvent pas voir — le virus qui se
 * répand d'un lobby à l'autre, les portails qui envoient dans la bonne
 * variation, les callbacks qui ne lèvent jamais.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { MINIGAMES, SPAWN } from "../src-v2/config.js";
import { unpackTop } from "../src-v2/core/leaderboard.js";
import { createWorld } from "./support/harness.js";

test("the bundle loads and defines every expected callback", () => {
  const world = createWorld();
  for (const name of ["tick", "onPlayerJoin", "onPlayerLeave", "onBlockStandStart", "onPlayerChangeBlock", "onPlayerBoughtShopItem", "playerCommand"]) {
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
  assert.deepEqual(world.state.players.get("p1").pos, [56.5, 140, 82.5]);
  assert.match(world.text("p1"), /Top 20/);
  assert.match(world.text("p1"), /No scores yet/);
  assert.doesNotMatch(world.text("p1"), /Alice - 0/);

  /* Le lobby est contaminé et le joueur transporte le top. */
  const lobbyTop = unpackTop(world.lobbyDb("cp.top20"));
  assert.deepEqual(lobbyTop, []);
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
  world.joinInVariation("p1", "snowball_fight");
  assert.deepEqual(unpackTop(world.lobbyDb("cp.top20"))[0], { id: "db-p1", name: "Alice", score: 500 });

  /* Bob, qui n'a jamais joué, arrive dans ce lobby : il repart avec Alice. */
  world.joinInVariation("p2", "snowball_fight");
  const carried = unpackTop(world.playerDb("p2", "cp.top"));
  assert.deepEqual(carried[0], { id: "db-p1", name: "Alice", score: 500 });
  assert.match(world.text("p2"), /Alice - 500/);

  /* Et Bob contamine à son tour le lobby suivant qu'il visite. */
  world.newLobby();
  world.joinInVariation("p2", "christmas_parkour");
  assert.deepEqual(unpackTop(world.lobbyDb("cp.top20"))[0], { id: "db-p1", name: "Alice", score: 500 });
});

test("eight NPC aux positions données, sans doublons ni NPC dans les jeux", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.callbacks.onPlayerJoin("p1");
  assert.equal(world.state.mobs.size, 8);
  const positions = [[67.5,140,83.5],[69.5,140,79.5],[70.5,140,75.5],[71.5,140,71.5],[70.5,140,67.5],[65.5,140,65.5],[60.5,140,65.5],[56.5,140,65.5]];
  const mobs = Array.from(world.state.mobs.values());
  for (let i = 0; i < MINIGAMES.length; i++) {
    assert.equal(mobs[i].name, MINIGAMES[i].title);
    assert.deepEqual(mobs[i].pos, positions[i]);
    assert.equal(mobs[i].ai[0], "disabled");
  }
  world.callbacks.onPlayerJoin("p1");
  for (let i = 0; i < 100; i++) world.callbacks.tick();
  assert.equal(world.state.mobs.size, 8);
  world.setVariation(MINIGAMES[0].variation);
  world.state.mobs.clear();
  for (let i = 0; i < 100; i++) world.callbacks.tick();
  assert.equal(world.state.mobs.size, 0);
});

test("chaque clic sur un NPC envoie vers son jeu, après synchronisation", () => {
  for (let i = 0; i < MINIGAMES.length; i++) {
    const world = createWorld();
    world.addPlayer("p1", "Alice");
    world.callbacks.onPlayerJoin("p1");
    world.api.addScore("p1", 42);
    const id = Array.from(world.state.mobs.keys())[i];
    world.callbacks.onPlayerClick("p1", false, undefined, undefined, undefined, "Air", id);
    world.callbacks.onPlayerClick("p1", false, undefined, undefined, undefined, "Air", id);
    assert.deepEqual(world.state.matchmakes, [["p1", MINIGAMES[i].variation]]);
    assert.equal(unpackTop(world.playerDb("p1", "cp.top"))[0].score, 42);
    assert.equal(world.callbacks.onPlayerDamagingMob("p1", id), "preventDamage");
    world.newLobby();
    world.joinInVariation("p1", MINIGAMES[i].variation);
    if (MINIGAMES[i].id === "snowball_fight") world.advance(0);
    assert.deepEqual(world.state.players.get("p1").pos, MINIGAMES[i].id === "ice_floor" ? [192, 73, 72] : MINIGAMES[i].id === "gift_factory" ? [33, 4, 19] : MINIGAMES[i].id === "snowball_fight" ? [340.5, 27, 98.5] : (MINIGAMES[i].spawn || [56.5, 140, 82.5]));
    assert.equal(unpackTop(world.lobbyDb("cp.top20"))[0].score, 42);
  }
});

test("clics hors NPC ignorés et NPC manquant recréé", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.callbacks.onPlayerJoin("p1");
  world.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", null);
  world.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "autre");
  assert.deepEqual(world.state.matchmakes, []);
  const id = Array.from(world.state.mobs.keys())[0];
  world.state.mobs.delete(id);
  for (let i = 0; i < 100; i++) world.callbacks.tick();
  assert.equal(world.state.mobs.size, 8);
  assert.notEqual(Array.from(world.state.mobs.keys()).at(-1), id);
});

test("rechargement : récupération des NPC présents sans doublons", () => {
  const first = createWorld();
  first.addPlayer("p1", "Alice");
  first.callbacks.onPlayerJoin("p1");
  const second = createWorld(first.state.mobs);
  second.addPlayer("p2", "Bob");
  second.callbacks.onPlayerJoin("p2");
  assert.equal(second.state.mobs.size, 8);
  const npc = Array.from(second.state.mobs.keys())[3];
  second.callbacks.onPlayerClick("p2", false, 0, 0, 0, "Air", npc);
  assert.deepEqual(second.state.matchmakes, [["p2", "gift_rain"]]);
});

test("création refusée : nouvelle tentative sans interrompre le classement", () => {
  const world = createWorld();
  world.state.failSpawns = true;
  world.addPlayer("p1", "Alice");
  world.callbacks.onPlayerJoin("p1");
  assert.match(world.text("p1"), /No scores yet/);
  assert.equal(world.state.mobs.size, 0);
  world.state.failSpawns = false;
  for (let i = 0; i < 100; i++) world.callbacks.tick();
  assert.equal(world.state.mobs.size, 8);
});

test("commands : /cp snowball_fight, /cp spawn, /cp top, /cp score", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.callbacks.onPlayerJoin("p1");

  assert.equal(world.callbacks.playerCommand("p1", "/cp snowball_fight"), true);
  assert.deepEqual(world.state.matchmakes, [["p1", "snowball_fight"]]);

  assert.equal(world.callbacks.playerCommand("p1", "/cp spawn"), true);
  assert.deepEqual(world.state.matchmakes[1], ["p1", "default"]);

  assert.equal(world.callbacks.playerCommand("p1", "/cp top"), true);
  assert.match(world.text("p1"), /Top 20/);

  world.api.addScore("p1", 7);
  assert.equal(world.callbacks.playerCommand("p1", "/cp score"), true);
  assert.match(world.text("p1"), /Your score: 7/);

  assert.equal(world.callbacks.playerCommand("p1", "/cp mini-jeu-inconnu"), true);
  assert.match(world.text("p1"), /Unknown game/);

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
  assert.deepEqual(unpackTop(world.lobbyDb("cp.top20")), []);
  assert.deepEqual(world.state.logs, [], "no error should have been logged");
});

test("leaving forgets the NPC cooldown", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.callbacks.onPlayerJoin("p1");
  const id = Array.from(world.state.mobs.keys())[0];
  world.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", id);
  world.callbacks.onPlayerLeave("p1");
  world.callbacks.onPlayerJoin("p1");
  world.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", id);
  assert.equal(world.state.matchmakes.length, 2);
});


test("buying lobbySpawn in a mini-game syncs the leaderboard and requests default, then arrives at spawn", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.joinInVariation("p1", "snowball_fight");
  world.api.addScore("p1", 25);
  // A more recent lobby top must be carried before the transfer.
  world.state.lobbyDb.set("cp.top20", JSON.stringify([{ id: "db-champ", name: "Champ", score: 100 }]));
  world.callbacks.onPlayerBoughtShopItem("p1", "travel", "lobbySpawn", {}, "");
  assert.deepEqual(world.state.matchmakes, [["p1", "default"]]);
  assert.ok(unpackTop(world.playerDb("p1", "cp.top")).some((entry) => entry.name === "Champ"));
  world.newLobby();
  world.joinInVariation("p1", "default");
  assert.deepEqual(world.state.players.get("p1").pos, SPAWN.spawn);
  assert.ok(unpackTop(world.lobbyDb("cp.top20")).some((entry) => entry.name === "Champ"));
});

test("buying lobbySpawn in default teleports only the buyer without matchmaking", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.addPlayer("p2", "Bob");
  world.setPosition("p1", [2, 3, 4]);
  world.setPosition("p2", [9, 8, 7]);
  world.callbacks.onPlayerBoughtShopItem("p1", "any category", "lobbySpawn", {}, "");
  assert.deepEqual(world.state.players.get("p1").pos, SPAWN.spawn);
  assert.deepEqual(world.state.players.get("p2").pos, [9, 8, 7]);
  assert.deepEqual(world.state.matchmakes, []);
});

test("unrelated shop purchases have no return action", () => {
  for (const variation of ["default", "hide_seek"]) {
    const world = createWorld();
    world.addPlayer("p1", "Alice");
    world.setVariation(variation);
    world.callbacks.onPlayerBoughtShopItem("p1", "lobbySpawn", "other", { name: "lobbySpawn" }, "lobbySpawn");
    assert.deepEqual(world.state.matchmakes, []);
    assert.deepEqual(world.state.players.get("p1").pos, [99, 99, 99]);
  }
});

test("shop callback contains and logs API errors", () => {
  const world = createWorld();
  world.addPlayer("p1", "Alice");
  world.callbacks.api.getVariation = () => { throw new Error("variation unavailable"); };
  assert.doesNotThrow(() => world.callbacks.onPlayerBoughtShopItem("p1", "travel", "lobbySpawn", {}, ""));
  assert.match(world.state.logs[0], /onPlayerBoughtShopItem.*variation unavailable/);
  assert.deepEqual(world.state.matchmakes, []);
});
