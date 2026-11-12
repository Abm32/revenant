// Bootstrap for `npm run mcp` (task 13).
//
// The MCP server is authored in TypeScript with the `@/…` path alias and
// extensionless ESM imports, which Node cannot run directly. Mirroring
// scripts/resurrect.mjs (see .kiro/steering/tech.md: prefer the esbuild already
// present over adding a TS runner), this bundles src/mcp/server.ts to an ESM
// file and runs its `main`. The bundle is written inside the project tree (not
// the OS temp dir) so `packages: "external"` imports (the MCP SDK, zod) resolve
// against the project's node_modules.
//
// Resolve the `@/*` alias from tsconfig with a tiny esbuild plugin so the
// bundled source finds `src/*`.

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = join(here, "..");
const srcRoot = join(projectRoot, "src");
const entry = join(srcRoot, "mcp", "server.ts");

// Resolve `@/foo` -> `<project>/src/foo` for the bundler (tsconfig `paths`).
// Re-run esbuild's own resolver on the mapped path so extensionless files and
// directory index files (`src/lib/sources` -> `index.ts`) resolve correctly.
const aliasPlugin = {
  name: "revenant-alias",
  setup(buildApi) {
    buildApi.onResolve({ filter: /^@\// }, async (resolveArgs) => {
      const mapped = join(srcRoot, resolveArgs.path.slice(2));
      const result = await buildApi.resolve(mapped, {
        kind: resolveArgs.kind,
        resolveDir: srcRoot,
      });
      if (result.errors.length > 0) return { errors: result.errors };
      return { path: result.path, external: result.external };
    });
  },
};

const buildRoot = join(projectRoot, ".morgue", ".build");
mkdirSync(buildRoot, { recursive: true });
const dir = mkdtempSync(join(buildRoot, "mcp-"));
const outfile = join(dir, "server.mjs");

try {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    // Keep node built-ins and installed deps (MCP SDK, zod, semver) external;
    // only bundle our own source.
    packages: "external",
    plugins: [aliasPlugin],
  });
  const mod = await import(pathToFileURL(outfile).href);
  await mod.main();
  // main() returns once connected; the stdio transport keeps the event loop
  // alive, so we do not exit here.
} catch (err) {
  process.stderr.write(`revenant MCP server failed to start: ${err?.stack ?? err}\n`);
  rmSync(dir, { recursive: true, force: true });
  process.exit(1);
}
