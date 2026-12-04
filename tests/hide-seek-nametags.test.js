import test from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "./support/harness.js";

function game() {
  const w = createWorld();
  w.setVariation("hide_seek");
  for (let i = 1; i <= 3; i++) {
    const id = "p" + i;
    w.addPlayer(id, "Player" + i);
    w.callbacks.onPlayerJoin(id);
    w.setPosition(id, [1142.5 + i * 5, 1003, 1120.5]);
  }
  return w;
}
function tag(w, id) { return w.state.entitySettings.get(id + ":nameTagInfo"); }
function isHidden(w, id) {
  const info = tag(w, id);
  assert.equal(info.content[0].str, "");
  assert.equal(info.backgroundColor, "rgba(0, 0, 0, 0)");
  assert.equal(info.healthbar.display, "never");
}
function isRed(w, id, name) {
  const info = tag(w, id);
  assert.equal(info.content[0].str, name);
  assert.equal(info.content[0].style.color, "red");
}

test("pas de nametag en attente, puis Seeker rouge et Hiders cachés", () => {
  const w = game();
  for (const id of ["p1", "p2", "p3"]) isHidden(w, id);
  w.advance(30_000);
  isRed(w, "p1", "Player1");
  isHidden(w, "p2");
  isHidden(w, "p3");
  assert.ok(w.state.entitySettingCalls.every((call) => call.includeNewJoiners === true));
});

test("un Hider trouvé et un joueur tardif deviennent rouges", () => {
  const w = game();
  w.advance(30_000);
  w.setPosition("p2", [1152.5, 1003, 1120.5]);
  w.setPosition("p3", [1157.5, 1003, 1120.5]);
  w.advance(10_000);
  w.setPosition("p2", [1124.5, 1003, 1120.5]);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  isRed(w, "p2", "Player2");
  isHidden(w, "p3");
  w.addPlayer("p4", "Player4");
  w.callbacks.onPlayerJoin("p4");
  isRed(w, "p4", "Player4");
});

test("retour à l'attente après manche et remise par défaut au départ", () => {
  const w = game();
  w.advance(30_000);
  w.advance(480_000);
  for (const id of ["p1", "p2", "p3"]) isHidden(w, id);
  w.removePlayer("p1");
  assert.equal(tag(w, "p1"), null);
});

test("si le Seeker quitte, son remplaçant a le nametag rouge", () => {
  const w = game();
  w.advance(30_000);
  w.removePlayer("p1");
  assert.equal(tag(w, "p1"), null);
  isRed(w, "p2", "Player2");
  isHidden(w, "p3");
});

test("les autres variations ne changent pas les nametags", () => {
  const w = createWorld();
  w.addPlayer("p1", "Alice");
  w.callbacks.onPlayerJoin("p1");
  assert.equal(w.state.entitySettingCalls.filter((call) => call.targetId === "p1").length, 0);
});
