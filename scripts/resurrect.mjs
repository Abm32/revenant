// Bootstrap for `npm run resurrect` (task 10.7).
//
// The worker is authored in TypeScript with extensionless ESM imports, which
// Node cannot run directly. Rather than add a TS runner dependency (see
// .kiro/steering/tech.md: prefer platform features and the esbuild already
// present), this bundles `src/worker/resurrect.ts` to an ESM file with esbuild
// and runs its `main` with the forwarded CLI arguments. The bundle is written
// inside the project tree (not the OS temp dir) so its external imports
// (`semver` and the other installed deps) resolve against the project's
// node_modules.

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(here, "..");
const entry = join(projectRoot, "src", "worker", "resurrect.ts");

// Bundle `packages: "external"` leaves `import "semver"` (and the other
// installed deps) in the output, so the bundle must sit where Node can resolve
// the project's `node_modules`. Writing it to the OS temp dir breaks that
// resolution (ERR_MODULE_NOT_FOUND for semver) because node_modules is looked
// up from the file's own directory upward. Keep the build output inside the
// project tree (under the gitignored scratch space) so resolution succeeds.
const buildRoot = join(projectRoot, ".morgue", ".build");
mkdirSync(buildRoot, { recursive: true });
const dir = mkdtempSync(join(buildRoot, "resurrect-"));
const outfile = join(dir, "resurrect.mjs");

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
