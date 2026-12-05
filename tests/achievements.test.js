import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import * as esbuild from "esbuild";
import { createWorld as oldWorld } from "../tests-v1/support/harness.js";
import { createWorld as newWorld, visibleText } from "./support/harness.js";
import { MINIGAMES } from "../src-v2/config.js";

const CATEGORY = "achievements", KEY = "cp.achievements", PENDING = "cp.pendingWins";
const versions = [["original", oldWorld, "src"], ["new", newWorld, "src-v2"]];
const tile = (w,id,key) => w.state.shopItems.get([id,CATEGORY,key].join("|"));
const data = (w,id) => JSON.parse(w.playerDb(id,KEY) || '{"wins":{},"bestScore":0}');
function add(w,id) { w.addPlayer(id,id); w.callbacks.onPlayerJoin(id); }
// Exercise the actual roundResults module with the same fake Bloxd API.
function attachRoundFactory(w, root) {
  const result = esbuild.buildSync({ stdin: { contents: `import { createRound } from "./${root}/game/roundResults.js"; globalThis.makeTestRound = createRound;`, resolveDir: process.cwd(), sourcefile: "test-entry.js" }, bundle: true, write: false, format: "iife", platform: "browser" });
  vm.runInContext(result.outputFiles[0].text, w.callbacks);
}

for (const [name, make, root] of versions) {
  test(`${name}: shop shows three squared tiers per challenge, privately and without purchases`, () => {
    const w=make(); add(w,"p1"); add(w,"p2");
    assert.equal(w.state.shopCategories.get("p1|achievements").customTitle,"Achievements");
    const all=[...w.state.shopItems].filter(([key]) => key.startsWith("p1|achievements|"));
    assert.equal(all.length,30);
    for(const [,item] of all) assert.equal(item.canBuy,false);
    for(const [key,values] of [["total",[5,25,625]],["score",[10,100,10000]], ...MINIGAMES.map(g => [g.id,[3,9,81]])]) {
      for(let i=0;i<3;i++) assert.match(visibleText(tile(w,"p1",`${key}-${i+1}`).description), new RegExp(`0 / ${values[i]}\\nIn progress`));
    }
    w.api.setScore("p1",120); w.callbacks.onPlayerToggledShopMenu("p1",true);
    assert.match(visibleText(tile(w,"p1","score-1").description),/10 \/ 10\nCompleted/);
    assert.match(visibleText(tile(w,"p1","score-2").description),/100 \/ 100\nCompleted/);
    assert.match(visibleText(tile(w,"p1","score-3").description),/120 \/ 10000\nIn progress/);
    assert.match(visibleText(tile(w,"p2","score-1").description),/0 \/ 10\nIn progress/);
    w.api.setScore("p1",0); w.advance(1000);
    assert.equal(data(w,"p1").bestScore,120);
    assert.match(visibleText(tile(w,"p1","score-2").description),/Completed/);
    // The shop never handles these as a purchase or grants a reward.
    const before=w.state.inventories.get("p1");
    w.callbacks.onPlayerBoughtShopItem("p1",CATEGORY,"total-1",{},"");
    assert.deepEqual(w.state.inventories.get("p1"),before);
  });

  test(`${name}: existing scores initialize achievements; failure retries without overwriting progress`, () => {
    const w=make(); w.addPlayer("p1","Player");
    w.state.playerDb.set("p1",new Map([["cp.score",110],[KEY,JSON.stringify({wins:{snow_race:4},bestScore:20})]]));
    w.state.failShopFor.add("p1"); w.callbacks.onPlayerJoin("p1");
    assert.equal(data(w,"p1").bestScore,110); assert.equal(data(w,"p1").wins.snow_race,4);
    assert.equal(tile(w,"p1","score-1"),undefined);
    w.state.failShopFor.clear(); w.advance(1000);
    assert.match(visibleText(tile(w,"p1","snow_race-1").description),/Completed/);
    assert.match(visibleText(tile(w,"p1","snow_race-2").description),/4 \/ 9/);
    assert.match(visibleText(tile(w,"p1","score-2").description),/Completed/);
    w.state.failPlayerDbFor.add("p1"); w.callbacks.onPlayerToggledShopMenu("p1",true);
    assert.equal(data(w,"p1").wins.snow_race,4);
    w.state.failPlayerDbFor.clear(); w.advance(1000);
    assert.match(visibleText(tile(w,"p1","score-2").description),/Completed/);
  });

  test(`${name}: only an unshared first place counts, separately for every mode and once per round`, () => {
    const w=make(); add(w,"p1"); add(w,"p2"); add(w,"p3"); attachRoundFactory(w,root);
    for(const game of MINIGAMES) {
      w.setVariation(game.variation);
      const round=w.callbacks.makeTestRound(["p1","p2","p3"]);
      round.eliminate(["p3"]); round.eliminate(["p2"]); round.finish(["p1","p2","p3"]); round.finish(["p1","p2","p3"]);
      assert.equal(data(w,"p1").wins[game.id],1,game.id);
      assert.equal(data(w,"p2").wins[game.id],undefined,game.id);
      const tied=w.callbacks.makeTestRound(["p1","p2","p3"]);
      tied.eliminate(["p3"]); tied.finish(["p1","p2","p3"]);
      assert.equal(data(w,"p1").wins[game.id],1,game.id+" tie");
      assert.equal(data(w,"p2").wins[game.id],undefined,game.id+" tie");
    }
    w.callbacks.onPlayerToggledShopMenu("p1",true);
    assert.match(visibleText(tile(w,"p1","total-1").description),/5 \/ 5\nCompleted/);
    assert.match(visibleText(tile(w,"p1","total-2").description),/8 \/ 25/);
    for(const game of MINIGAMES) assert.match(visibleText(tile(w,"p1",game.id+"-1").description),/1 \/ 3/);
  });

  test(`${name}: a disconnected winner is credited on rejoining the same lobby only once`, () => {
    const w=make(); add(w,"p1"); add(w,"p2"); attachRoundFactory(w,root);
    w.setVariation("snow_race"); const round=w.callbacks.makeTestRound(["p1","p2"]);
    round.recordFinish("p1",100); round.recordFinish("p2",200); round.detach("p1");
    w.state.players.delete("p1"); round.finishRace(["p2"]);
    assert.equal(data(w,"p1").wins.snow_race,undefined);
    assert.equal(JSON.parse(w.lobbyDb(PENDING))["db-p1"].snow_race,1);
    w.addPlayer("p1","p1"); w.setVariation("default"); w.callbacks.onPlayerJoin("p1");
    assert.equal(data(w,"p1").wins.snow_race,1);
    w.callbacks.onPlayerToggledShopMenu("p1",true); w.advance(3000);
    assert.equal(data(w,"p1").wins.snow_race,1);
  });
}

for (const [name, make] of versions) {
  test(`${name}: an actual Ice Floor round records one victory and updates the shop`, () => {
    const w=make(); w.setVariation("ice_floor"); add(w,"p1"); add(w,"p2");
    for(let i=0;i<80;i++) w.advance(50);
    w.advance(30_000);
    w.setPosition("p2",name === "original" ? [1088,1152,-920] : [192,1,72]); w.advance(50);
    assert.equal(data(w,"p1").wins.ice_floor,1);
    assert.equal(data(w,"p2").wins.ice_floor,undefined);
    assert.ok(data(w,"p1").bestScore >= 10);
    w.callbacks.onPlayerToggledShopMenu("p1",true);
    assert.match(visibleText(tile(w,"p1","ice_floor-1").description),/1 \/ 3/);
    assert.match(visibleText(tile(w,"p1","total-1").description),/1 \/ 5/);
    assert.match(visibleText(tile(w,"p1","score-1").description),/Completed/);
  });

  test(`${name}: a real tied Gift Factory round gives no victory`, () => {
    const w=make(); w.setVariation("gift_factory"); add(w,"p1"); add(w,"p2");
    w.advance(30_000); w.advance(300_000);
    assert.equal(data(w,"p1").wins.gift_factory,undefined);
    assert.equal(data(w,"p2").wins.gift_factory,undefined);
    assert.equal(w.playerDb("p1","cp.score"),15);
  });

  test(`${name}: failed win saves are queued then retried while the winner stays online`, () => {
    const w=make(); w.setVariation("ice_floor"); add(w,"p1"); add(w,"p2");
    for(let i=0;i<80;i++) w.advance(50);
    w.advance(30_000); w.state.failPlayerDbFor.add("p1");
    w.setPosition("p2",name === "original" ? [1088,1152,-920] : [192,1,72]); w.advance(50);
    assert.equal(JSON.parse(w.lobbyDb(PENDING))["db-p1"].ice_floor,1);
    w.state.failPlayerDbFor.clear(); w.advance(1000);
    assert.equal(data(w,"p1").wins.ice_floor,1);
    w.advance(3000); assert.equal(data(w,"p1").wins.ice_floor,1);
  });
}

for (const [name, make] of versions) {
  test(`${name}: wins survive concurrent temporary player and lobby database failures in memory`, () => {
    const w=make(); w.setVariation("ice_floor"); add(w,"p1"); add(w,"p2");
    for(let i=0;i<80;i++) w.advance(50);
    w.advance(30_000); w.state.failPlayerDbFor.add("p1"); w.state.failLobbyDbWrites=true;
    w.setPosition("p2",name === "original" ? [1088,1152,-920] : [192,1,72]); w.advance(50);
    w.state.failPlayerDbFor.clear(); w.advance(1000);
    assert.equal(data(w,"p1").wins.ice_floor,undefined);
    w.state.failLobbyDbWrites=false; w.advance(1000);
    assert.equal(data(w,"p1").wins.ice_floor,1);
    w.advance(3000); assert.equal(data(w,"p1").wins.ice_floor,1);
  });

  test(`${name}: saved progress survives lobby changes and generated bundle reload`, () => {
    const w=make(); w.setVariation("ice_floor"); add(w,"p1"); add(w,"p2");
    for(let i=0;i<80;i++) w.advance(50);
    w.advance(30_000);
    w.setPosition("p2",name === "original" ? [1088,1152,-920] : [192,1,72]); w.advance(50);
    w.newLobby(); w.setVariation("default"); w.reload(); w.callbacks.onPlayerJoin("p1");
    assert.equal(data(w,"p1").wins.ice_floor,1);
    assert.match(visibleText(tile(w,"p1","ice_floor-1").description),/1 \/ 3/);
    assert.match(visibleText(tile(w,"p1","score-1").description),/Completed/);
  });
}

for (const [name, make, root] of versions) {
  test(`${name}: all three milestones display correctly at their exact thresholds`, () => {
    const w=make(); w.addPlayer("p1","Player");
    w.state.playerDb.set("p1",new Map([[KEY,JSON.stringify({wins:{snowball_fight:81,ice_floor:544},bestScore:10000})]]));
    w.callbacks.onPlayerJoin("p1");
    for (const key of ["total","score","snowball_fight"]) for(let tier=1;tier<=3;tier++)
      assert.match(visibleText(tile(w,"p1",`${key}-${tier}`).description),/Completed/);
    assert.match(visibleText(tile(w,"p1","gift_factory-1").description),/0 \/ 3\nIn progress/);
  });

  test(`${name}: score and race result methods count only a unique winner`, () => {
    const w=make(); add(w,"p1"); add(w,"p2"); add(w,"p3"); attachRoundFactory(w,root);
    w.setVariation("gift_factory");
    let round=w.callbacks.makeTestRound(["p1","p2","p3"]);
    round.finishByScores(new Map([["p1",3],["p2",2],["p3",2]]),["p1","p2","p3"]);
    assert.equal(data(w,"p1").wins.gift_factory,1);
    round=w.callbacks.makeTestRound(["p1","p2","p3"]);
    round.finishByScores(new Map([["p1",3],["p2",3],["p3",2]]),["p1","p2","p3"]);
    assert.equal(data(w,"p1").wins.gift_factory,1);
    assert.equal(data(w,"p2").wins.gift_factory,undefined);
    w.setVariation("snow_race");
    round=w.callbacks.makeTestRound(["p1","p2","p3"]);
    round.recordFinish("p1",100); round.recordFinish("p2",200); round.finishRace(["p1","p2","p3"]);
    assert.equal(data(w,"p1").wins.snow_race,1);
    round=w.callbacks.makeTestRound(["p1","p2","p3"]);
    round.recordFinish("p1",100); round.recordFinish("p2",100); round.finishRace(["p1","p2","p3"]);
    assert.equal(data(w,"p1").wins.snow_race,1);
    assert.equal(data(w,"p2").wins.snow_race,undefined);
  });
}

for (const [name, make] of versions) {
  test(`${name}: malformed stored achievements are not silently overwritten`, () => {
    const w=make(); w.addPlayer("p1","Player");
    w.state.playerDb.set("p1",new Map([[KEY,"not valid json"],["cp.score",150]]));
    w.callbacks.onPlayerJoin("p1"); w.api.setScore("p1",200); w.advance(1000);
    assert.equal(w.playerDb("p1",KEY),"not valid json");
    assert.equal(tile(w,"p1","score-1"),undefined);
    assert.ok(w.state.logs.some(line => line.includes("[Achievements]")));
    w.state.playerDb.get("p1").set(KEY,JSON.stringify({wins:{snow_race:2},bestScore:50}));
    w.advance(1000);
    assert.equal(data(w,"p1").wins.snow_race,2);
    assert.equal(data(w,"p1").bestScore,200);
    assert.match(visibleText(tile(w,"p1","score-2").description),/Completed/);
  });
}

for (const [name, make] of versions) {
  test(`${name}: each achievement uses a themed item or block image on every tier`, () => {
    const w=make(); add(w,"p1");
    const images = {
      total: "Snow", score: "Book", snowball_fight: "Snowball", christmas_parkour: "Updraft",
      ice_floor: "Ice", gift_rain: "Green Present", gift_factory: "Yellow Present",
      hide_seek: "Snowdash", snow_race: "White Kart", present_panic: "Red Present",
    };
    for (const [key, image] of Object.entries(images)) for (let tier=1;tier<=3;tier++) {
      assert.equal(tile(w,"p1",`${key}-${tier}`).image,image);
    }
    w.api.setScore("p1",200); w.callbacks.onPlayerToggledShopMenu("p1",true);
    for (const [key, image] of Object.entries(images)) for (let tier=1;tier<=3;tier++) {
      assert.equal(tile(w,"p1",`${key}-${tier}`).image,image);
      assert.equal(tile(w,"p1",`${key}-${tier}`).canBuy,false);
    }
  });

  test(`${name}: a rejected seasonal image falls back to Book without losing other achievements`, () => {
    const w=make(), api=w.callbacks.api, create=api.createShopItemForPlayer;
    api.createShopItemForPlayer = (id,category,key,item) => {
      if (item.image === "Green Present") throw new Error("image unavailable");
      return create(id,category,key,item);
    };
    add(w,"p1");
    for (let tier=1;tier<=3;tier++) assert.equal(tile(w,"p1",`gift_rain-${tier}`).image,"Book");
    assert.equal(tile(w,"p1","gift_factory-1").image,"Yellow Present");
    assert.equal(tile(w,"p1","score-3").image,"Book");
    assert.equal([...w.state.shopItems].filter(([key])=>key.startsWith("p1|achievements|")).length,30);
    assert.ok(w.state.logs.some(line => line.includes("shop image Green Present")));
  });
}

for (const [name, make] of versions) {
  test(`${name}: shop titles, progress, status and buttons use readable themed styling`, () => {
    const w=make(); add(w,"p1");
    for (const [key,color] of [["score-1","#FFC493"],["score-2","#DDE8F2"],["score-3","#FFD76A"]]) {
      const item=tile(w,"p1",key);
      assert.ok(Array.isArray(item.customTitle));
      assert.equal(visibleText(item.customTitle),`Score - Tier ${key.at(-1)}`);
      assert.equal(item.customTitle[1].style.color,color);
      assert.ok(Array.isArray(item.description)); assert.ok(Array.isArray(item.buyButtonText));
      assert.equal(visibleText(item.buyButtonText),"In progress");
      assert.equal(item.description.at(-1).style.color,"#FFD76A");
      assert.equal(item.canBuy,false);
    }
    w.api.setScore("p1",100); w.callbacks.onPlayerToggledShopMenu("p1",true);
    const completed=tile(w,"p1","score-2"), pending=tile(w,"p1","score-3");
    assert.equal(visibleText(completed.description),"100 / 100\nCompleted");
    assert.equal(completed.description.at(-1).style.color,"#A9F3C7");
    assert.equal(visibleText(completed.buyButtonText),"Completed");
    assert.equal(completed.buyButtonText[0].style.color,"#A9F3C7");
    assert.equal(visibleText(pending.description),"100 / 10000\nIn progress");
    assert.equal(pending.description.at(-1).style.color,"#FFD76A");
  });
}

for (const [name, make, root] of versions) {
  const helpers = (w, id) => w.state.topRightHelpers.filter(h => h.playerId === id);
  const expectHelper = (h, id) => {
    assert.equal(h.playerId, id); assert.equal(h.icon, "star");
    assert.equal(h.text, "New achievement!\nCheck in the shop.");
    assert.equal(JSON.stringify(h.opts), JSON.stringify({ color:"#F95A5B", duration:5, fontSize:"20px", height:160, width:300 }));
  };
  test(`${name}: only newly crossed score milestones send the requested private helper`, () => {
    const w=make(); add(w,"p1"); add(w,"p2");
    w.api.setScore("p1",9); assert.equal(w.state.topRightHelpers.length,0);
    w.api.setScore("p1",10); assert.equal(helpers(w,"p1").length,1); expectHelper(helpers(w,"p1")[0],"p1");
    assert.equal(helpers(w,"p2").length,0);
    w.api.setScore("p1",9); w.api.setScore("p1",10);
    w.callbacks.onPlayerToggledShopMenu("p1",true); w.advance(3000);
    assert.equal(helpers(w,"p1").length,1);
    w.api.setScore("p1",10000); assert.equal(helpers(w,"p1").length,3);
    for (const h of helpers(w,"p1")) expectHelper(h,"p1");
    w.removePlayer("p1"); add(w,"p1"); w.callbacks.onPlayerToggledShopMenu("p1",true); w.advance(2000);
    assert.equal(helpers(w,"p1").length,3);
  });

  test(`${name}: old progress on join and shop refresh never announce past completions`, () => {
    const w=make(); w.addPlayer("p1","p1");
    w.state.playerDb.set("p1",new Map([[KEY,JSON.stringify({wins:{snow_race:81},bestScore:10})],["cp.score",10000]]));
    w.callbacks.onPlayerJoin("p1"); w.callbacks.onPlayerToggledShopMenu("p1",true); w.advance(2000);
    assert.equal(helpers(w,"p1").length,0); assert.equal(data(w,"p1").bestScore,10000);
  });

  test(`${name}: win and total milestones notify only the winner, once per new achievement`, () => {
    const w=make(); w.setVariation("ice_floor"); w.addPlayer("p1","p1");
    w.state.playerDb.set("p1",new Map([[KEY,JSON.stringify({wins:{ice_floor:2,snow_race:2},bestScore:10000})],["cp.score",10000]]));
    w.callbacks.onPlayerJoin("p1"); add(w,"p2");
    for(let i=0;i<80;i++) w.advance(50);
    w.advance(30_000); w.setPosition("p2",name === "original" ? [1088,1152,-920] : [192,1,72]); w.advance(50);
    assert.equal(helpers(w,"p1").length,2); for (const h of helpers(w,"p1")) expectHelper(h,"p1");
    // p2 may earn a score achievement for placement, but never the winner's wins.
    assert.equal(data(w,"p2").wins.ice_floor,undefined);
    w.callbacks.onPlayerToggledShopMenu("p1",true); w.advance(2000);
    assert.equal(helpers(w,"p1").length,2);
  });

  test(`${name}: pending offline wins and score notify on recovery, not again afterwards`, () => {
    const w=make(); w.addPlayer("p1","p1");
    w.state.playerDb.set("p1",new Map([[KEY,JSON.stringify({wins:{snow_race:2},bestScore:0})],["cp.score",0]]));
    w.state.lobbyDb.set(PENDING,JSON.stringify({"db-p1":{snow_race:1}}));
    w.state.lobbyDb.set("cp.pendingScores",JSON.stringify({"db-p1":10}));
    w.callbacks.onPlayerJoin("p1");
    assert.equal(helpers(w,"p1").length,2); for (const h of helpers(w,"p1")) expectHelper(h,"p1");
    w.callbacks.onPlayerToggledShopMenu("p1",true); w.advance(2000); w.removePlayer("p1"); add(w,"p1");
    assert.equal(helpers(w,"p1").length,2);
  });

  test(`${name}: failed score persistence is retried without opening the shop`, () => {
    const w=make(); add(w,"p1"); const api=w.callbacks.api, write=api.setPlayerDbValue;
    let fail=true;
    api.setPlayerDbValue=(id,key,value)=>{ if (id === "p1" && key === KEY && fail) throw new Error("achievement write failed"); return write(id,key,value); };
    w.api.setScore("p1",100); assert.equal(helpers(w,"p1").length,0); assert.equal(w.playerDb("p1","cp.score"),100);
    w.api.setScore("p1",0); // Preserve the unsaved peak even if the global score falls.
    fail=false; w.advance(1000); assert.equal(helpers(w,"p1").length,2); assert.equal(data(w,"p1").bestScore,100);
    w.advance(2000); w.callbacks.onPlayerToggledShopMenu("p1",true); assert.equal(helpers(w,"p1").length,2);
  });

  test(`${name}: helper failure is logged without breaking or repeating progress`, () => {
    const w=make(); add(w,"p1"); w.state.failTopRightHelper=true;
    assert.doesNotThrow(()=>w.api.setScore("p1",10));
    assert.equal(data(w,"p1").bestScore,10);
    assert.ok(w.state.logs.some(line=>line.includes("achievement notification") && line.includes("helper failed")));
    w.state.failTopRightHelper=false; w.callbacks.onPlayerToggledShopMenu("p1",true); w.advance(2000);
    assert.equal(helpers(w,"p1").length,0);
  });
}

for (const [name, make] of versions) {
  test(`${name}: failed victory writes recover and announce the milestones just once`, () => {
    const w=make(); w.setVariation("ice_floor"); w.addPlayer("p1","p1");
    w.state.playerDb.set("p1",new Map([[KEY,JSON.stringify({wins:{ice_floor:2,snow_race:2},bestScore:10000})],["cp.score",10000]]));
    w.callbacks.onPlayerJoin("p1"); add(w,"p2");
    const api=w.callbacks.api, write=api.setPlayerDbValue; let fail=true;
    api.setPlayerDbValue=(id,key,value)=>{ if (id === "p1" && key === KEY && fail) throw new Error("achievement write failed"); return write(id,key,value); };
    for(let i=0;i<80;i++) w.advance(50);
    w.advance(30_000); w.setPosition("p2",name === "original" ? [1088,1152,-920] : [192,1,72]); w.advance(50);
    assert.equal(w.state.topRightHelpers.filter(h=>h.playerId === "p1").length,0);
    assert.equal(JSON.parse(w.lobbyDb(PENDING))["db-p1"].ice_floor,1);
    fail=false; w.advance(1000);
    assert.equal(w.state.topRightHelpers.filter(h=>h.playerId === "p1").length,2);
    w.advance(3000); assert.equal(w.state.topRightHelpers.filter(h=>h.playerId === "p1").length,2);
  });

  test(`${name}: every upper victory threshold triggers its own helper`, () => {
    for (const [ice, race] of [[8,16],[80,544]]) {
      const w=make(); w.setVariation("ice_floor"); w.addPlayer("p1","p1");
      w.state.playerDb.set("p1",new Map([[KEY,JSON.stringify({wins:{ice_floor:ice,snow_race:race},bestScore:10000})],["cp.score",10000]]));
      w.callbacks.onPlayerJoin("p1"); add(w,"p2");
      for(let i=0;i<80;i++) w.advance(50);
      w.advance(30_000); w.setPosition("p2",name === "original" ? [1088,1152,-920] : [192,1,72]); w.advance(50);
      assert.equal(w.state.topRightHelpers.filter(h=>h.playerId === "p1").length,2);
    }
  });
}
