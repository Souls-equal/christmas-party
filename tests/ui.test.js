import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

function assertRich(value) {
  assert.ok(Array.isArray(value) && value.length > 0, "expected CustomTextStyling");
  for (const part of value) {
    assert.ok(part && typeof part === "object" && (typeof part.str === "string" || typeof part.icon === "string"));
    assert.match(part.style?.color, /^(#[0-9a-fA-F]{6}|red|lightblue)$/);
  }
}
function join(w, id, variation) {
  w.setVariation(variation);
  w.addPlayer(id, id);
  w.callbacks.onPlayerJoin(id);
}

test("the lobby welcome, leaderboard, commands and NPC labels use English styled text", () => {
  const w = createWorld();
  join(w, "p1", "default");
  for (const [, message] of w.state.messages) assertRich(message);
  assert.match(w.text("p1"), /WELCOME.*Choose a host/);
  assert.match(w.text("p1"), /Top 20/);
  assert.match(w.text("p1"), /No scores yet/);
  assert.doesNotMatch(w.text("p1"), /1\. p1 - 0/);
  assert.equal(w.state.mobs.size, 8);
  for (const [id, mob] of w.state.mobs) {
    const tag = w.state.entitySettings.get(id + ":nameTagInfo");
    assert.equal(tag.content[0].str, "✦ " + mob.name + " ✦");
    assert.match(tag.content[0].style.color, /^#[0-9A-F]{6}$/);
    if (mob.name === "Snowball Fight") assert.match(tag.subtitle[0].str, /snowballs/);
    else if (mob.name === "Christmas Parkour") assert.match(tag.subtitle[0].str, /platforms/i);
    else if (mob.name === "Ice Floor") assert.match(tag.subtitle[0].str, /ice/i);
    else if (mob.name === "Gift Rain") assert.match(tag.subtitle[0].str, /gifts/i);
    else if (mob.name === "Gift Factory") assert.match(tag.subtitle[0].str, /orders/i);
    else if (mob.name === "Present Panic") assert.match(tag.subtitle[0].str, /explosive/i);
    else if (mob.name === "Snow Race") assert.match(tag.subtitle[0].str, /kart/i);
    else if (mob.name === "Hide & Seek") assert.match(tag.subtitle[0].str, /Seekers/);
    else assert.equal(tag.subtitle, undefined);
  }
  w.callbacks.playerCommand("p1", "/cp");
  w.callbacks.playerCommand("p1", "/cp something_unknown");
  w.callbacks.playerCommand("p1", "/cp score");
  assert.match(w.text("p1"), /Commands:/);
  assert.match(w.text("p1"), /Unknown game: something_unknown/);
  assert.match(w.text("p1"), /Your score: 0/);
  assert.doesNotMatch(w.text("p1"), /Top 20 rank: #1/);
  for (const [, message] of w.state.messages) assertRich(message);
});

test("hide and seek styles the role, both sidebar states, markers and reveal notice", () => {
  const w = createWorld();
  join(w, "p1", "hide_seek"); join(w, "p2", "hide_seek"); join(w, "p3", "hide_seek");
  const waiting = w.option("p1", "RightInfoText");
  assertRich(waiting);
  assert.match(visibleText(waiting), /Role: Waiting.*Starts in: 30s/s);
  w.advance(30_000);
  assertRich(w.option("p1", "middleTextUpper"));
  assert.equal(w.option("p1", "middleTextUpper")[0].style.color, "red");
  assert.equal(w.option("p2", "middleTextUpper")[0].style.color, "lightblue");
  assertRich(w.option("p2", "RightInfoText"));
  assert.match(visibleText(w.option("p2", "RightInfoText")), /Role: Hider.*Hiders left: 2.*Time left: 8:00/s);
  assert.equal(w.state.arrows.get("p2:hide-seek-seeker-p1").style.color, "red");
  w.setPosition("p2", [1152.5, 1003, 1120.5]); w.setPosition("p3", [1162.5, 1003, 1120.5]);
  w.advance(60_000);
  const reveal = w.state.messages.filter(([id, m]) => id === "p2" && visibleText(m).includes("REVEALED"));
  assert.equal(reveal.length, 1);
  assertRich(reveal[0][1]);
  assert.match(visibleText(reveal[0][1]), /Seekers can see your position for 4 seconds/);
  assert.equal(w.state.arrows.get("p1:hide-seek-hider-p2").style.color, "lightblue");
  w.advance(480_000);
  const result = w.state.messages.find(([id, m]) => id === "p2" && visibleText(m).includes("Hiders win!"));
  assertRich(result[1]);
});

test("snowball fight displays styled live countdown, lives, elimination and victory", () => {
  const w = createWorld();
  join(w, "p1", "snowball_fight"); join(w, "p2", "snowball_fight");
  assertRich(w.option("p1", "RightInfoText"));
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Lives: 3 \/ 3.*Starts in: 30s/s);
  w.advance(12_000);
  assert.match(visibleText(w.option("p1", "RightInfoText")), /Starts in: 18s/);
  w.advance(18_000);
  for (let i = 0; i < 3; i++) {
    w.callbacks.onPlayerDamagingOtherPlayer("p1", "p2", 20, "Snowball", "body", "db-p1", { cause: "Projectile" });
    w.callbacks.onAttemptKillPlayer("p2", "p1");
    w.callbacks.onPlayerKilledOtherPlayer("p1", "p2", 60, "Snowball");
    w.state.players.get("p2").alive = false;
    w.advance(50);
    if (i < 2) { w.state.players.get("p2").alive = true; w.advance(50); }
  }
  assertRich(w.option("p2", "RightInfoText"));
  assert.match(visibleText(w.option("p2", "RightInfoText")), /Spectator/);
  assert.match(w.text("p2"), /LIFE LOST.*2 lives left/);
  assert.match(w.text("p2"), /ELIMINATED.*now spectating/);
  assert.match(w.text("p1"), /WINNER.*p1 wins!/);
  for (const [, message] of w.state.messages) assertRich(message);
});

test("leaderboard styling preserves the full real top twenty and individual scores", () => {
  const w = createWorld();
  join(w, "p1", "default");
  const top = Array.from({ length: 22 }, (_, i) => ({ id: "db-other" + i, name: "Player" + i, score: 1000 - i }));
  w.state.lobbyDb.set("cp.top20", JSON.stringify(top));
  const start = w.state.messages.length;
  w.api.top("p1");
  const output = w.state.messages.slice(start).map(([, msg]) => msg);
  assert.equal(output.length, 21); // header and twenty real player entries
  assertRich(output[0]);
  for (const row of output.slice(1)) assertRich(row);
  assert.match(visibleText(output[1]), /1\. Player0 - 1000/);
  assert.match(visibleText(output[20]), /20\. Player19 - 981/);
  assert.equal(output[1][0].style.color, "#FFD76A");
  assert.equal(output[2][0].style.color, "#DDE8F2");
  assert.equal(output[3][0].style.color, "#FFC493");
});

test("capture feedback and ability names are in English", () => {
  const w = createWorld();
  join(w, "p1", "hide_seek"); join(w, "p2", "hide_seek"); join(w, "p3", "hide_seek");
  w.advance(30_000);
  w.setPosition("p2", [1152.5, 1003, 1120.5]); w.setPosition("p3", [1162.5, 1003, 1120.5]);
  w.advance(10_000);
  w.setPosition("p2", [1124.5, 1003, 1120.5]);
  w.callbacks.onPlayerClick("p1", false, 0, 0, 0, "Air", "p2");
  const found = w.state.messages.find(([id, msg]) => id === "p2" && visibleText(msg).includes("FOUND"));
  assertRich(found[1]);
  assert.match(visibleText(found[1]), /You are now a Seeker/);
  const item = w.state.items.find(([, name]) => name === "Snowdash");
  assert.equal(item[3].customDisplayName, "Snow Dash");
  assert.equal(item[3].customDescription, "Dash forward in a burst of snow.");
});
