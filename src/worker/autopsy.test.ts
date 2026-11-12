// Example tests for the autopsy stage (task 10.3). Requirement 6.2.
//
// The fake spawner stands in for kiro-cli: when "invoked" it writes the files
// the coroner would produce into the scratch dir, so the stage's read/validate
// path is exercised without running the real CLI.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { autopsy, CORONER_TRUST_TOOLS } from "./autopsy";
import type { SpawnOptions, Spawner } from "./types";

let scratch: string;
beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "revenant-autopsy-test-"));
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** A spawner that writes coroner outputs as a side effect, then exits 0. */
function coronerSpawner(surface: unknown, opts: { exitCode?: number } = {}): {
  spawn: Spawner;
  calls: SpawnOptions[];
} {
  const calls: SpawnOptions[] = [];
  const spawn: Spawner = async (_command, options) => {
    calls.push(options);
    if ((opts.exitCode ?? 0) === 0) {
      writeFileSync(join(options.cwd, "autopsy.md"), "# autopsy\n");
      if (surface !== undefined) {
        writeFileSync(join(options.cwd, "surface.json"), JSON.stringify(surface));
      }
    }
    return { code: opts.exitCode ?? 0, signal: null, stdout: "", stderr: "", timedOut: false };
  };
  return { spawn, calls };
}

describe("autopsy (Requirement 6.2)", () => {
  it("runs the coroner and returns the validated surface", async () => {
    const surface = {
      entry: "index.js",
      exports: [{ name: "pad", arity: 3, params: ["string", "number", "string"] }],
    };
    const { spawn, calls } = coronerSpawner(surface);
    const result = await autopsy(spawn, scratch);

    expect(result.surface.entry).toBe("index.js");
    expect(result.surface.exports[0]!.name).toBe("pad");
    expect(result.surfaceJson).toEqual(surface);
    // Trust is limited to file read/write (design.md security note).
    expect(calls[0]!.args).toContain(`--trust-tools=${CORONER_TRUST_TOOLS.join(",")}`);
    expect(calls[0]!.args).toContain("coroner");
    expect(calls[0]!.cwd).toBe(scratch);
  });

  it("fails the stage when the coroner produces no surface.json", async () => {
    const { spawn } = coronerSpawner(undefined);
    await expect(autopsy(spawn, scratch)).rejects.toMatchObject({
      name: "StageError",
      stage: "autopsy",
    });
  });

  it("fails the stage when surface.json is malformed", async () => {
    const { spawn } = coronerSpawner({ exports: "not-an-array" });
    await expect(autopsy(spawn, scratch)).rejects.toThrow(/invalid surface\.json/);
  });

  it("fails the stage when kiro-cli exits non-zero", async () => {
    const { spawn } = coronerSpawner(undefined, { exitCode: 1 });
    await expect(autopsy(spawn, scratch)).rejects.toMatchObject({ stage: "autopsy" });
  });
});
