import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

function refresh(w) { for (let i = 0; i < 100; i++) w.callbacks.tick(); }
function top(w, rows) { w.state.lobbyDb.set("cp.top20", JSON.stringify(rows)); }
function podium(w, rank) { return [...w.state.meshes.entries()].find(([, mesh]) => mesh.name === `ChristmasPartyPodium:${rank}`); }
function label(w, rank) { return w.state.entitySettings.get(podium(w, rank)[0] + ":nameTagInfo"); }

test("podium displays the known top including offline players, excludes zeros and uses exact positions", () => {
  const w = createWorld();
  top(w, [["offline", "Offline", 200], ["db-p", "Alice", 150], ["c", "Carol", 80], ["zero", "Zero", 0]]);
  w.addPlayer("p", "Alice");
  w.state.playerDb.set("p", new Map([["cp.score", 150]]));
  w.state.cosmetics.set("p", { skin: "skin_0_3", body: "body_1_2", eyes: "eyes_1_0" });
  w.callbacks.onPlayerJoin("p");
  assert.equal(w.state.meshes.size, 3);
  for (const [rank, pos, name, score] of [[1, [47,142,82], "Offline", 200], [2, [49,141,82], "Alice", 150], [3, [45,140,82], "Carol", 80]]) {
    const [, mesh] = podium(w, rank);
    assert.deepEqual(mesh.pos, pos);
    assert.equal(mesh.type, "Person");
    assert.match(visibleText(label(w, rank).content), new RegExp(name));
    assert.match(visibleText(label(w, rank).subtitle), new RegExp(`${score} points`));
  }
  assert.equal(podium(w, 1)[1].opts.textures.body, undefined);
  assert.equal(podium(w, 2)[1].opts.textures.body, "body_1_2");
  assert.equal(w.state.entitySettingCalls.find((c) => c.targetId === podium(w, 2)[0] && c.setting === "nameTagInfo").includeNewJoiners, true);
});

test("changes, empty places, live cosmetics, departure and external deletion are refreshed", () => {
  const w = createWorld(); w.addPlayer("p", "Alice");
  w.state.playerDb.set("p", new Map([["cp.score", 10]])); w.state.cosmetics.set("p", { head: "head_1_1" });
  w.callbacks.onPlayerJoin("p"); assert.equal(w.state.meshes.size, 1);
  assert.equal(podium(w, 1)[1].opts.textures.head, "head_1_1");
  w.api.setScore("p", 25); refresh(w);
  assert.match(visibleText(label(w, 1).subtitle), /25 points/);
  w.state.cosmetics.set("p", { head: "head_2_1" }); refresh(w);
  assert.equal(podium(w, 1)[1].opts.textures.head, "head_2_1");
  w.removePlayer("p"); refresh(w);
  assert.equal(podium(w, 1)[1].opts.textures.head, undefined);
  const id = podium(w, 1)[0]; w.state.meshes.delete(id); w.callbacks.onEntityDeleted(id, "MeshEntity"); refresh(w);
  assert.notEqual(podium(w, 1)[0], id);
  top(w, [["zero", "Zero", 0]]); refresh(w); assert.equal(w.state.meshes.size, 0);
});

test("only lobby, loaded chunks and successful scans/read allow changes", () => {
  const w = createWorld(); top(w, [["a", "A", 1]]); w.setVariation("snow_race"); refresh(w);
  assert.equal(w.state.meshes.size, 0); w.setVariation("default");
  w.state.unloadedNpcPositions.add("47,142,82"); refresh(w); assert.equal(w.state.meshes.size, 0);
  w.state.unloadedNpcPositions.clear(); w.state.failEntityScan = true; refresh(w); assert.equal(w.state.meshes.size, 0);
  w.state.failEntityScan = false; refresh(w); assert.equal(w.state.meshes.size, 1);
  w.state.failLobbyDbReads = true; top(w, []); refresh(w); assert.equal(w.state.meshes.size, 1);
  w.state.failLobbyDbReads = false; refresh(w); assert.equal(w.state.meshes.size, 0);
});

test("mesh failures retry without leaks, and leave unrelated entities alone", () => {
  const w = createWorld(); top(w, [["a", "A", 1]]);
  w.state.meshes.set("other", { name: "Other", type: "Person", pos: [47,142,82], opts: {} });
  w.state.failMeshPosition = true; refresh(w); assert.equal(w.state.meshes.size, 2);
  refresh(w); assert.equal(w.state.meshes.size, 2);
  w.state.failMeshPosition = false; w.state.failMeshUpdate = true; refresh(w);
  assert.equal(w.state.meshes.size, 2);
  w.state.failMeshUpdate = false; refresh(w); assert.match(visibleText(label(w, 1).content), /A/);
  w.state.failMeshDelete = true; top(w, []); refresh(w); assert.equal(w.state.meshes.size, 2);
  w.state.failMeshDelete = false; refresh(w); assert.equal(w.state.meshes.size, 1); assert.ok(w.state.meshes.has("other"));
});

test("reload reuses a named statue and close removes only the owned statue", () => {
  const w = createWorld(); top(w, [["a", "A", 1]]); refresh(w);
  const id = podium(w, 1)[0]; w.reload(); refresh(w);
  assert.equal(w.state.meshes.size, 1); assert.equal(podium(w, 1)[0], id);
  w.state.meshes.set("other", { name: "Other", type: "Person", pos: [47,142,82], opts: {} });
  w.callbacks.onClose(); assert.deepEqual([...w.state.meshes.keys()], ["other"]);
});

test("refused creation and nametag failures are retried; equal scores follow leaderboard ordering", () => {
  const w = createWorld(); top(w, [["b", "Bob", 50], ["a", "Alice", 50]]);
  w.state.failMeshAt = 1;
  w.state.failSettingFor.add("ChristmasPartyPodium:2:nameTagInfo");
  refresh(w);
  assert.equal(podium(w, 1), undefined);
  assert.equal(label(w, 2), undefined);
  w.state.failSettingFor.clear(); refresh(w);
  assert.match(visibleText(label(w, 1).content), /Alice/);
  assert.match(visibleText(label(w, 2).content), /Bob/);
  assert.equal(w.state.meshes.size, 2);
});

test("empty slots remove a failed-position mesh and do not adopt a same-named mob", () => {
  const w = createWorld(); top(w, [["a", "A", 1]]);
  w.state.mobs.set("unrelated-mob", { type: "NPC", name: "ChristmasPartyPodium:1", pos: [47,142,82] });
  w.state.failMeshPosition = true; refresh(w); assert.equal(w.state.meshes.size, 1);
  top(w, []); refresh(w); assert.equal(w.state.meshes.size, 0);
  assert.ok(w.state.mobs.has("unrelated-mob"));
});


test("only podium statues get a 180-degree rotation, including after reload and updates", () => {
  const w = createWorld();
  top(w, [["a", "Alice", 100], ["b", "Bob", 50], ["c", "Carol", 10]]);
  w.state.meshes.set("other", { name: "Other", type: "Person", pos: [47,142,82], opts: {}, rotation: [0, 0.7, 0] });
  refresh(w);
  for (let i = 1; i <= 3; i++) {
    const [id, mesh] = podium(w, i);
    assert.deepEqual(mesh.rotation, [0, Math.PI, 0]);
    assert.equal(w.state.entitySettings.get(id + ":lockHeadToBody"), true);
    assert.ok(w.state.entitySettingCalls.some(c => c.targetId === id && c.setting === "lockHeadToBody" && c.includeNewJoiners));
  }
  assert.deepEqual(w.state.meshes.get("other").rotation, [0, 0.7, 0]);
  const first = podium(w, 1)[0]; podium(w, 1)[1].rotation = [0, 0, 0];
  w.reload(); refresh(w);
  assert.equal(podium(w, 1)[0], first);
  assert.deepEqual(podium(w, 1)[1].rotation, [0, Math.PI, 0]);
  top(w, [["b", "Bob", 150], ["a", "Alice", 100]]); refresh(w);
  assert.deepEqual(podium(w, 1)[1].rotation, [0, Math.PI, 0]);
});

test("a failed podium rotation does not block labels or other statues and is retried", () => {
  const w = createWorld(); top(w, [["a", "Alice", 100], ["b", "Bob", 50]]);
  w.state.failRotationFor.add("ChristmasPartyPodium:1"); refresh(w);
  assert.match(visibleText(label(w, 1).content), /Alice/);
  assert.equal(podium(w, 1)[1].rotation, undefined);
  assert.deepEqual(podium(w, 2)[1].rotation, [0, Math.PI, 0]);
  w.state.failRotationFor.clear(); refresh(w);
  assert.deepEqual(podium(w, 1)[1].rotation, [0, Math.PI, 0]);
});
