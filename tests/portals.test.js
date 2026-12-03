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
    if (game.id === "christmas_parkour") assert.deepEqual(game.spawn, [2075.5, 1002, 2072.5]);
    else if (game.id === "hide_seek") assert.deepEqual(game.spawn, [1130, 1028, 1097]);
    else if (game.id === "ice_floor") assert.deepEqual(game.spawn, [1088, 1218, -920]);
    else if (game.id === "present_panic") assert.deepEqual(game.spawn, [2026.5, 1001, -1978.5]);
    else if (game.id === "snow_race") assert.deepEqual(game.spawn, [-769.5, 1059, -916.5]);
    else if (game.id === "gift_rain") assert.deepEqual(game.spawn, [1043.5, 1037, 2037.5]);
    else if (game.id === "snowball_fight") assert.deepEqual(game.spawn, [-878, 1052, 1057]);
    else assert.equal(game.spawn, null);
    assert.equal(game.returnPortal, null);
    assert.ok(Array.isArray(game.npc) && game.npc.length === 3);
  }
});

test("minigameById / minigameByVariation : recherche et casse", () => {
  assert.equal(minigameById("snowball_fight").variation, "snowball_fight");
  assert.equal(minigameById("SNOWBALL_FIGHT").id, "snowball_fight");
  assert.equal(minigameById("inconnu"), null);
  assert.equal(minigameById(null), null);
  assert.equal(minigameByVariation("ice_floor").id, "ice_floor");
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

test("aucune plaque provisoire ne déclenche de variation", () => {
  assert.equal(portalAt("default", -7, 20, 0), null);
  assert.equal(portalAt(MINIGAMES[0].variation, 7, 20, 0), null);
});

test("arrivalFor : spawn pour default, spawn du mini-jeu sinon, null si inconnu", () => {
  assert.deepEqual(arrivalFor("default"), { spawn: SPAWN.spawn, title: SPAWN.title });
  const game = MINIGAMES[0];
  assert.deepEqual(arrivalFor(game.variation), { spawn: game.spawn, title: game.title });
  assert.equal(arrivalFor("variation-inconnue"), null);
});
