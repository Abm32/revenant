// Example tests for the autopsy stage (task 10.3; revenant-hardening task 3.1,
// 3.2). Requirement 6.2, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6.
//
// The fake spawner stands in for kiro-cli: when "invoked" it writes the files
// the coroner would produce into the scratch dir, so the stage's
// read/validate/reconcile path is exercised without running the real CLI. The
// ground-truth probe is injected too, so the suite never forks a child or
// loads a corpse (.kiro/steering/testing.md).

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  autopsy,
  CORONER_TRUST_TOOLS,
  describeReconciliation,
  groundTruthInstruction,
} from "./autopsy";
import type { ProbeFn } from "./autopsy";
import type { GroundTruth } from "../lib/trial/exports";
import type { SpawnOptions, Spawner } from "./types";

let scratch: string;
beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "revenant-autopsy-test-"));
  mkdirSync(join(scratch, "corpse"), { recursive: true });
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** A probe that always returns the given ground truth without loading a corpse. */
function fixedProbe(exports: { name: string; arity: number }[]): ProbeFn {
  return async (_cwd, entry) => ({ entry, exports });
}

/**
 * A spawner that writes a (possibly different) surface on each successive call,
 * then exits 0, recording every invocation's options and prompt.
 */
function coronerSpawner(
  surfaces: (unknown | undefined)[],
  opts: { exitCode?: number } = {},
): { spawn: Spawner; calls: SpawnOptions[] } {
  const calls: SpawnOptions[] = [];
  let i = 0;
  const spawn: Spawner = async (_command, options) => {
    calls.push(options);
    const surface = surfaces[Math.min(i, surfaces.length - 1)];
    i++;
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

const PAD_SURFACE = {
  entry: "index.js",
  exports: [{ name: "pad", arity: 3, params: ["string", "number", "string"] }],
};

describe("autopsy (Requirement 6.2, 3.2)", () => {
  it("runs the coroner and returns the surface reconciled against ground truth", async () => {
    const { spawn, calls } = coronerSpawner([PAD_SURFACE]);
    const probe = fixedProbe([{ name: "pad", arity: 3 }]);
    const result = await autopsy(spawn, scratch, { probe });

    expect(result.surface.entry).toBe("index.js");
    expect(result.surface.exports[0]!.name).toBe("pad");
    expect(result.surfaceJson).toEqual(PAD_SURFACE);
    expect(result.attempts).toBe(1);
    expect(result.reconciliation.ok).toBe(true);
    expect(result.groundTruth.exports).toEqual([{ name: "pad", arity: 3 }]);
    // Trust is limited to file read/write (design.md security note).
    expect(calls[0]!.args).toContain(`--trust-tools=${CORONER_TRUST_TOOLS.join(",")}`);
    expect(calls[0]!.args).toContain("coroner");
    expect(calls[0]!.cwd).toBe(scratch);
  });

  it("probes the entry the coroner named, so surface and trial agree (Requirement 2.5)", async () => {
    let probedEntry = "";
    const probe: ProbeFn = async (_cwd, entry) => {
      probedEntry = entry;
      return { entry, exports: [{ name: "pad", arity: 3 }] };
    };
    const { spawn } = coronerSpawner([PAD_SURFACE]);
    await autopsy(spawn, scratch, { probe });
    expect(probedEntry).toBe("index.js");
  });

  it("retries with the specific errors when the surface misdescribes ground truth (3.3)", async () => {
    // First surface omits `trim` and misstates pad's arity; second is correct.
    const bad = {
      entry: "index.js",
      exports: [{ name: "pad", arity: 2, params: ["string", "number"] }],
    };
    const good = {
      entry: "index.js",
      exports: [
        { name: "pad", arity: 3, params: ["string", "number", "string"] },
        { name: "trim", arity: 1, params: ["string"] },
      ],
    };
    const { spawn, calls } = coronerSpawner([bad, good]);
    const probe = fixedProbe([
      { name: "pad", arity: 3 },
      { name: "trim", arity: 1 },
    ]);
    const result = await autopsy(spawn, scratch, { probe });

    expect(result.attempts).toBe(2);
    expect(result.reconciliation.ok).toBe(true);
    // The retry prompt names the missing export and the ground-truth list.
    const retryPrompt = calls[1]!.args[calls[1]!.args.length - 1]!;
    expect(retryPrompt).toContain("trim");
    expect(retryPrompt).toContain("pad/3");
  });

  it("retries when the coroner produces no surface.json, then succeeds", async () => {
    const { spawn } = coronerSpawner([undefined, PAD_SURFACE]);
    const probe = fixedProbe([{ name: "pad", arity: 3 }]);
    const result = await autopsy(spawn, scratch, { probe });
    expect(result.attempts).toBe(2);
  });

  it("fails the stage after exhausting attempts, recording the final failed checks (3.4)", async () => {
    const bad = {
      entry: "index.js",
      exports: [{ name: "ghost", arity: 0, params: [] }],
    };
    const { spawn, calls } = coronerSpawner([bad]);
    const probe = fixedProbe([{ name: "pad", arity: 3 }]);
    await expect(autopsy(spawn, scratch, { probe, maxAttempts: 3 })).rejects.toMatchObject({
      name: "StageError",
      stage: "autopsy",
    });
    // One coroner call per attempt.
    expect(calls).toHaveLength(3);
  });

  it("fails the stage (never silently) when the ground-truth probe fails (Requirement 2.3)", async () => {
    const { spawn } = coronerSpawner([PAD_SURFACE]);
    const probe: ProbeFn = async () => {
      throw new Error("could not load entry");
    };
    await expect(autopsy(spawn, scratch, { probe })).rejects.toMatchObject({
      stage: "autopsy",
    });
  });

  it("fails the stage when kiro-cli exits non-zero", async () => {
    const { spawn } = coronerSpawner([undefined], { exitCode: 1 });
    const probe = fixedProbe([{ name: "pad", arity: 3 }]);
    await expect(autopsy(spawn, scratch, { probe })).rejects.toMatchObject({ stage: "autopsy" });
  });
});

describe("describeReconciliation / groundTruthInstruction (pure)", () => {
  it("names missing, extra and arity-mismatched exports", () => {
    const text = describeReconciliation({
      ok: false,
      missing: ["sub"],
      extra: ["ghost"],
      arityMismatch: [{ name: "add", surface: 3, truth: 2 }],
    });
    expect(text).toContain("sub");
    expect(text).toContain("ghost");
    expect(text).toContain("add");
    expect(text).toContain("3");
    expect(text).toContain("2");
  });

  it("lists the authoritative exports as name/arity", () => {
    const truth: GroundTruth = {
      entry: "index.mjs",
      exports: [
        { name: "add", arity: 2 },
        { name: "now", arity: 0 },
      ],
    };
    const text = groundTruthInstruction(truth);
    expect(text).toContain("add/2");
    expect(text).toContain("now/0");
  });
});
