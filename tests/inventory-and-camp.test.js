import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

test("l'inventaire du joueur est vidé à chaque arrivée, pas à la demande de matchmaking", () => {
  const w = createWorld();
  w.addPlayer("p1", "Alice");
  w.addPlayer("p2", "Bob");
  w.state.inventories.set("p1", [{ item: "ancien" }]);
  w.state.inventories.set("p2", [{ item: "intact" }]);
  w.state.playerDb.set("p1", new Map([["cp.score", 42]]));
  w.callbacks.onPlayerJoin("p1");
  assert.deepEqual(w.state.inventories.get("p1"), []);
  assert.deepEqual(w.state.inventories.get("p2"), [{ item: "intact" }]);
  assert.equal(w.playerDb("p1", "cp.score"), 42);

  w.state.inventories.set("p1", [{ item: "depuis le spawn" }]);
  assert.equal(w.api.enter("p1", "hide_seek"), true);
  assert.deepEqual(w.state.inventories.get("p1"), [{ item: "depuis le spawn" }]);
  w.joinInVariation("p1", "hide_seek");
  assert.deepEqual(w.state.inventories.get("p1"), []);
  assert.equal(w.playerDb("p1", "cp.score"), 42);
  w.state.inventories.set("p1", [{ item: "Snowdash" }]);
  w.joinInVariation("p1", "default");
  assert.deepEqual(w.state.inventories.get("p1"), []);
  assert.deepEqual(w.state.inventories.get("p2"), [{ item: "intact" }]);
  assert.deepEqual(w.state.clearInventoryCalls, ["p1", "p1", "p1"]);
});

test("les objets reçus dans Hide & Seek disparaissent à l'arrivée dans une autre variation", () => {
  const w = createWorld();
  w.setVariation("hide_seek");
  for (let i = 1; i <= 2; i++) {
    const id = "p" + i;
    w.addPlayer(id, "Player" + i);
    w.callbacks.onPlayerJoin(id);
    w.setPosition(id, [1142.5 + i * 5, 1003, 1120.5]);
  }
  w.advance(30_000);
  w.advance(8_000);
  assert.equal(w.state.inventories.get("p1")[0].item, "Snowdash");
  w.joinInVariation("p1", "default");
  assert.deepEqual(w.state.inventories.get("p1"), []);
});

test("une erreur du clear n'interrompt pas l'arrivée", () => {
  const w = createWorld();
  w.addPlayer("p1", "Alice");
  w.state.failClearFor.add("p1");
  w.callbacks.onPlayerJoin("p1");
  assert.match(w.state.logs.join("\n"), /clearInventory/);
  assert.deepEqual(w.state.players.get("p1").pos, [56.5, 140, 82.5]);
  assert.match(w.text("p1"), /No scores yet/);
});

test("la sidebar indique le camp pendant l'attente, la manche et après capture", () => {
  const w = createWorld();
  w.setVariation("hide_seek");
  for (let i = 1; i <= 3; i++) {
    const id = "p" + i;
    w.addPlayer(id, "Player" + i);
    w.callbacks.onPlayerJoin(id);
    w.setPosition(id, [1142.5 + i * 5, 1003, 1120.5]);
    assert.match(visibleText(w.option(id, "RightInfoText")), /Role: Waiting/);
  }
  w.advance(30_000);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Role: Seeker/);
  assert.match(visibleText(w.option("p2", "RightInfoText")), /Role: Hider/);
  w.setPosition("p2", [1152.5, 1003, 1120.5]);
  w.setPosition("p3", [1157.5, 1003, 1120.5]);
  w.advance(10_000);
  w.setPosition("p2", [1124.5, 1003, 1120.5]);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  assert.match(visibleText(w.option("p2", "RightInfoText")), /Role: Seeker/);
  assert.match(visibleText(w.option("p3", "RightInfoText")), /Role: Hider/);
  w.addPlayer("p4", "Player4");
  w.callbacks.onPlayerJoin("p4");
  assert.match(visibleText(w.option("p4", "RightInfoText")), /Role: Seeker/);
  w.advance(480_000);
  for (const id of ["p1", "p2", "p3", "p4"]) assert.match(visibleText(w.option(id, "RightInfoText")), /Role: Waiting/);
});
