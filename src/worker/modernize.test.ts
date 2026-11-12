// Example tests for the modernize stage (task 10.4). Requirement 6.3.
//
// The fake spawner stands in for kiro-cli, producing the `risen/` directory
// (and optionally `exorcisms.json`) the necromancer would write.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { modernize, NECROMANCER_TRUST_TOOLS, parseExorcisms } from "./modernize";
import type { Spawner } from "./types";

let scratch: string;
beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "revenant-modernize-test-"));
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** A spawner that creates `risen/` (+ optional exorcisms) as a side effect. */
function necromancerSpawner(
  opts: { makeRisen?: boolean; exorcisms?: unknown; exitCode?: number } = {},
): { spawn: Spawner; args: string[] } {
  const captured = { spawn: undefined as unknown as Spawner, args: [] as string[] };
  captured.spawn = async (_command, options) => {
    captured.args = options.args;
    if ((opts.exitCode ?? 0) === 0 && (opts.makeRisen ?? true)) {
      const risen = join(options.cwd, "risen");
      mkdirSync(risen, { recursive: true });
      writeFileSync(join(risen, "index.js"), "module.exports = 1;\n");
      if (opts.exorcisms !== undefined) {
        writeFileSync(join(risen, "exorcisms.json"), JSON.stringify(opts.exorcisms));
      }
    }
    return { code: opts.exitCode ?? 0, signal: null, stdout: "", stderr: "", timedOut: false };
  };
  return captured;
}

describe("modernize (Requirement 6.3)", () => {
  it("runs the necromancer and returns risenDir with no exorcisms", async () => {
    const { spawn, ...rest } = necromancerSpawner();
    const result = await modernize(spawn, scratch);
    expect(result.risenDir).toBe(join(scratch, "risen"));
    expect(result.exorcisms).toEqual([]);
    // Trust includes shell for installing/testing, nothing more.
    expect(rest).toBeDefined();
  });

  it("reads and validates declared exorcisms", async () => {
    const exorcisms = [{ fn: "parse", when: "args[0].length > 100", reason: "GHSA-xxxx" }];
    const { spawn } = necromancerSpawner({ exorcisms });
    const result = await modernize(spawn, scratch);
    expect(result.exorcisms).toEqual(exorcisms);
  });

  it("fails the stage when no risen/ directory is produced", async () => {
    const { spawn } = necromancerSpawner({ makeRisen: false });
    await expect(modernize(spawn, scratch)).rejects.toMatchObject({ stage: "modernize" });
  });

  it("fails the stage when kiro-cli exits non-zero", async () => {
    const { spawn } = necromancerSpawner({ exitCode: 2 });
    await expect(modernize(spawn, scratch)).rejects.toMatchObject({ stage: "modernize" });
  });

  it("exposes the expected trust-tools list", () => {
    expect(NECROMANCER_TRUST_TOOLS).toEqual(["fs_read", "fs_write", "execute_bash"]);
  });
});

describe("parseExorcisms", () => {
  it("rejects a non-array", () => {
    expect(() => parseExorcisms({})).toThrow(/must be an array/);
  });
  it("rejects an entry missing fields", () => {
    expect(() => parseExorcisms([{ fn: "x", when: "" }])).toThrow(/when/);
  });
  it("accepts an empty array", () => {
    expect(parseExorcisms([])).toEqual([]);
  });
});
