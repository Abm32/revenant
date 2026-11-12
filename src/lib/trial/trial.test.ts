// Example tests for the trial harness against the two fixture package pairs
// (task 9.7). Requirement 7.3, 7.4, 7.5, 7.6, 7.8.
//
// These tests spawn real child processes (corpse and risen). `trial` always
// terminates both children in a `finally` block, including on failure, so the
// tests do not leak processes. A short per-call timeout keeps them fast.

import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { trial } from "./index";
import type { Exorcism } from "./types";

const FIX = (p: string) => fileURLToPath(new URL(`./__fixtures__/${p}`, import.meta.url));

const identicalSurface = {
  entry: "index.mjs",
  exports: [
    { name: "add", arity: 2, params: ["number", "number"] },
    { name: "concat", arity: 2, params: ["string", "string"] },
    { name: "lengthOf", arity: 1, params: ["array"] },
  ],
};

const driftSurface = {
  entry: "index.mjs",
  exports: [
    { name: "add", arity: 2, params: ["number", "number"] },
    { name: "clamp", arity: 1, params: ["number"] },
    { name: "greet", arity: 1, params: ["string"] },
  ],
};

const driftExorcisms: Exorcism[] = [
  { fn: "greet", when: "true", reason: "friendlier greeting copy", witnesses: [["world"]] },
];

const opts = { seed: 42, numRuns: 60, callTimeoutMs: 2000 };

describe("trial: identical pair (Requirement 7.3)", () => {
  it("reports zero possessions and counts every function verified", async () => {
    const result = await trial(
      FIX("identical/corpse"),
      FIX("identical/risen"),
      identicalSurface,
      [],
      opts,
    );
    expect(result.possessions).toEqual([]);
    expect(result.exorcisms).toEqual([]);
    expect(result.functionsVerified).toBe(3);
    expect(result.functionsUnverified).toBe(0);
    expect(result.inputsRun).toBe(3 * opts.numRuns);
    expect(result.isolation).toBe("child-process");
    expect(result.seed).toBe(42);
  }, 30_000);
});

describe("trial: seeded difference (Requirement 7.4, 7.5)", () => {
  it("records clamp as a possession and greet as an exorcism", async () => {
    const result = await trial(
      FIX("seeded-difference/corpse"),
      FIX("seeded-difference/risen"),
      driftSurface,
      driftExorcisms,
      opts,
    );

    // clamp differs on negative inputs with no exorcism -> a possession.
    expect(result.possessions).toHaveLength(1);
    const poss = result.possessions[0]!;
    expect(poss.fn).toBe("clamp");
    expect(poss.corpse.kind).toBe("return");
    expect(poss.risen.kind).toBe("return");
    // The shrunk input is a single negative number.
    expect(poss.input).toHaveLength(1);
    expect(poss.input[0] as number).toBeLessThan(0);

    // greet differs but is declared -> an exorcism, not a possession.
    expect(result.exorcisms.some((e) => e.fn === "greet")).toBe(true);
    expect(result.possessions.some((p) => p.fn === "greet")).toBe(false);

    expect(result.functionsVerified).toBe(3);
  }, 30_000);
});

describe("trial: unverified surface (Requirement 7.6)", () => {
  it("does not count an export with an unknown parameter kind", async () => {
    const surfaceWithUnknown = {
      entry: "index.mjs",
      exports: [
        { name: "add", arity: 2, params: ["number", "number"] },
        { name: "mystery", arity: 1, params: ["unknown"] },
      ],
    };
    const result = await trial(
      FIX("identical/corpse"),
      FIX("identical/risen"),
      surfaceWithUnknown,
      [],
      opts,
    );
    expect(result.functionsVerified).toBe(1);
    expect(result.functionsUnverified).toBe(1);
    expect(result.unverifiedSurface).toEqual([
      { name: "mystery", reason: expect.stringContaining("unknown kind") },
    ]);
    expect(result.inputsRun).toBe(opts.numRuns);
  }, 30_000);
});
