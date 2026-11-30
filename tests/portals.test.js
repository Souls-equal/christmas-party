/* Tests unitaires des portails (`src/core/portals.js`). */

import test from "node:test";
import assert from "node:assert/strict";
import { MINIGAMES, SPAWN } from "../src/config.js";
import {
  arrivalFor,
  inBox,
  isValidVariationName,
  minigameById,
  minigameByVariation,
  portalAt,
} from "../src/core/portals.js";

test("isValidVariationName : les règles Bloxd (1-32 caractères, [A-Za-z0-9_-])", () => {
  assert.equal(isValidVariationName("default"), true);
  assert.equal(isValidVariationName("golf"), true);
  assert.equal(isValidVariationName(""), false);
  assert.equal(isValidVariationName("avec espace"), false);
  assert.equal(isValidVariationName("a".repeat(33)), false);
  assert.equal(isValidVariationName(null), false);
});

test("chaque mini-jeu configuré a un nom de variation valide et unique", () => {
  const seen = new Set();
  for (const game of MINIGAMES) {
    assert.equal(isValidVariationName(game.variation), true, game.id);
    assert.equal(seen.has(game.variation), false, "variation en double : " + game.variation);
    seen.add(game.variation);
    assert.ok(Array.isArray(game.spawn) && game.spawn.length === 3, game.id);
  }
});

test("minigameById / minigameByVariation : recherche et casse", () => {
  assert.equal(minigameById("golf").variation, "golf");
  assert.equal(minigameById("GOLF").id, "golf");
  assert.equal(minigameById("inconnu"), null);
  assert.equal(minigameById(null), null);
  assert.equal(minigameByVariation("dungeon").id, "dungeon");
  assert.equal(minigameByVariation("default"), null);
});

test("inBox : bornes incluses, coordonnées flottantes tronquées", () => {
  const box = { min: [-8, 19, -2], max: [-6, 21, 2] };
  assert.equal(inBox(-7, 20, 0, box), true);
  assert.equal(inBox(-8, 19, -2, box), true);
  assert.equal(inBox(-6, 21, 2, box), true);
  assert.equal(inBox(-7.9, 20.9, 0.9, box), true);
  assert.equal(inBox(-5, 20, 0, box), false);
  assert.equal(inBox(-7, 22, 0, box), false);
  assert.equal(inBox(-7, 20, 0, null), false);
});

test("portalAt : dans le spawn, chaque plaque mène à son mini-jeu", () => {
  for (const game of MINIGAMES) {
    const center = [
      Math.floor((game.portal.min[0] + game.portal.max[0]) / 2),
      Math.floor((game.portal.min[1] + game.portal.max[1]) / 2),
      Math.floor((game.portal.min[2] + game.portal.max[2]) / 2),
    ];
    const hit = portalAt("default", center[0], center[1], center[2]);
    assert.equal(hit.kind, "minigame");
    assert.equal(hit.minigame.id, game.id);
  }
  assert.equal(portalAt("default", 100, 100, 100), null);
});

test("portalAt : dans un mini-jeu, la plaque de retour renvoie au spawn", () => {
  const game = MINIGAMES[0];
  const center = [
    Math.floor((game.returnPortal.min[0] + game.returnPortal.max[0]) / 2),
    Math.floor((game.returnPortal.min[1] + game.returnPortal.max[1]) / 2),
    Math.floor((game.returnPortal.min[2] + game.returnPortal.max[2]) / 2),
  ];
  assert.deepEqual(portalAt(game.variation, center[0], center[1], center[2]), { kind: "spawn" });
  assert.equal(portalAt(game.variation, 100, 100, 100), null);
  assert.equal(portalAt("variation-inconnue", center[0], center[1], center[2]), null);
});

test("arrivalFor : spawn pour default, spawn du mini-jeu sinon, null si inconnu", () => {
  assert.deepEqual(arrivalFor("default"), { spawn: SPAWN.spawn, title: SPAWN.title });
  const game = MINIGAMES[0];
  assert.deepEqual(arrivalFor(game.variation), { spawn: game.spawn, title: game.title });
  assert.equal(arrivalFor("variation-inconnue"), null);
});
