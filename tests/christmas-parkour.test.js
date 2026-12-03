import test from "node:test";
import assert from "node:assert/strict";
import { createWorld } from "./support/harness.js";

function setup() {
  const w = createWorld(); w.setVariation("christmas_parkour");
  w.addPlayer("p1", "Player1"); w.callbacks.onPlayerJoin("p1"); return w;
}
function block(w,x,z = 2076) { return w.callbacks.api.getBlock(x,1001,z); }
function approach(w,id = "p1",x = 2082) { w.setPosition(id,[x,1002,2076]); w.advance(250); }

test("spawn and progressively generated 2x1x2 platforms disappear 3.5 seconds after creation", () => {
  const w = setup(); assert.deepEqual(w.state.players.get("p1").pos,[2075.5,1002,2072.5]);
  w.advance(1); assert.equal(w.state.blockWrites.length,0);
  approach(w); assert.equal(w.state.blockWrites.length,16);
  for (let i = 0; i < 4; i++) for (const dx of [0,1]) for (const dz of [0,1]) {
    assert.equal(block(w,2095+i*4+dx,2076+dz),i % 2 ? "Green Wool" : "Red Wool");
  }
  assert.equal(block(w,2097),"Air"); assert.equal(block(w,2111),"Air");
  w.advance(3499); assert.equal(block(w,2095),"Red Wool");
  w.advance(1); for (let i = 0; i < 4; i++) assert.equal(block(w,2095+i*4),"Air");
  w.advance(999); assert.equal(block(w,2095),"Air");
  w.advance(250); assert.equal(block(w,2095),"Red Wool");
  w.setPosition("p1",[2111,1002,2076]); w.advance(250);
  assert.equal(block(w,2111),"Red Wool"); assert.equal(block(w,2123),"Green Wool");
  w.advance(3250); assert.equal(block(w,2095),"Air"); assert.equal(block(w,2111),"Red Wool");
  w.advance(250); assert.equal(block(w,2111),"Air");
});

test("platforms and their creation times are shared by players; leaving cleans up only after last player", () => {
  const w = setup(); approach(w); w.addPlayer("p2","P2"); w.callbacks.onPlayerJoin("p2");
  approach(w,"p2"); assert.equal(w.state.blockWrites.length,16);
  w.removePlayer("p1"); assert.equal(block(w,2095),"Red Wool");
  w.removePlayer("p2"); assert.equal(block(w,2095),"Air"); assert.equal(block(w,2107),"Air");
});

test("other variations are untouched and far or unreadable players do not generate platforms", () => {
  const w = setup(); w.setPosition("p1",[2095,1002,2200]); w.advance(250); assert.equal(w.state.blockWrites.length,0);
  w.setPosition("p1",[2095,980,2076]); w.advance(250); assert.equal(w.state.blockWrites.length,0);
  w.setPosition("p1",[2095,1002,2076]); w.state.failPositionReadsFor.add("p1"); w.advance(250); assert.equal(w.state.blockWrites.length,0);
  w.state.failPositionReadsFor.clear(); w.advance(250); assert.equal(w.state.blockWrites.length,16);
  const other = createWorld(); other.setVariation("christmas_parkour"); other.addPlayer("p1","P1"); other.callbacks.onPlayerJoin("p1");
  other.setPosition("p1",[2095,1002,2076]); other.setVariation("default"); other.advance(4000);
  assert.equal(other.state.blockWrites.length,0);
});

test("occupied and unloaded cells are not replaced, and generation retries when available", () => {
  const w = setup(); w.state.blocks.set("2095,1001,2076","Stone");
  w.state.unloadedNpcPositions.add("2099,1001,2076"); approach(w);
  assert.equal(block(w,2095),"Stone"); assert.equal(block(w,2096),"Air"); assert.equal(block(w,2099),"Unloaded");
  assert.equal(block(w,2103),"Red Wool");
  w.state.blocks.set("2095,1001,2076","Air"); w.state.unloadedNpcPositions.clear(); w.advance(250);
  assert.equal(block(w,2095),"Red Wool"); assert.equal(block(w,2099),"Green Wool");
  w.state.blocks.set("2095,1001,2076","Stone"); w.advance(3500);
  assert.equal(block(w,2095),"Stone"); assert.equal(block(w,2096),"Air");
});

test("partial build and failed or unloaded cleanup are retried safely", () => {
  const w = setup(); w.state.failedBlockWrites.add("2096,1001,2076"); approach(w);
  assert.equal(block(w,2095),"Red Wool"); assert.equal(block(w,2096),"Air");
  w.advance(1); assert.equal(block(w,2095),"Air");
  w.state.failedBlockWrites.clear(); w.advance(1000); assert.equal(block(w,2095),"Red Wool");
  w.state.failedBlockWrites.add("2095,1001,2076"); w.state.unloadedNpcPositions.add("2096,1001,2076");
  w.advance(3500); assert.equal(block(w,2095),"Red Wool"); assert.equal(block(w,2095,2077),"Air");
  w.state.failedBlockWrites.clear(); w.state.unloadedNpcPositions.clear(); w.advance(1);
  assert.equal(block(w,2095),"Air"); assert.equal(block(w,2096),"Air");
  assert.ok(w.state.logs.some(line => line.includes("[Christmas Parkour] build")));
  assert.ok(w.state.logs.some(line => line.includes("[Christmas Parkour] cleanup")));
});

test("onClose removes currently generated blocks without touching changed terrain", () => {
  const w = setup(); approach(w); w.state.blocks.set("2095,1001,2076","Stone"); w.callbacks.onClose();
  assert.equal(block(w,2095),"Stone"); assert.equal(block(w,2096),"Air"); assert.equal(block(w,2107),"Air");
});
