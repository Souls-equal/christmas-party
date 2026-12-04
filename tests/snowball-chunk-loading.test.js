import test from "node:test";
import assert from "node:assert/strict";
import { createWorld as originalWorld } from "../tests-v1/support/harness.js";
import { createWorld as newWorld } from "./support/harness.js";

const versions = [
  ["original", originalWorld, [-878,1052,1057]],
  ["new", newWorld, [340.5,27,98.5]],
];
const chunk = (x,y,z) => [Math.floor(x/32),Math.floor(y/32),Math.floor(z/32)].join(",");

// Model an engine that only loads a chunk after getBlock and a subsequent
// tick. Teleports / forceRespawn are rejected if they happen too early.
function simulatedLoading(make) {
  const w = make(); w.setVariation("snowball_fight");
  const api = w.callbacks.api, originalGet = api.getBlock, originalSet = api.setPosition;
  const originalRespawn = api.forceRespawn;
  const requested = new Map(), pending = new Set(), teleports = [];
  let tick = 0;
  api.getBlock = (x,y,z) => {
    const key = chunk(x,y,z);
    if (!requested.has(key) || w.state.unloadedChunks.has(key)) { requested.set(key,tick); pending.add(key); }
    return originalGet(x,y,z);
  };
  function verify(pos) {
    const key = chunk(...pos), requestedAt = requested.get(key);
    assert.notEqual(requestedAt, undefined, `chunk ${key} was not requested`);
    assert.ok(requestedAt < tick, `chunk ${key} used in the same tick as its request`);
    assert.ok(!w.state.unloadedChunks.has(key), `chunk ${key} not loaded`);
    teleports.push(Array.from(pos));
  }
  api.setPosition = (id,...pos) => { verify(pos); return originalSet(id,...pos); };
  api.forceRespawn = (id,pos) => { verify(pos); return originalRespawn(id,pos); };
  return {
    w, requested, teleports,
    advance(ms, load = true) {
      tick++;
      if (load) { for (const key of pending) w.state.unloadedChunks.delete(key); pending.clear(); }
      w.advance(ms);
    },
  };
}

for (const [name, make, expected] of versions) {
  test(`${name}: arrival requests chunks before teleporting and waits until a later tick`, () => {
    const t = simulatedLoading(make), {w, requested, teleports} = t;
    if (name === "original") w.state.unloadedChunks.add(chunk(...expected));
    else for (let x=9;x<=12;x++) for(let y=0;y<=2;y++) for(let z=1;z<=4;z++) w.state.unloadedChunks.add([x,y,z].join(","));
    w.addPlayer("p1","Player"); w.callbacks.onPlayerJoin("p1");
    assert.ok(requested.has(chunk(...expected)));
    assert.deepEqual(w.state.players.get("p1").pos,[99,99,99]);
    assert.equal(teleports.length,0);
    t.advance(0, false); // the engine hasn't completed loading yet
    assert.deepEqual(w.state.players.get("p1").pos,[99,99,99]);
    assert.equal(teleports.length,0);
    t.advance(1000);
    assert.deepEqual(w.state.players.get("p1").pos,expected);
    assert.equal(teleports.length,1);
  });

  test(`${name}: unavailable respawn chunks are requested and retried after a tick`, () => {
    const t = simulatedLoading(make), {w, teleports} = t;
    w.addPlayer("p1","Player"); w.callbacks.onPlayerJoin("p1"); t.advance(0);
    w.callbacks.onAttemptKillPlayer("p1"); w.state.players.get("p1").alive = false;
    if (name === "original") w.state.unloadedChunks.add(chunk(...expected));
    else for (let x=9;x<=12;x++) for(let y=0;y<=2;y++) for(let z=1;z<=4;z++) w.state.unloadedChunks.add([x,y,z].join(","));
    assert.equal(w.callbacks.onRespawnRequest("p1"),true);
    t.advance(1000,false); assert.equal(w.state.players.get("p1").alive,false);
    t.advance(1000); assert.equal(w.state.players.get("p1").alive,true);
    assert.equal(teleports.length,2);
  });
}

for (const [name, make, expected] of versions) {
  test(`${name}: a later arrival requests its destination again and waits a tick`, () => {
    const w=make(); w.setVariation("snowball_fight");
    const api=w.callbacks.api, get=api.getBlock, calls=[];
    api.getBlock=(x,y,z) => { calls.push(chunk(x,y,z)); return get(x,y,z); };
    w.addPlayer("p1","Player"); w.callbacks.onPlayerJoin("p1"); w.advance(0);
    calls.length=0;
    w.addPlayer("p2","Player 2"); w.callbacks.onPlayerJoin("p2");
    assert.ok(calls.includes(chunk(...expected)));
    assert.deepEqual(w.state.players.get("p2").pos,[99,99,99]);
    w.advance(0); assert.deepEqual(w.state.players.get("p2").pos,expected);
  });
}

for (const [name, make, expected] of versions) {
  test(`${name}: countdown cannot start until both destination chunks are loaded`, () => {
    const t=simulatedLoading(make), {w}=t;
    if(name === "original") w.state.unloadedChunks.add(chunk(...expected));
    else for(let x=9;x<=12;x++) for(let y=0;y<=2;y++) for(let z=1;z<=4;z++) w.state.unloadedChunks.add([x,y,z].join(","));
    for(const id of ["p1","p2"]) { w.addPlayer(id,id); w.callbacks.onPlayerJoin(id); }
    t.advance(0,false); t.advance(30_000,false);
    assert.equal(w.callbacks.onPlayerDamagingOtherPlayer("p1","p2",10,"Snowball","Body","db-p1",{cause:"Projectile"}),"preventDamage");
    assert.deepEqual(w.state.players.get("p1").pos,[99,99,99]);
    t.advance(1000);
    assert.equal(w.callbacks.onPlayerDamagingOtherPlayer("p1","p2",10,"Snowball","Body","db-p1",{cause:"Projectile"}),150);
  });

  test(`${name}: chunk request errors are retried after the API recovers`, () => {
    const w=make(); w.setVariation("snowball_fight");
    const api=w.callbacks.api, get=api.getBlock;
    api.getBlock=() => { throw new Error("temporary chunk error"); };
    w.addPlayer("p1","Player"); w.callbacks.onPlayerJoin("p1"); w.advance(0);
    assert.deepEqual(w.state.players.get("p1").pos,[99,99,99]);
    api.getBlock=get;
    w.advance(1000); assert.deepEqual(w.state.players.get("p1").pos,[99,99,99]);
    w.advance(1000); assert.deepEqual(w.state.players.get("p1").pos,expected);
  });
}

for (const [name, make, expected] of versions) {
  test(`${name}: failed forceRespawn is retried without losing the player`, () => {
    const w=make(); w.setVariation("snowball_fight");
    w.addPlayer("p1","Player"); w.callbacks.onPlayerJoin("p1"); w.advance(0);
    w.callbacks.onAttemptKillPlayer("p1"); w.state.players.get("p1").alive=false;
    if(name === "original") w.state.unloadedChunks.add(chunk(...expected));
    else for(let x=9;x<=12;x++) for(let y=0;y<=2;y++) for(let z=1;z<=4;z++) w.state.unloadedChunks.add([x,y,z].join(","));
    assert.equal(w.callbacks.onRespawnRequest("p1"),true);
    w.state.unloadedChunks.clear();
    const api=w.callbacks.api, force=api.forceRespawn;
    api.forceRespawn=() => { throw new Error("temporary respawn failure"); };
    w.advance(1000); assert.equal(w.state.players.get("p1").alive,false);
    api.forceRespawn=force; w.advance(1000);
    assert.equal(w.state.players.get("p1").alive,true);
    assert.deepEqual(w.state.players.get("p1").pos,expected);
  });

  test(`${name}: spectator confinement waits for a reloaded centre chunk`, () => {
    const w=make(); w.setVariation("snowball_fight");
    for(const id of ["p1","p2"]) { w.addPlayer(id,id); w.callbacks.onPlayerJoin(id); }
    w.advance(0); w.advance(30_000);
    w.addPlayer("late","Late"); w.callbacks.onPlayerJoin("late"); w.advance(0);
    assert.equal(w.state.gamemodes.get("late"),"spectator");
    const centre=name === "original" ? expected : [340,27,98];
    const distant=[centre[0]+351,centre[1],centre[2]];
    w.setPosition("late",distant); w.state.unloadedChunks.add(chunk(...centre));
    w.advance(0); assert.deepEqual(w.state.players.get("late").pos,distant);
    w.state.unloadedChunks.clear(); w.advance(0);
    assert.deepEqual(w.state.players.get("late").pos,centre);
  });
}
