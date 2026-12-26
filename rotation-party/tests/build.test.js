import test from "node:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
test("generated rotation World Code matches its sources and fits Bloxd's limit", () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("../build.mjs",import.meta.url)), "--check"], { stdio:"pipe" });
});
