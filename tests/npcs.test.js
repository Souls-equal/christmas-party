import test from "node:test";
import assert from "node:assert/strict";
import { MINIGAMES } from "../src/config.js";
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
  assert.equal(w.state.mobs.size, 5);
  assert.equal(mobFor(w, "Snowball Fight"), undefined);
  assert.equal(w.state.spawnAttempts.includes("Snowball Fight"), false);
  w.state.unloadedNpcPositions.clear();
  retry(w);
  assert.equal(w.state.mobs.size, 6);
  assert.deepEqual(mobFor(w, "Snowball Fight")[1].pos, MINIGAMES[0].npc);
  retry(w);
  assert.equal(w.state.mobs.size, 6);
});

test("one thrown spawn failure does not block other NPCs and retries later", () => {
  const w = start();
  w.state.failSpawnFor.add("Snowball Fight");
  w.callbacks.onPlayerJoin("p1");
  assert.equal(w.state.mobs.size, 5);
  assert.ok(mobFor(w, "Hide & Seek"));
  assert.match(w.state.logs.join("\n"), /snowball_fight spawn: spawn failed/);
  retry(w);
  assert.equal(w.state.logs.filter((s) => s.includes("snowball_fight spawn")).length, 1);
  w.state.failSpawnFor.clear();
  retry(w);
  assert.equal(w.state.mobs.size, 6);
  assert.deepEqual(w.state.mobs.get(mobFor(w, "Snowball Fight")[0]).pos, MINIGAMES[0].npc);
});

test("a failed mob list is retried, never used as proof existing NPCs are absent", () => {
  const w = start();
  w.callbacks.onPlayerJoin("p1");
  assert.equal(w.state.mobs.size, 6);
  w.state.failMobList = true;
  const attempts = w.state.spawnAttempts.length;
  retry(w);
  assert.equal(w.state.spawnAttempts.length, attempts);
  w.state.failMobList = false;
  retry(w);
  assert.equal(w.state.mobs.size, 6);
});

test("AI configuration errors do not block other NPCs, labels or clicking, and get retried", () => {
  const w = start();
  w.state.failAiFor.add("Snowball Fight");
  w.callbacks.onPlayerJoin("p1");
  assert.equal(w.state.mobs.size, 6);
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
  assert.equal(w.state.mobs.size, 6);
});

test("when a runtime rejects null AI parameters, NPCs still freeze and held AI is retried", () => {
  const w = start();
  w.state.rejectNullAi = true;
  w.callbacks.onPlayerJoin("p1");
  assert.equal(w.state.mobs.size, 6);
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
  assert.equal(w.state.mobs.size, 6);
  assert.equal(w.state.entitySettings.get(npc + ":nameTagInfo"), undefined);
  w.state.failSettingFor.clear();
  retry(w);
  const tag = w.state.entitySettings.get(npc + ":nameTagInfo");
  assert.match(tag.subtitle[0].str, /snowballs/i);
  assert.equal(w.state.entitySettings.get(npc + ":interactable"), true);
  assert.equal(w.state.mobs.size, 6);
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
  assert.equal(recovered.state.mobs.size, 6);
  for (const [id, mob] of recovered.state.mobs) {
    const tag = recovered.state.entitySettings.get(id + ":nameTagInfo");
    assert.equal(tag.content[0].str, `✦ ${mob.name} ✦`);
    assert.equal(tag.healthbar.display, "never");
    if (mob.name === "Snowball Fight") assert.match(tag.subtitle[0].str, /Last player standing/);
    else if (mob.name === "Hide & Seek") assert.match(tag.subtitle[0].str, /hide|seekers/i);
    else assert.equal(tag.subtitle, undefined);
    assert.ok(recovered.state.entitySettingCalls.some((call) => call.targetId === id && call.setting === "nameTagInfo" && call.includeNewJoiners));
  }
});
