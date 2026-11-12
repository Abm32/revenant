// Regression test for the `npm run resurrect` bootstrap (scripts/resurrect.mjs).
//
// Bug: the bootstrap bundled the worker with `packages: "external"` (so
// `import "semver"` and the other installed deps stay as imports) but wrote the
// bundle to the OS temp directory. Node resolves `node_modules` upward from the
// file that does the import, so from `/tmp` it could not find `semver` and the
// command crashed at import time with ERR_MODULE_NOT_FOUND before `main` ran.
//
// The fix writes the bundle inside the project tree (under the gitignored
// `.morgue/.build/`) so the external imports resolve against the project's
// node_modules. This test runs the real bootstrap as a subprocess with a
// harmless argument (`--help`, which never touches the network or kiro-cli) and
// asserts the worker module loaded: no ERR_MODULE_NOT_FOUND and a clean exit.

import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = join(projectRoot, "scripts", "resurrect.mjs");

function runBootstrap(args: string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: projectRoot,
    encoding: "utf8",
    timeout: 60_000,
  });
}

describe("scripts/resurrect.mjs bootstrap (task 11 regression)", () => {
  it("loads the bundled worker without ERR_MODULE_NOT_FOUND and prints usage for --help", () => {
    const res = runBootstrap(["--help"]);
    const output = `${res.stdout}\n${res.stderr}`;

    // The root cause: external deps (semver) must resolve from the bundle.
    expect(output).not.toMatch(/ERR_MODULE_NOT_FOUND/);
    expect(output).not.toMatch(/Cannot find package 'semver'/);

    // The worker's own `main` ran and handled --help cleanly.
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/usage: resurrect <name>@<version>/);
  }, 60_000);

  it("reaches arg validation for a bad spec instead of crashing at import time", () => {
    // A spec with no version reaches parseArgs inside the loaded worker and is
    // rejected with exit code 2 — proving the module itself loaded.
    const res = runBootstrap(["not-a-spec"]);
    const output = `${res.stdout}\n${res.stderr}`;

    expect(output).not.toMatch(/ERR_MODULE_NOT_FOUND/);
    expect(res.status).toBe(2);
    expect(res.stderr).toMatch(/expected <name>@<version>/);
  }, 60_000);
});
