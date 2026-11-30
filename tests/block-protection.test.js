import test from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "./support/harness.js";

// Call the callback from the actual bundled World Code. The mock does not
// simulate block physics or determine whether the engine invokes a callback.
test("player block changes are vetoed in every variation, including block-state changes", () => {
  const w = createWorld();
  const cases = [
    ["Air", "Stone"],             // placement
    ["Stone", "Air"],             // breaking
    ["Wood Trapdoor", "Wood Trapdoor"], // state/data change
    ["Door", "Door"],
  ];
  for (const variation of ["default", "hide_seek", "snowball_fight", "gift_rain", "other"]) {
    w.setVariation(variation);
    for (const [from, to] of cases) {
      assert.equal(w.callbacks.onPlayerChangeBlock("p1", 1, 2, 3, from, to, null, {}, {}, false), "preventChange");
    }
  }
});
