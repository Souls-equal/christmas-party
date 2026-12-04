import test from "node:test";
import assert from "node:assert/strict";
import { createWorld as oldWorld } from "../tests-v1/support/harness.js";
import { createWorld as newWorld, visibleText } from "./support/harness.js";

for (const [version, make] of [["original", oldWorld], ["new", newWorld]]) {
  test(`${version}: owner and developer get native styled chat prefixes, others stay unchanged`, () => {
    const w=make();
    for (const [id,name] of [["owner","K4miNoK4mi"],["dev","EPICOO00000"],["other","Player"],["copy","K4miNoK4miFake"],["case","epicoo00000"]]) {
      w.addPlayer(id,name); w.callbacks.onPlayerJoin(id);
    }
    const before=w.state.messages.length;
    const owner=w.callbacks.onPlayerChat("owner","Hello!","global");
    const dev=w.callbacks.onPlayerChat("dev","Hi!","global");
    assert.equal(visibleText(owner),"[OWNER] "); assert.equal(owner[0].style.color,"#FFD76A");
    assert.equal(visibleText(dev),"[DEV] "); assert.equal(dev[0].style.color,"#A4EBFF");
    assert.equal(owner[0].style.fontWeight,"bold"); assert.equal(dev[0].style.fontWeight,"bold");
    for (const id of ["other","copy","case"]) assert.equal(w.callbacks.onPlayerChat(id,"Hello!"),undefined);
    assert.equal(w.state.messages.length,before); // Native chat delivers the original message.
    w.setVariation("ice_floor");
    assert.equal(visibleText(w.callbacks.onPlayerChat("owner","Still here")),"[OWNER] ");
  });

  test(`${version}: factory commands remain private and normal tagged chat still works`, () => {
    const w=make(); w.setVariation("gift_factory");
    w.addPlayer("owner","K4miNoK4mi"); w.callbacks.onPlayerJoin("owner");
    w.addPlayer("dev","EPICOO00000"); w.callbacks.onPlayerJoin("dev");
    assert.equal(w.callbacks.onPlayerChat("owner","!box"),false);
    assert.equal(w.callbacks.onPlayerChat("dev","!reset"),false);
    assert.match(w.text("owner"),/CURRENT GIFT/); assert.match(w.text("dev"),/RESET/);
    assert.equal(visibleText(w.callbacks.onPlayerChat("owner","hello")),"[OWNER] ");
    assert.equal(visibleText(w.callbacks.onPlayerChat("dev","hello")),"[DEV] ");
  });

  test(`${version}: failed player-name lookup does not suppress the native chat`, () => {
    const w=make(); w.addPlayer("p1","K4miNoK4mi"); w.callbacks.onPlayerJoin("p1");
    w.callbacks.api.getEntityName=()=>{ throw new Error("name unavailable"); };
    assert.doesNotThrow(() => w.callbacks.onPlayerChat("p1","hello"));
    assert.equal(w.callbacks.onPlayerChat("p1","hello"),undefined);
    assert.ok(w.state.logs.some(line=>line.includes("chat prefix") && line.includes("name unavailable")));
  });
}
