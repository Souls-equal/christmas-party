#!/usr/bin/env node
// tools/build-world-code.mjs
//
// Le World Code de Bloxd est UN seul script, collé dans F8, limité à 512 000
// caractères. Les deux sources indépendantes produisent les bundles pour
// l'ancien monde (`src/`) et le nouveau (`src-v2/`).
//
// Usage :
//   npm run build    écrit les deux World Codes
//   npm run check    vérifie les deux bundles sans écrire (utilisé par la CI)
//   npm run watch    reconstruit les deux à chaque sauvegarde
//
// Le bundle n'est accepté que s'il contient encore tout ce que Bloxd lit
// depuis l'extérieur du code : les affectations de callbacks. Un renommage qui
// casserait un callback se voit ici, pas en jeu.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "world-code");
const WORLDS = [
  { source: "src", output: "worldCode.js" },
  { source: "src-v2", output: "worldCode-v2.js" },
].map(({ source, output }) => ({
  source,
  entry: path.join(ROOT, source, "worldCode.js"),
  output: path.join(OUT_DIR, output),
}));

const CHECK_ONLY = process.argv.includes("--check");
const WATCH = process.argv.includes("--watch");

/* La limite de Bloxd pour le World Code. Le dépasser en local vaut mieux que
 * le découvrir en collant le code en jeu. */
const WORLD_LIMIT = 512_000;

/* Tout ce que le moteur appelle et que ce code définit. Le build échoue si une
 * de ces affectations disparaît : un callback absent ne lève aucune erreur en
 * jeu, il ne se passe simplement jamais rien. */
const CALLBACKS = [
  "tick",
  "onPlayerJoin",
  "onPlayerLeave",
  "onBlockStandStart",
  "onPlayerChangeBlock",
  "onPlayerClick",
  "onPlayerClickUp",
  "onPlayerAttemptAltAction",
  "onPlayerChat",
  "onPlayerAltAction",
  "onPlayerBoughtShopItem",
  "onPlayerToggledShopMenu",
  "onEntityCollision",
  "onPlayerDamagingMob",
  "onPlayerDamagingOtherPlayer",
  "onAttemptKillPlayer",
  "onPlayerKilledOtherPlayer",
  "onRespawnRequest",
  "onPlayerDropItem",
  "playerCommand",
];

/* Appels d'API sans lesquels le jeu ne peut pas fonctionner : la variation
 * courante, l'envoi vers une autre variation, et les deux bases (joueur et
 * lobby) du système virus-like. */
const REQUIRED_CALLS = [
  "getVariation",
  "matchmakeToVariation",
  "clearInventory",
  "getPlayerDbValue",
  "setPlayerDbValue",
  "getLobbyDbValue",
  "setLobbyDbValue",
  "getPlayerDbId",
];

function validate(code) {
  if (/^\s*(?:import|export)\b/m.test(code)) {
    throw new Error("Le World Code généré ne doit contenir aucun import/export.");
  }
  for (const callback of CALLBACKS) {
    const assignment = new RegExp(`(?:^|[;,\\s{}])${callback}\\s*=`);
    if (!assignment.test(code)) {
      throw new Error(`Callback perdu au bundling : ${callback}`);
    }
  }
  for (const call of REQUIRED_CALLS) {
    if (!code.includes(call)) {
      throw new Error(`api.${call} n'est appelé nulle part dans le bundle.`);
    }
  }
  if (code.length > WORLD_LIMIT) {
    throw new Error(`Le World Code fait ${code.length} caractères, au-delà de la limite Bloxd (${WORLD_LIMIT}).`);
  }
}

function options(world, write) {
  return {
    entryPoints: [world.entry],
    outfile: world.output,
    bundle: true,
    write,
    format: "iife",
    platform: "browser",
    target: "es2020",
    // `minifyIdentifiers` reste à false : les noms restent lisibles dans le
    // code collé en jeu, ce qui rend un rapport de bug exploitable.
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: false,
    legalComments: "none",
    charset: "ascii",
    logLevel: "warning",
  };
}

function getOutput(world, result) {
  const output = result.outputFiles?.find((file) => path.resolve(file.path) === world.output);
  if (!output) throw new Error(`esbuild n'a pas produit ${path.relative(ROOT, world.output)}`);
  const code = output.text.trim() + "\n";
  validate(code);
  return code;
}

function writeOutput(world, code) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(world.output, code, "utf8");
  console.log(`${path.relative(ROOT, world.output)} écrit (${code.length.toLocaleString("en-US")} caractères).`);
}

if (WATCH && CHECK_ONLY) throw new Error("Utiliser --watch ou --check, pas les deux.");
for (const world of WORLDS) {
  const label = path.relative(ROOT, world.output);
  if (WATCH) {
    const context = await esbuild.context({
      ...options(world, false),
      plugins: [{
        name: "write-validated-world-code",
        setup(build) {
          build.onEnd((result) => {
            if (result.errors.length > 0) return;
            try { writeOutput(world, getOutput(world, result)); }
            catch (error) { console.error(error.message); }
          });
        },
      }],
    });
    await context.watch();
    console.log(`Surveillance de ${world.source}/…`);
  } else {
    const result = await esbuild.build(options(world, false));
    const code = getOutput(world, result);
    if (CHECK_ONLY) {
      const current = fs.existsSync(world.output) ? fs.readFileSync(world.output, "utf8") : "";
      if (current.trim() !== code.trim()) {
        console.error(`${label} n'est pas à jour : lancer \`npm run build\`.`);
        process.exitCode = 1;
      } else console.log(`${label} est à jour.`);
    } else writeOutput(world, code);
  }
}
