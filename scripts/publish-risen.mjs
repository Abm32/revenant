// Bootstrap for `npm run publish-risen` (revenant-hardening task 17.4).
//
// Mirrors `scripts/resurrect.mjs`: the publish worker is authored in TypeScript
// with extensionless ESM imports Node cannot run directly, so this bundles
// `src/worker/publish.ts` to an ESM file with esbuild (the one already in
// devDependencies — no new dependency) and runs its `main` with the forwarded
// CLI arguments. The bundle sits inside the project tree (under the gitignored
// `.morgue/.build`) so its external imports resolve against the project's
// node_modules.

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(here, "..");
const entry = join(projectRoot, "src", "worker", "publish.ts");

const buildRoot = join(projectRoot, ".morgue", ".build");
mkdirSync(buildRoot, { recursive: true });
const dir = mkdtempSync(join(buildRoot, "publish-"));
const outfile = join(dir, "publish.mjs");

try {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    // Keep node built-ins and installed deps external; only bundle our source.
    packages: "external",
  });
  const mod = await import(pathToFileURL(outfile).href);
  const code = await mod.main(process.argv.slice(2));
  process.exitCode = code;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
