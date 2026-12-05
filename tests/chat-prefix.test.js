import test from "node:test";
import assert from "node:assert/strict";
import { createWorld as oldWorld } from "../tests-v1/support/harness.js";
import { createWorld as newWorld, visibleText } from "./support/harness.js";

for (const [version, make] of [["original", oldWorld], ["new", newWorld]]) {
  const broadcasts = w => w.state.messages.filter(([recipient]) => recipient === "*").map(([, message]) => message);
  test(`${version}: owner and developer broadcast recomposed styled chat, others remain native`, () => {
    const w=make();
    for (const [id,name] of [["owner","K4miNoK4mi"],["dev","EPICOO00000"],["other","Player"],["copy","K4miNoK4miFake"],["case","epicoo00000"]]) {
      w.addPlayer(id,name); w.callbacks.onPlayerJoin(id);
    }
    const before=broadcasts(w).length;
    assert.equal(w.callbacks.onPlayerChat("owner","Hello!","global"),false);
    assert.equal(w.callbacks.onPlayerChat("dev","Hi!","global"),false);
    const [owner,dev]=broadcasts(w).slice(before);
    assert.equal(broadcasts(w).length,before+2);
    assert.equal(visibleText(owner),"[OWNER] K4miNoK4mi: Hello!"); assert.equal(owner[0].style.color,"#FFD76A");
    assert.equal(visibleText(dev),"[DEV] EPICOO00000: Hi!"); assert.equal(dev[0].style.color,"#A4EBFF");
    assert.equal(owner[0].style.fontWeight,"bold"); assert.equal(dev[0].style.fontWeight,"bold");
    assert.equal(owner[1].style.color,"white"); assert.equal(owner[2].style.color,"white");
    for (const id of ["other","copy","case"]) assert.equal(w.callbacks.onPlayerChat(id,"Hello!"),undefined);
    assert.equal(broadcasts(w).length,before+2);
    w.setVariation("ice_floor");
    assert.equal(w.callbacks.onPlayerChat("owner","Still here","team"),false);
    assert.equal(visibleText(broadcasts(w).at(-1)),"[OWNER] K4miNoK4mi: Still here");
    assert.equal(w.callbacks.onPlayerChat("dev","x"),false);
    assert.equal(visibleText(broadcasts(w).at(-1)),"[DEV] EPICOO00000: x");
  });

  test(`${version}: factory commands remain private and normal tagged chat still broadcasts`, () => {
    const w=make(); w.setVariation("gift_factory");
    w.addPlayer("owner","K4miNoK4mi"); w.callbacks.onPlayerJoin("owner");
    w.addPlayer("dev","EPICOO00000"); w.callbacks.onPlayerJoin("dev");
    const before=broadcasts(w).length;
    assert.equal(w.callbacks.onPlayerChat("owner","!box"),false);
    assert.equal(w.callbacks.onPlayerChat("dev","!reset"),false);
    assert.match(w.text("owner"),/CURRENT GIFT/); assert.match(w.text("dev"),/RESET/);
    w.advance(30_000);
    assert.equal(w.callbacks.onPlayerChat("owner","  !BoX  "),false);
    assert.equal(w.callbacks.onPlayerChat("dev","!reset"),false);
    assert.match(w.text("dev"),/factory progress was reset/);
    assert.equal(broadcasts(w).length,before);
    assert.equal(w.callbacks.onPlayerChat("owner","hello"),false);
    assert.equal(w.callbacks.onPlayerChat("dev","hello"),false);
    assert.equal(visibleText(broadcasts(w)[before]),"[OWNER] K4miNoK4mi: hello");
    assert.equal(visibleText(broadcasts(w)[before+1]),"[DEV] EPICOO00000: hello");
  });

  test(`${version}: failed name lookup or broadcast falls back to native chat`, () => {
    const w=make(); w.addPlayer("p1","K4miNoK4mi"); w.callbacks.onPlayerJoin("p1");
    const api=w.callbacks.api, name=api.getEntityName;
    api.getEntityName=()=>{ throw new Error("name unavailable"); };
    assert.doesNotThrow(() => w.callbacks.onPlayerChat("p1","hello"));
    assert.equal(w.callbacks.onPlayerChat("p1","hello"),undefined);
    assert.ok(w.state.logs.some(line=>line.includes("chat prefix") && line.includes("name unavailable")));
    api.getEntityName=name;
    api.broadcastMessage=()=>{ throw new Error("broadcast unavailable"); };
    assert.equal(w.callbacks.onPlayerChat("p1","hello"),undefined);
    assert.ok(w.state.logs.some(line=>line.includes("chat prefix") && line.includes("broadcast unavailable")));
  });
}
