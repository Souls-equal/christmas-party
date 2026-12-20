import test from "node:test";
import assert from "node:assert/strict";
import { createPodium } from "../runtime/podium.js";
function setup() {
  const meshes = new Map(), tags = [], options = { scanFails: false, listFails: false, loaded: true };
  let next=0;
  const api = {
    log() {}, getPlayerIds: () => [], getMobIds() { if (options.listFails) throw Error("list"); return []; },
    isBlockInLoadedChunk: () => options.loaded,
    getEntitiesInRect(a,b) { if (options.scanFails) throw Error("scan"); return [...meshes].filter(([,m])=>m.pos.every((v,i)=>v>=a[i]&&v<=b[i])).map(([id])=>id); },
    getEntityName: id => meshes.get(id).name,
    attemptCreateMeshEntity(type, opts, name) { const id="mesh"+next++; meshes.set(id,{name, pos:[0,0,0]}); return id; },
    updateMeshEntity() {}, setPosition(id,...pos) { meshes.get(id).pos=pos; },
    setTargetedPlayerSettingForEveryone(id,key,value) { if (key === "nameTagInfo") tags.push([id,value]); },
    setEntityRotation() {}, deleteMeshEntity(id) { return meshes.delete(id); },
  };
  const config={ gameId:"ice_floor", positions:[[1,2,3],[4,5,6],[7,8,9]], yaw:0 };
  const make=()=>createPodium(api,config,()=>null);
  return {meshes,tags,options,config,make};
}
const top=[{id:"a",name:"Alice",score:100,wins:2},{id:"b",name:"Bob",score:80,wins:1}];
test("shows isolated standings with points and wins; reuses owned meshes after reload",()=>{
  const t=setup(), p=t.make();p.ensure(top);p.ensure(top);assert.equal(t.meshes.size,2);
  assert.match(t.tags[0][1].subtitle[0].str,/100 points · 2 wins/);
  t.make().ensure(top);assert.equal(t.meshes.size,2);
  p.ensure(top.slice(0,1));assert.equal(t.meshes.size,1);
});
test("does not create statues when scans, lists or chunks are unavailable",()=>{
  const t=setup(), p=t.make();t.options.loaded=false;p.ensure(top);assert.equal(t.meshes.size,0);
  t.options.loaded=true;t.options.listFails=true;p.ensure(top);assert.equal(t.meshes.size,0);
  t.options.listFails=false;t.options.scanFails=true;p.ensure(top);assert.equal(t.meshes.size,0);
});
test("does not delete other entities from the podium area",()=>{
  const t=setup();t.meshes.set("other",{name:"unrelated",pos:[1,2,3]});const p=t.make();p.ensure(top);assert.equal(t.meshes.size,3);p.ensure([]);
  assert.deepEqual([...t.meshes.keys()],["other"]);
});
