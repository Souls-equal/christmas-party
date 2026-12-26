import test from "node:test";
import assert from "node:assert/strict";
import { drawWinner } from "../src/core/vote.js";
const games = ["a", "b", "c"];
test("each individual vote receives one ticket, including random", () => {
  const votes = new Map([["p1","a"],["p2","a"],["p3","b"],["p4","random"]]);
  assert.deepEqual(drawWinner(games,votes,()=>0.49),{drawn:"a",winner:"a"});
  assert.deepEqual(drawWinner(games,votes,()=>0.5),{drawn:"b",winner:"b"});
  const samples=[0.99,0.34]; assert.deepEqual(drawWinner(games,votes,()=>samples.shift()),{drawn:"random",winner:"b"});
});
test("no votes means a uniform game draw", () => {
  for (let i=0;i<3;i++) assert.deepEqual(drawWinner(games,new Map(),()=>(i+0.1)/3), {drawn:"random",winner:games[i]});
});
test("invalid and stale votes are ignored and invalid samples rejected", () => {
  assert.equal(drawWinner(games,new Map([["p","nope"]]),()=>0).winner,"a");
  assert.throws(()=>drawWinner([],new Map())); assert.throws(()=>drawWinner(games,new Map(),()=>1));
});
