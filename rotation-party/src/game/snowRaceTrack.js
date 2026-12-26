/* Incremental, crash-recoverable Snow Race terrain. Only written/remembered
 * route materials are erased; unloaded chunks are retried when loaded. */
import { raceTrack, waitingFloor, RACE_START, RACE_SPAWN, ROAD_Y } from "../core/snowRaceTrack.js";

const KEY = "cp.snowRaceTracks", BUDGET = 500, LOAD_BUDGET = 8, LOAD_RETRY_MS = 1000;
const reported = new Set(), known = new Map(); // coordinate -> possible owned materials
const jobs = new Map(); // chunk -> Map coordinate -> desired material (or Air)
const critical = new Set(), waitingCritical = new Set(), planPending = new Set();
const nextLoadRequest = new Map();
const floor = waitingFloor();
let manifest = null, current = null, lastSeed = null, serial = 0, plan = floor;
function report(label, error) {
  if (reported.has(label)) return; reported.add(label);
  try { api.log("[Snow Race track] " + label + ": " + (error?.message || String(error))); } catch (_) {}
}
function coords(k) { return k.split(",").map(Number); }
function remember(k, block) {
  let set = known.get(k); if (!set) { set = new Set(); known.set(k,set); } set.add(block);
}
function chunk(x,z) { return Math.floor(x/32) + "," + Math.floor(z/32); }
function mergeKnown(tiles) { for (const [k, block] of tiles) remember(k, block); }
function rebuildJobs() {
  jobs.clear(); critical.clear(); waitingCritical.clear(); planPending.clear(); nextLoadRequest.clear();
  const keys = new Set([...known.keys(), ...plan.keys()]);
  for (const k of keys) {
    const [x,z] = coords(k), c = chunk(x,z);
    if (!jobs.has(c)) jobs.set(c,new Map());
    jobs.get(c).set(k, plan.get(k) || "Air");
    if (plan.has(k)) planPending.add(k);
    if (floor.has(k)) waitingCritical.add(k);
    if ((Math.abs(x - RACE_START[0]) <= 12 && Math.abs(z - RACE_START[2]) <= 12) || floor.has(k)) critical.add(k);
  }
}
function save(seeds, last = lastSeed) {
  try { api.setLobbyDbValue(KEY, JSON.stringify({ version: 1, seeds, last })); return true; }
  catch (error) { report("save recovery manifest", error); return false; }
}
function initialize() {
  if (manifest !== null) return true;
  try {
    const raw = api.getLobbyDbValue(KEY), parsed = raw ? JSON.parse(raw) : { version: 1, seeds: [], last: null };
    // Older versions of this manifest used an array of seeds.
    const seeds = Array.isArray(parsed) ? parsed : parsed?.version === 1 ? parsed.seeds : null;
    const last = Array.isArray(parsed) ? (seeds.length ? seeds[seeds.length - 1] : null) : parsed?.last;
    const validSeed = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
    if (!Array.isArray(seeds) || !seeds.every(validSeed) || (last !== null && !validSeed(last))) throw new Error("invalid recovery manifest");
    manifest = [...new Set(seeds)]; lastSeed = last;
    for (const seed of manifest) mergeKnown(raceTrack(seed));
    // The permanent waiting pad is reconstructed after a world-code reload.
    mergeKnown(floor); plan = floor; rebuildJobs();
    return true;
  } catch (error) { report("read recovery manifest", error); return false; }
}
export function waiting() { return initialize(); }
export function prepare() {
  if (!initialize()) return false;
  if (current !== null) return true;
  // The serial also produces fresh layouts when a test/runtime supplies the
  // same random number repeatedly in one session.
  let seed = (Math.floor(Math.random() * 0x100000000) + Math.imul(++serial, 2654435761)) >>> 0;
  while (seed === lastSeed || manifest.includes(seed)) seed = (seed + 1) >>> 0;
  const seeds = [...manifest, seed];
  if (!save(seeds, seed)) return false; // durable recovery before the first write
  manifest = seeds; current = seed; lastSeed = seed;
  plan = raceTrack(seed); for (const [k, block] of floor) plan.set(k, block);
  rebuildJobs(); return true;
}
export function end() {
  if (!initialize()) return;
  current = null; plan = floor; rebuildJobs();
}
function pruneManifest() {
  if (jobs.size || !manifest?.length) return;
  const keep = current === null ? [] : [current];
  if (manifest.length === keep.length && manifest.every((v,i) => v === keep[i])) return;
  if (save(keep)) manifest = keep;
}
export function tick(positions = []) {
  if (!initialize()) return;
  // Process chunks nearest the start or a racer first, but never spin on an
  // unloaded/failing chunk or prevent other chunks from progressing.
  const focus = [RACE_START, RACE_SPAWN, ...positions.filter(p => Array.isArray(p) && p.length >= 3 && p.slice(0,3).every(Number.isFinite))];
  const chunks = [...jobs.keys()].map(c => {
    const [cx,cz] = coords(c), x = cx*32+16, z = cz*32+16;
    return { c, x, z, dist: Math.min(...focus.map(p => (p[0]-x)**2+(p[2]-z)**2)) };
  }).sort((a,b) => a.dist-b.dist);
  let budget = BUDGET, loadBudget = LOAD_BUDGET;
  for (const {c,x,z} of chunks) {
    if (budget <= 0) break;
    let loaded;
    try { loaded = api.isBlockInLoadedChunk(x,ROAD_Y,z); }
    catch (error) { report("chunk", error); continue; }
    if (!loaded) {
      // Ask the engine to load this chunk and never modify it until a later
      // tick. Limit and stagger requests so one unavailable area cannot starve
      // the other chunks or flood the engine.
      const now = Date.now();
      if (loadBudget > 0 && now >= (nextLoadRequest.get(c) || 0)) {
        loadBudget--; nextLoadRequest.set(c, now + LOAD_RETRY_MS);
        try { api.getBlock(x, ROAD_Y, z); }
        catch (error) { report("chunk load request", error); }
      }
      continue;
    }
    nextLoadRequest.delete(c);
    const bucket = jobs.get(c);
    for (const [k, target] of bucket) {
      if (budget-- <= 0) break;
      const [bx,bz] = coords(k);
      try {
        if (!api.isBlockInLoadedChunk(bx,ROAD_Y,bz)) continue;
        const block = api.getBlock(bx,ROAD_Y,bz);
        if (block === "Unloaded") continue;
        if (target === "Air") {
          if (known.get(k)?.has(block)) api.setBlock(bx,ROAD_Y,bz,"Air");
          known.delete(k);
        } else {
          // Record before writing in case a runtime writes and then throws.
          remember(k,target);
          if (block !== target) api.setBlock(bx,ROAD_Y,bz,target);
        }
        bucket.delete(k); critical.delete(k); waitingCritical.delete(k); planPending.delete(k);
      } catch (error) { report("block write", error); }
    }
    if (!bucket.size) jobs.delete(c);
  }
  pruneManifest();
}
export function waitingReady() { return manifest !== null && waitingCritical.size === 0; }
export function startReady() {
  // A missing remote section can drop racers into the void. The whole new
  // circuit must be written before the countdown may actually launch karts.
  return current !== null && critical.size === 0 && planPending.size === 0;
}
export function close() { end(); tick(); }

// Continue a previously initialized track cleanup between other games.
export function maintenance() { if (manifest !== null) tick(); }
