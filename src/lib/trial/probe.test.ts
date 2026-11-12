// Example tests for the ground-truth export probe (revenant-hardening task 2.1).
// Requirement 2.1, 2.2, 2.3, 2.5.
//
// The probe forks `probe-child.ts`, loads a corpse in that child process, and
// reports its function exports with arities. It never executes an export and
// never loads the corpse in this (parent) process. These tests run the probe
// against the existing trial fixture packages and against a failing entry.

import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ProbeError, probeExports } from "./exports";

const fixtures = fileURLToPath(new URL("./__fixtures__", import.meta.url));

describe("probeExports (Requirement 2.1, 2.5)", () => {
  it("reports every function export of a corpse with its arity", async () => {
    const corpse = join(fixtures, "identical", "corpse");
    const truth = await probeExports(corpse, "index.mjs");
    expect(truth.entry).toBe("index.mjs");
    expect(truth.exports).toEqual([
      { name: "add", arity: 2 },
      { name: "concat", arity: 2 },
      { name: "lengthOf", arity: 1 },
    ]);
  });

  it("reports the risen copy identically to the corpse", async () => {
    const risen = join(fixtures, "identical", "risen");
    const truth = await probeExports(risen, "index.mjs");
    expect(truth.exports).toEqual([
      { name: "add", arity: 2 },
      { name: "concat", arity: 2 },
      { name: "lengthOf", arity: 1 },
    ]);
  });

  it("fails (never silently) when the entry cannot be loaded (Requirement 2.3)", async () => {
    const corpse = join(fixtures, "identical", "corpse");
    await expect(probeExports(corpse, "does-not-exist.mjs")).rejects.toBeInstanceOf(ProbeError);
  });

  it("fails as a ProbeError when the probe times out (Requirement 2.2)", async () => {
    const corpse = join(fixtures, "identical", "corpse");
    // A 0ms budget forces the timeout path before the child can report.
    await expect(probeExports(corpse, "index.mjs", 0)).rejects.toBeInstanceOf(ProbeError);
  });
});
