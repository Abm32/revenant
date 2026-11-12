// Bootstrap for `npm run resurrect` (task 10.7).
//
// The worker is authored in TypeScript with extensionless ESM imports, which
// Node cannot run directly. Rather than add a TS runner dependency (see
// .kiro/steering/tech.md: prefer platform features and the esbuild already
// present), this bundles `src/worker/resurrect.ts` to a temp ESM file with
// esbuild and runs its `main` with the forwarded CLI arguments.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const entry = join(here, "..", "src", "worker", "resurrect.ts");

const dir = mkdtempSync(join(tmpdir(), "revenant-resurrect-"));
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
