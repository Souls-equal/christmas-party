import * as esbuild from "esbuild";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const base = fileURLToPath(new URL(".", import.meta.url));
const result = await esbuild.build({ entryPoints:[base + "src/worldCode.js"], outfile:base+"worldCode.js", bundle:true, write:false, format:"iife", platform:"browser", target:"es2020", minifyWhitespace:true, minifySyntax:true, minifyIdentifiers:false, legalComments:"none", charset:"ascii" });
const code = result.outputFiles[0].text.trim() + "\n";
if (code.length > 512_000) throw new Error(`World Code too large: ${code.length} characters`);
if (/^\s*(?:import|export)\b/m.test(code)) throw new Error("World Code contains import/export");
for (const name of ["tick", "onPlayerJoin", "onPlayerLeave", "onPlayerBoughtShopItem", "onBlockStandStart"]) if (!new RegExp(`(?:^|[;,\\s{}])${name}\\s*=`).test(code)) throw new Error(`Missing callback ${name}`);
if (process.argv.includes("--check")) {
  if ((await readFile(base+"worldCode.js", "utf8")) !== code) throw new Error("rotation-party/worldCode.js is stale; run node rotation-party/build.mjs");
  console.log("rotation-party/worldCode.js is up to date");
} else { await writeFile(base+"worldCode.js", code); console.log(`rotation-party/worldCode.js: ${code.length} characters`); }
