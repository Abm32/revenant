// Tests for the pure trial-evidence extractor (task 16.7).

import { describe, expect, it } from "vitest";
import { buildTrialEvidence, possessionResolution } from "./trial-evidence";
import type { RitualLog } from "./ritual";
import type { Outcome } from "./trial/types";

const ret = (v: unknown): Outcome => ({ kind: "return", value: v });

describe("buildTrialEvidence", () => {
  it("returns empty lists for a null log", () => {
    const e = buildTrialEvidence(null);
    expect(e.sampledInputs).toEqual([]);
    expect(e.attacks).toEqual([]);
    expect(e.possessions).toEqual([]);
    expect(e.exorcisms).toEqual([]);
    expect(e.totals).toBeNull();
  });

  it("partitions the log into evidence lists and reads the true totals", () => {
    const log: RitualLog = [
      { type: "run-started", t: 0, corpse: { name: "q", version: "1" }, seed: 42 },
      { type: "trial-input", t: 1, fn: "parse", index: 0, input: ["a=b"], corpse: ret(1), risen: ret(1), agree: true },
      { type: "advisory-attack", t: 2, id: "GHSA-x", input: ["toString=p"], corpse: ret("p"), upstream: ret(undefined), risen: ret(undefined) },
      { type: "possession", t: 3, fn: "parse", input: ["bad"], corpse: ret("x"), risen: ret("y"), repairedInRound: 1 },
      { type: "exorcism", t: 4, fn: "parse", reason: "fix GHSA-x", advisoryId: "GHSA-x" },
      {
        type: "run-finished",
        t: 5,
        status: "risen",
        seed: 42,
        kiroCliVersion: "x",
        sampled: true,
        totals: { functionsVerified: 1, functionsUnverified: 0, inputsRun: 200, possessions: 0, exorcisms: 1, advisories: 1 },
      },
    ];
    const e = buildTrialEvidence(log);
    expect(e.sampledInputs).toHaveLength(1);
    expect(e.attacks).toHaveLength(1);
    expect(e.possessions).toHaveLength(1);
    expect(e.exorcisms).toHaveLength(1);
    expect(e.sampled).toBe(true);
    expect(e.totals?.inputsRun).toBe(200);
  });
});

describe("possessionResolution", () => {
  it("names the repair round when repaired", () => {
    expect(
      possessionResolution({
        type: "possession",
        t: 0,
        fn: "f",
        input: [],
        corpse: ret(1),
        risen: ret(2),
        repairedInRound: 2,
      }),
    ).toMatch(/round 2/);
  });

  it("states the honest possessed outcome when unrepaired", () => {
    expect(
      possessionResolution({
        type: "possession",
        t: 0,
        fn: "f",
        input: [],
        corpse: ret(1),
        risen: ret(2),
        repairedInRound: null,
      }),
    ).toMatch(/not repaired/);
  });
});
