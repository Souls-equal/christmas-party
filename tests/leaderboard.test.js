/* Tests unitaires du cœur du leaderboard (`src/core/leaderboard.js`). */

import test from "node:test";
import assert from "node:assert/strict";
import {
  TOP_N,
  mergeTop,
  normalizeScore,
  packTop,
  rankOf,
  unpackTop,
  upsertTop,
} from "../src-v2/core/leaderboard.js";

test("normalizeScore : entier positif, tout le reste vaut 0", () => {
  assert.equal(normalizeScore(12), 12);
  assert.equal(normalizeScore(12.9), 12);
  assert.equal(normalizeScore(-5), 0);
  assert.equal(normalizeScore("abc"), 0);
  assert.equal(normalizeScore(null), 0);
  assert.equal(normalizeScore(undefined), 0);
  assert.equal(normalizeScore(Infinity), 0);
});

test("pack/unpack : aller-retour sans perte", () => {
  const top = [
    { id: "db-a", name: "Alice", score: 120 },
    { id: "db-b", name: "Bob", score: 45 },
  ];
  assert.deepEqual(unpackTop(packTop(top)), top);
});

test("unpackTop : valeur absente ou corrompue donne une liste vide, jamais une erreur", () => {
  assert.deepEqual(unpackTop(null), []);
  assert.deepEqual(unpackTop(undefined), []);
  assert.deepEqual(unpackTop(""), []);
  assert.deepEqual(unpackTop("pas du json"), []);
  assert.deepEqual(unpackTop('{"pas":"un tableau"}'), []);
  assert.deepEqual(unpackTop("[1,2,3]"), []);
  assert.deepEqual(unpackTop("[[\"\",\"\",-1]]"), []);
});

test("mergeTop : déduplique par id en gardant le meilleur score", () => {
  const merged = mergeTop(
    [{ id: "db-a", name: "Alice", score: 10 }],
    [{ id: "db-a", name: "Alice", score: 99 }],
    [{ id: "db-b", name: "Bob", score: 50 }],
  );
  assert.deepEqual(merged, [
    { id: "db-a", name: "Alice", score: 99 },
    { id: "db-b", name: "Bob", score: 50 },
  ]);
});

test("mergeTop : à score égal, la dernière source gagne (le pseudo frais l'emporte)", () => {
  const merged = mergeTop(
    [{ id: "db-a", name: "AncienPseudo", score: 10 }],
    [{ id: "db-a", name: "NouveauPseudo", score: 10 }],
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].name, "NouveauPseudo");
});

test("mergeTop : tri décroissant et plafond à 20 entrées", () => {
  const many = [];
  for (let i = 0; i < 30; i++) many.push({ id: "db-" + i, name: "Joueur" + i, score: i });
  const merged = mergeTop(many);
  assert.equal(merged.length, TOP_N);
  assert.equal(merged[0].score, 29);
  assert.equal(merged[TOP_N - 1].score, 10);
});

test("upsertTop : met à jour sans doublonner, et respecte le plafond", () => {
  let top = upsertTop([], { id: "db-a", name: "Alice", score: 5 });
  top = upsertTop(top, { id: "db-a", name: "Alice", score: 7 });
  assert.deepEqual(top, [{ id: "db-a", name: "Alice", score: 7 }]);
});

test("rankOf : place 1-based, 0 si absent", () => {
  const top = [
    { id: "db-a", name: "Alice", score: 10 },
    { id: "db-b", name: "Bob", score: 5 },
  ];
  assert.equal(rankOf(top, "db-a"), 1);
  assert.equal(rankOf(top, "db-b"), 2);
  assert.equal(rankOf(top, "db-z"), 0);
  assert.equal(rankOf(null, "db-a"), 0);
});

test("zero and invalid scores are omitted on merge, packing, unpacking and updates", () => {
  const values = [
    { id: "a", name: "Zero", score: 0 },
    { id: "b", name: "Negative", score: -10 },
    { id: "c", name: "Invalid", score: "bad" },
    { id: "d", name: "Fraction", score: 0.9 },
    { id: "e", name: "Winner", score: 10 },
  ];
  const positive = [{ id: "e", name: "Winner", score: 10 }];
  assert.deepEqual(mergeTop(values), positive);
  assert.deepEqual(JSON.parse(packTop(values)), [["e", "Winner", 10]]);
  assert.deepEqual(unpackTop(JSON.stringify(values)), positive);
  assert.deepEqual(upsertTop([], values[0]), []);
  // Filtering a zero copy must not erase a positive historical copy.
  assert.deepEqual(mergeTop(values, [{ id: "a", name: "Former", score: 5 }]), [positive[0], { id: "a", name: "Former", score: 5 }]);
});

test("zero scores never consume one of the twenty available places", () => {
  const entries = Array.from({ length: 21 }, (_, i) => ({ id: "p" + i, name: "Player" + i, score: i + 1 }));
  entries.push({ id: "zero", name: "Zero", score: 0 });
  const top = mergeTop(entries);
  assert.equal(top.length, 20);
  assert.ok(top.every((entry) => entry.score > 0));
  assert.equal(top[19].score, 2);
});
