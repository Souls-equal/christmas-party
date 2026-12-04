import test from "node:test";
import assert from "node:assert/strict";
import { createWorld, visibleText } from "./support/harness.js";

const SPAWN = [340.5, 27, 98.5];
function setup(count = 3) {
  const w = createWorld();
  w.setVariation("snowball_fight");
  for (let i = 1; i <= count; i++) join(w, "p" + i);
  w.advance(0); // arrival is placed on the tick after requesting its chunk
  return w;
}
function join(w, id, dbId) {
  w.addPlayer(id, id, dbId);
  w.callbacks.onPlayerJoin(id);
}
function hit(w, a, b, item = "Snowball Launcher", cause = "Projectile", dmg = 10) {
  return w.callbacks.onPlayerDamagingOtherPlayer(a, b, dmg, item, "Body", "db-" + a, cause ? { cause } : null);
}
function kill(w, victim, item = "Snowball Launcher", attacker = "p1", cause = "Projectile") {
  hit(w, attacker, victim, item, cause);
  assert.notEqual(w.callbacks.onAttemptKillPlayer(victim, attacker), "preventDeath");
  const result = w.callbacks.onPlayerKilledOtherPlayer(attacker, victim, 30, item);
  w.state.players.get(victim).alive = false;
  w.advance(50);
  return result;
}
function respawn(w, id) {
  const pos = w.callbacks.onRespawnRequest(id);
  if (pos === true) {
    w.advance(1000);
    assert.equal(w.state.players.get(id).alive, true);
    assert.deepEqual(w.state.players.get(id).pos, SPAWN);
  } else {
    assert.deepEqual(Array.from(pos), SPAWN);
    w.state.players.get(id).alive = true;
  }
  w.advance(50);
}
const lives = (w, id) => visibleText(w.option(id, "RightInfoText"));
const inventory = (w, id) => w.state.inventories.get(id) || [];

test("arrivée : spawn, survivaladventure, un seul lanceur et attente de deux joueurs", () => {
  const w = setup(1);
  assert.deepEqual(w.state.players.get("p1").pos, SPAWN);
  assert.equal(w.state.gamemodes.get("p1"), "survivaladventure");
  assert.deepEqual(inventory(w, "p1").map((x) => [x.item, x.amount]), [["Snowball Launcher", 1]]);
  assert.equal(w.option("p1", "autoRespawn"), true);
  assert.equal(w.option("p1", "canPickUpItems"), false);
  assert.equal(w.option("p1", "useFullInventory"), false);
  w.advance(60_000);
  assert.match(lives(w, "p1"), /Waiting for 2 players/);
  join(w, "p2");
  assert.equal(hit(w, "p1", "p2"), "preventDamage");
  w.advance(29_999);
  assert.equal(hit(w, "p1", "p2"), "preventDamage");
  w.advance(1);
  assert.equal(hit(w, "p1", "p2"), 150);
  assert.match(lives(w, "p2"), /Lives: 3 \/ 3/);
  assert.equal(inventory(w, "p1").length, 1);
  assert.equal(w.callbacks.onPlayerDropItem("p1", 0, 0, 0, "Snowball Launcher", 1, 0), "preventDrop");
});

test("dégâts multipliés par quinze seulement pour les boules ; autres variations inchangées", () => {
  const w = setup();
  w.advance(30_000);
  assert.equal(hit(w, "p1", "p2", "Snowball", "Projectile", 7), 105);
  assert.equal(hit(w, "p1", "p2", "Snowball Launcher", "Gun", 4), 60);
  assert.equal(hit(w, "p1", "p2", "Snowball Launcher", null, 4), 60);
  assert.equal(hit(w, "p1", "p2", "Snowball Launcher", "Melee", 4), undefined);
  assert.equal(hit(w, "p1", "p2", "Diamond Sword", "Melee", 5), undefined);
  w.setVariation("default");
  assert.equal(hit(w, "p1", "p2"), undefined);
  assert.equal(w.callbacks.onRespawnRequest("p1"), undefined);
});

test("trois morts par boule, respawns et élimination en mode spectateur", () => {
  const w = setup();
  w.advance(30_000);
  assert.equal(kill(w, "p2"), "keepInventory");
  assert.match(lives(w, "p2"), /Lives: 2 \/ 3/);
  assert.equal(w.callbacks.onPlayerKilledOtherPlayer("p1", "p2", 30, "Snowball Launcher"), "keepInventory");
  assert.match(lives(w, "p2"), /Lives: 2 \/ 3/);
  respawn(w, "p2");
  assert.equal(inventory(w, "p2").length, 1);
  kill(w, "p2", "Snowball");
  assert.match(lives(w, "p2"), /Lives: 1 \/ 3/);
  respawn(w, "p2");
  kill(w, "p2");
  assert.match(lives(w, "p2"), /Spectator/);
  assert.equal(inventory(w, "p2").length, 0);
  assert.equal(w.state.gamemodes.get("p2"), "survivaladventure"); // waiting for the actual respawn
  assert.equal(hit(w, "p1", "p2"), "preventDamage");
  assert.equal(hit(w, "p2", "p1"), "preventDamage");
  assert.equal(w.callbacks.onAttemptKillPlayer("p2"), "preventDeath");
  assert.equal(w.callbacks.onPlayerDamagingMob("p2", "mob"), "preventDamage");
  respawn(w, "p2");
  assert.equal(w.state.gamemodes.get("p2"), "spectator");
  assert.equal(inventory(w, "p2").length, 0);
  assert.doesNotMatch(w.text("p1"), /gagne !/);
});

test("victoire du dernier survivant, nouvelle manche et retour des spectateurs", () => {
  const w = setup(2);
  w.advance(30_000);
  for (let i = 0; i < 3; i++) { kill(w, "p2"); if (i < 2) respawn(w, "p2"); }
  assert.match(w.text("p1"), /p1 wins!/);
  assert.match(lives(w, "p2"), /Spectator/);
  respawn(w, "p2");
  assert.equal(w.state.gamemodes.get("p2"), "spectator");
  w.advance(29_899);
  assert.match(lives(w, "p2"), /Spectator/);
  w.advance(1);
  assert.match(lives(w, "p2"), /Lives: 3 \/ 3/);
  assert.equal(w.state.gamemodes.get("p2"), "survivaladventure");
  assert.equal(inventory(w, "p2").length, 1);
  assert.equal(hit(w, "p2", "p1"), 150);
});

test("les autres morts ne retirent pas de vie et le lanceur est restauré après respawn", () => {
  const w = setup(); w.advance(30_000);
  kill(w, "p2", "Snowball Launcher", "p1", "Melee");
  assert.match(lives(w, "p2"), /Lives: 3 \/ 3/);
  respawn(w, "p2");
  kill(w, "p2", "Diamond Sword", "p1", "Melee");
  assert.match(lives(w, "p2"), /Lives: 3 \/ 3/);
  respawn(w, "p2");
  w.callbacks.onAttemptKillPlayer("p2"); // chute, sans tueur joueur
  w.state.players.get("p2").alive = false;
  w.state.inventories.set("p2", []);
  w.advance(50);
  respawn(w, "p2");
  assert.match(lives(w, "p2"), /Lives: 3 \/ 3/);
  assert.equal(inventory(w, "p2")[0].item, "Snowball Launcher");
});

test("arrivée tardive et reconnexion d'un éliminé restent spectateurs", () => {
  const w = setup(4); w.advance(30_000);
  join(w, "p5");
  assert.match(lives(w, "p5"), /Spectator/);
  assert.equal(inventory(w, "p5").length, 0);
  for (let i = 0; i < 3; i++) { kill(w, "p2"); if (i < 2) respawn(w, "p2"); }
  w.removePlayer("p2");
  assert.equal(w.option("p2", "autoRespawn"), false);
  assert.equal(w.option("p2", "canPickUpItems"), true);
  join(w, "p2bis", "db-p2"); w.advance(0);
  assert.match(lives(w, "p2bis"), /Spectator/);
  assert.equal(hit(w, "p2bis", "p1"), "preventDamage");
  w.removePlayer("p1");
  assert.equal(w.state.gamemodes.get("p2bis"), "spectator");
});

test("départ du dernier adversaire, et temps d'attente annulé si moins de deux joueurs", () => {
  const w = setup(2);
  w.removePlayer("p2"); w.advance(30_000);
  assert.match(lives(w, "p1"), /Waiting for 2 players/);
  join(w, "p2"); w.advance(30_000);
  w.removePlayer("p2");
  assert.match(w.text("p1"), /p1 wins!/);
  assert.match(lives(w, "p1"), /Waiting for 2 players/);
});

test("la prochaine manche attend le respawn réel, même après le compte à rebours", () => {
  const w = setup(2); w.advance(30_000);
  for (let i = 0; i < 3; i++) { kill(w, "p2"); if (i < 2) respawn(w, "p2"); }
  w.advance(30_000);
  assert.match(lives(w, "p2"), /Spectator/);
  assert.equal(hit(w, "p1", "p2"), "preventDamage");
  respawn(w, "p2");
  assert.match(lives(w, "p2"), /Lives: 3 \/ 3/);
  assert.equal(hit(w, "p1", "p2"), 150);
});


test("natural health regeneration is disabled on entry, through respawns and rounds, and restored on departure", () => {
  const w = createWorld();
  w.setVariation("snowball_fight");
  w.addPlayer("p1", "p1");
  w.callbacks.api.setClientOption("p1", "healthRegenAmount", 0.2);
  w.callbacks.onPlayerJoin("p1");
  join(w, "p2");
  assert.equal(w.option("p1", "healthRegenAmount"), 0);
  assert.equal(w.option("p2", "healthRegenAmount"), 0);
  w.advance(30_000);
  kill(w, "p2"); respawn(w, "p2");
  assert.equal(w.option("p2", "healthRegenAmount"), 0);
  kill(w, "p2"); respawn(w, "p2"); kill(w, "p2");
  assert.equal(w.option("p2", "healthRegenAmount"), 0);
  join(w, "late");
  assert.equal(w.option("late", "healthRegenAmount"), 0);
  respawn(w, "p2");
  w.advance(30_000);
  assert.equal(w.option("p2", "healthRegenAmount"), 0);
  w.removePlayer("late");
  assert.equal(w.option("late", "healthRegenAmount"), 0.05);
  w.removePlayer("p1");
  w.removePlayer("p2");
  assert.equal(w.option("p1", "healthRegenAmount"), 0.2);
  assert.equal(w.option("p2", "healthRegenAmount"), 0.05);
});

test("other variations do not modify natural health regeneration", () => {
  const w = createWorld();
  w.setVariation("default");
  w.addPlayer("p1", "p1");
  w.callbacks.api.setClientOption("p1", "healthRegenAmount", 0.3);
  w.callbacks.onPlayerJoin("p1");
  assert.equal(w.option("p1", "healthRegenAmount"), 0.3);
  w.removePlayer("p1");
  assert.equal(w.option("p1", "healthRegenAmount"), 0.3);
});

function assertSafeSpawn(w, pos) {
  assert.ok(Array.isArray(pos)); const [x,y,z] = pos;
  assert.ok((x-340)**2+(z-98)**2 <= 50**2, `out of range: ${pos}`);
  assert.ok(y >= 27 && y <= 91);
  assert.equal(w.callbacks.api.getBlock(Math.floor(x),y,Math.floor(z)),"Air");
  assert.equal(w.callbacks.api.getBlock(Math.floor(x),y+1,Math.floor(z)),"Air");
}
test("random Snowball Fight spawns are inside radius 50 and check both feet and head", () => {
  const w = createWorld(); w.setVariation("snowball_fight");
  w.state.blocks.set("340,27,98","Stone"); w.state.blocks.set("340,28,98","Stone");
  join(w,"p1"); w.advance(0); assert.deepEqual(w.state.players.get("p1").pos,[340.5,29,98.5]);
  assertSafeSpawn(w,w.state.players.get("p1").pos);
  w.state.blocks.set("340,29,98","Air"); w.state.blocks.set("340,30,98","Stone");
  assert.deepEqual(Array.from(w.callbacks.onRespawnRequest("p1")),[340.5,31,98.5]);
  const positions = new Set();
  for (let i=1;i<=30;i++) {
    w.state.random = i / 31;
    const pos = Array.from(w.callbacks.onRespawnRequest("p1"));
    assertSafeSpawn(w,pos); positions.add(pos.join(","));
  }
  assert.ok(positions.size >= 20);
});

test("unavailable or unsafe columns delay spawning and retry, including engine respawns", () => {
  const w = createWorld(); w.setVariation("snowball_fight");
  for (let x=9;x<=12;x++) for (let z=1;z<=4;z++) w.state.unloadedChunks.add([x,0,z].join(","));
  join(w,"p1"); join(w,"p2");
  assert.deepEqual(w.state.players.get("p1").pos,[99,99,99]);
  w.advance(30_000); assert.match(lives(w,"p1"),/Starting soon/);
  assert.equal(hit(w,"p1","p2"),"preventDamage");
  w.state.unloadedChunks.clear(); w.advance(1000);
  assertSafeSpawn(w,w.state.players.get("p1").pos); assert.equal(hit(w,"p1","p2"),150);
  w.callbacks.onAttemptKillPlayer("p2"); w.state.players.get("p2").alive = false;
  for (let x=9;x<=12;x++) for (let z=1;z<=4;z++) w.state.unloadedChunks.add([x,0,z].join(","));
  assert.equal(w.callbacks.onRespawnRequest("p2"),true); w.advance(1000);
  assert.equal(w.state.players.get("p2").alive,false);
  w.state.unloadedChunks.clear(); w.state.failForceRespawnFor.add("p2"); w.advance(1000);
  assert.equal(w.state.players.get("p2").alive,false);
  w.state.failForceRespawnFor.clear(); w.advance(1000);
  assert.equal(w.state.players.get("p2").alive,true); assertSafeSpawn(w,w.state.players.get("p2").pos);
  assert.equal(inventory(w,"p2")[0].item,"Snowball Launcher");
});

test("round start moves every player to a freshly checked spawn instead of the centre block", () => {
  const w = setup(2); w.state.blocks.set("340,27,98","Stone");
  w.advance(30_000);
  for (const id of ["p1","p2"]) { assertSafeSpawn(w,w.state.players.get(id).pos); assert.equal(w.state.players.get(id).pos[1],28); }
  assert.equal(hit(w,"p1","p2"),150);
});

test("blocked columns are bounded and a failed teleport retries without starting a round", () => {
  const w = createWorld(); w.setVariation("snowball_fight");
  const columns = new Set(["340,98"]);
  for (let attempt=12;attempt<24;attempt++) {
    const radius=50*(attempt-11)/12, angle=attempt*2.3999632297;
    const x=Math.floor(340+radius*Math.cos(angle)), z=Math.floor(98+radius*Math.sin(angle));
    if ((x+.5-340)**2+(z+.5-98)**2<=2500) columns.add([x,z].join(","));
  }
  for (const column of columns) { const [x,z]=column.split(",").map(Number); for (let y=27;y<=92;y++) w.state.blocks.set([x,y,z].join(","),"Stone"); }
  join(w,"p1"); assert.deepEqual(w.state.players.get("p1").pos,[99,99,99]);
  w.state.blocks.clear(); w.state.failPlayerPositionFor.add("p1");
  join(w,"p2"); w.advance(30_000); assert.match(lives(w,"p1"),/Starting soon/);
  w.state.failPlayerPositionFor.clear(); w.advance(1000);
  assertSafeSpawn(w,w.state.players.get("p1").pos); assert.equal(hit(w,"p1","p2"),150);
});

test("a head block in an unloaded chunk cannot be used as a safe spawn", () => {
  const w=createWorld(); w.setVariation("snowball_fight");
  for(let y=27;y<=30;y++) w.state.blocks.set([340,y,98].join(","),"Stone");
  w.state.unloadedChunks.add("10,1,3");
  join(w,"p1"); w.advance(0);
  const pos=w.state.players.get("p1").pos;
  assertSafeSpawn(w,pos); assert.notDeepEqual(pos,[340.5,31,98.5]);
});
