import test from "node:test";
import assert from "node:assert/strict";
import { MINIGAMES, SPAWN } from "../src-v2/config.js";
import { createWorld } from "./support/harness.js";

function start() {
  const w = createWorld();
  w.addPlayer("p1", "Alice");
  return w;
}
function retry(w) { for (let i = 0; i < 100; i++) w.callbacks.tick(); }
function mobFor(w, title) { return [...w.state.mobs].find(([, m]) => m.name === title); }

test("an unloaded destination is retried after loading without duplicating the other NPCs", () => {
  const w = start();
  w.state.unloadedNpcPositions.add("67,140,83");
  w.callbacks.onPlayerJoin("p1");
  assert.equal(w.state.mobs.size, 7);
  assert.equal(mobFor(w, "Snowball Fight"), undefined);
  assert.equal(w.state.spawnAttempts.includes("Snowball Fight"), false);
  w.state.unloadedNpcPositions.clear();
  retry(w);
  assert.equal(w.state.mobs.size, 8);
  assert.deepEqual(mobFor(w, "Snowball Fight")[1].pos, MINIGAMES[0].npc);
  retry(w);
  assert.equal(w.state.mobs.size, 8);
});

test("one thrown spawn failure does not block other NPCs and retries later", () => {
  const w = start();
  w.state.failSpawnFor.add("Snowball Fight");
  w.callbacks.onPlayerJoin("p1");
  assert.equal(w.state.mobs.size, 7);
  assert.ok(mobFor(w, "Hide & Seek"));
  assert.match(w.state.logs.join("\n"), /snowball_fight spawn: spawn failed/);
  retry(w);
  assert.equal(w.state.logs.filter((s) => s.includes("snowball_fight spawn")).length, 1);
  w.state.failSpawnFor.clear();
  retry(w);
  assert.equal(w.state.mobs.size, 8);
  assert.deepEqual(w.state.mobs.get(mobFor(w, "Snowball Fight")[0]).pos, MINIGAMES[0].npc);
});

test("a failed mob list is retried, never used as proof existing NPCs are absent", () => {
  const w = start();
  w.callbacks.onPlayerJoin("p1");
  assert.equal(w.state.mobs.size, 8);
  w.state.failMobList = true;
  const attempts = w.state.spawnAttempts.length;
  retry(w);
  assert.equal(w.state.spawnAttempts.length, attempts);
  w.state.failMobList = false;
  retry(w);
  assert.equal(w.state.mobs.size, 8);
});

test("AI configuration errors do not block other NPCs, labels or clicking, and get retried", () => {
  const w = start();
  w.state.failAiFor.add("Snowball Fight");
  w.callbacks.onPlayerJoin("p1");
  assert.equal(w.state.mobs.size, 8);
  const [npc] = mobFor(w, "Snowball Fight");
  assert.ok(w.state.entitySettings.get(npc + ":nameTagInfo"));
  assert.equal(w.state.entitySettings.get(npc + ":interactable"), true);
  assert.equal(w.state.mobs.get(npc).ai, null);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", npc);
  assert.deepEqual(w.state.matchmakes[0], ["p1", "snowball_fight"]);
  w.state.failAiFor.clear();
  retry(w);
  assert.equal(w.state.mobs.get(npc).ai[0], "disabled");
  assert.equal(w.state.mobs.get(npc).ai[2].hold, true);
  assert.equal(w.state.mobs.size, 8);
});

test("when a runtime rejects null AI parameters, NPCs still freeze and held AI is retried", () => {
  const w = start();
  w.state.rejectNullAi = true;
  w.callbacks.onPlayerJoin("p1");
  assert.equal(w.state.mobs.size, 8);
  for (const mob of w.state.mobs.values()) assert.equal(mob.ai[0], "disabled");
  w.state.rejectNullAi = false;
  retry(w);
  for (const mob of w.state.mobs.values()) assert.equal(mob.ai[2].hold, true);
});

test("nametag and interaction failures retry independently without new mobs", () => {
  const w = start();
  w.state.failSettingFor.add("Snowball Fight:nameTagInfo");
  w.state.failSettingFor.add("Snowball Fight:interactable");
  w.callbacks.onPlayerJoin("p1");
  const [npc] = mobFor(w, "Snowball Fight");
  assert.equal(w.state.mobs.size, 8);
  assert.equal(w.state.entitySettings.get(npc + ":nameTagInfo"), undefined);
  w.state.failSettingFor.clear();
  retry(w);
  const tag = w.state.entitySettings.get(npc + ":nameTagInfo");
  assert.match(tag.subtitle[0].str, /snowballs/i);
  assert.equal(w.state.entitySettings.get(npc + ":interactable"), true);
  assert.equal(w.state.mobs.size, 8);
});

test("alternate interaction and click both route via the same anti-bounce guard", () => {
  const w = start(); w.callbacks.onPlayerJoin("p1");
  const [npc] = mobFor(w, "Hide & Seek");
  w.callbacks.onPlayerAltAction("p1", 0, 0, 0, "Air", npc);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", npc);
  assert.deepEqual(w.state.matchmakes, [["p1", "hide_seek"]]);
  w.advance(2000);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", npc);
  assert.deepEqual(w.state.matchmakes, [["p1", "hide_seek"], ["p1", "hide_seek"]]);
});

test("only implemented games have subtitles; recovered NPCs receive updated nametags", () => {
  const w = start(); w.callbacks.onPlayerJoin("p1");
  const recovered = createWorld(w.state.mobs);
  recovered.addPlayer("p2", "Bob");
  recovered.callbacks.onPlayerJoin("p2");
  assert.equal(recovered.state.mobs.size, 8);
  for (const [id, mob] of recovered.state.mobs) {
    const tag = recovered.state.entitySettings.get(id + ":nameTagInfo");
    assert.equal(tag.content[0].str, `✦ ${mob.name} ✦`);
    assert.equal(tag.healthbar.display, "never");
    if (mob.name === "Snowball Fight") assert.match(tag.subtitle[0].str, /Last player standing/);
    else if (mob.name === "Christmas Parkour") assert.match(tag.subtitle[0].str, /platforms/i);
    else if (mob.name === "Ice Floor") assert.match(tag.subtitle[0].str, /ice/i);
    else if (mob.name === "Gift Rain") assert.match(tag.subtitle[0].str, /gifts/i);
    else if (mob.name === "Gift Factory") assert.match(tag.subtitle[0].str, /orders/i);
    else if (mob.name === "Present Panic") assert.match(tag.subtitle[0].str, /explosive/i);
    else if (mob.name === "Snow Race") assert.match(tag.subtitle[0].str, /kart/i);
    else if (mob.name === "Hide & Seek") assert.match(tag.subtitle[0].str, /hide|seekers/i);
    else assert.equal(tag.subtitle, undefined);
    assert.ok(recovered.state.entitySettingCalls.some((call) => call.targetId === id && call.setting === "nameTagInfo" && call.includeNewJoiners));
  }
});


test("NPCs are rotated toward the spawn and their heads follow their bodies", () => {
  const w = start(); w.callbacks.onPlayerJoin("p1");
  for (const [id, mob] of w.state.mobs) {
    const [x, yaw, z] = mob.rotation;
    const dx = SPAWN.spawn[0] - mob.pos[0];
    const dz = SPAWN.spawn[2] - mob.pos[2];
    const distance = Math.hypot(dx, dz);
    assert.equal(x, 0); assert.equal(z, 0);
    assert.ok(Math.abs(Math.sin(yaw) - dx / distance) < 1e-12);
    assert.ok(Math.abs(Math.cos(yaw) - dz / distance) < 1e-12);
    assert.ok(w.state.entitySettingCalls.some((call) => call.targetId === id && call.setting === "lockHeadToBody" && call.value === true && call.includeNewJoiners));
    assert.equal(mob.ai[0], "disabled");
    assert.equal(mob.ai[2].hold, true);
  }
});

test("orientation is corrected periodically and for recovered or recreated NPCs", () => {
  const w = start(); w.callbacks.onPlayerJoin("p1");
  const [id, mob] = mobFor(w, "Snowball Fight");
  mob.pos = [67, 140, 84];
  mob.rotation = [0, 0, 0];
  retry(w);
  const yaw = mob.rotation[1], dx = SPAWN.spawn[0] - mob.pos[0], dz = SPAWN.spawn[2] - mob.pos[2];
  assert.ok(Math.abs(Math.sin(yaw) - dx / Math.hypot(dx, dz)) < 1e-12);
  assert.ok(Math.abs(Math.cos(yaw) - dz / Math.hypot(dx, dz)) < 1e-12);
  const recovered = createWorld(w.state.mobs);
  recovered.addPlayer("p2", "Bob");
  recovered.callbacks.onPlayerJoin("p2");
  assert.equal(recovered.state.mobs.size, 8);
  assert.equal(recovered.state.rotationCalls.length, 8);
  assert.ok(recovered.state.entitySettings.get(id + ":lockHeadToBody"));
  recovered.state.mobs.delete(id);
  retry(recovered);
  assert.equal(recovered.state.mobs.size, 8);
  const [newId, newMob] = mobFor(recovered, "Snowball Fight");
  assert.notEqual(newId, id);
  assert.ok(newMob.rotation);
});

test("rotation and head-lock failures do not block NPC labels and interactions and are retried", () => {
  const w = start();
  w.state.failRotationFor.add("Snowball Fight");
  w.state.failSettingFor.add("Snowball Fight:lockHeadToBody");
  w.callbacks.onPlayerJoin("p1");
  const [id, mob] = mobFor(w, "Snowball Fight");
  assert.equal(mob.rotation, undefined);
  assert.equal(w.state.entitySettings.get(id + ":lockHeadToBody"), undefined);
  assert.ok(w.state.entitySettings.get(id + ":nameTagInfo"));
  assert.equal(w.state.entitySettings.get(id + ":interactable"), true);
  w.callbacks.onPlayerAltAction("p1", 0, 0, 0, "Air", id);
  assert.deepEqual(w.state.matchmakes, [["p1", "snowball_fight"]]);
  w.state.failRotationFor.clear(); w.state.failSettingFor.clear();
  retry(w);
  assert.ok(mob.rotation);
  assert.equal(w.state.entitySettings.get(id + ":lockHeadToBody"), true);
  assert.equal(w.state.mobs.size, 8);
});

test("a NPC at the spawn horizontal position is left with its existing orientation", () => {
  const w = start(); w.callbacks.onPlayerJoin("p1");
  const [, mob] = mobFor(w, "Snowball Fight");
  mob.pos = SPAWN.spawn.slice();
  mob.rotation = [0, 1, 0];
  retry(w);
  assert.deepEqual(mob.rotation, [0, 1, 0]);
});

test("Snow Race and Present Panic have distinct named colours, including recovered NPCs", () => {
  const w = start(); w.callbacks.onPlayerJoin("p1");
  const names = [["Snow Race", "#75BFFF"], ["Present Panic", "#FF6B6B"]];
  for (const [title, color] of names) {
    const [id] = mobFor(w, title); assert.equal(w.state.entitySettings.get(id + ":nameTagInfo").content[0].style.color, color);
  }
  const recovered = createWorld(w.state.mobs); recovered.addPlayer("p2", "Bob"); recovered.callbacks.onPlayerJoin("p2");
  for (const [title, color] of names) {
    const [id] = mobFor(recovered, title); assert.equal(recovered.state.entitySettings.get(id + ":nameTagInfo").content[0].style.color, color);
  }
});
