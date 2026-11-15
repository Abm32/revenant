// Regression test for the `npm run publish-risen` bootstrap
// (scripts/publish-risen.mjs). Mirrors resurrect-script.test.ts: the bundle
// must write inside the project tree so its external imports resolve, and the
// worker's `main` must run. `--help` never touches the network, the registry,
// or kiro-cli, and never publishes.

import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = join(projectRoot, "scripts", "publish-risen.mjs");

function runBootstrap(args: string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: projectRoot,
    encoding: "utf8",
    timeout: 60_000,
  });
}

describe("scripts/publish-risen.mjs bootstrap", () => {
  it("loads the bundled worker and prints usage for --help", () => {
    const res = runBootstrap(["--help"]);
    const output = `${res.stdout}\n${res.stderr}`;
    expect(output).not.toMatch(/ERR_MODULE_NOT_FOUND/);
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/Usage: npm run publish-risen/);
  }, 60_000);

  it("reaches arg validation for a missing target instead of crashing at import", () => {
    const res = runBootstrap(["--scope", "@me"]);
    const output = `${res.stdout}\n${res.stderr}`;
    expect(output).not.toMatch(/ERR_MODULE_NOT_FOUND/);
    expect(res.status).toBe(2);
    expect(res.stderr).toMatch(/missing target/);
  }, 60_000);
});
