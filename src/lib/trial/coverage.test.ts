// Example tests for the coverage model (revenant-hardening task 6.4).
// Requirement 6.1, 6.2, 6.5.

import { describe, expect, it } from "vitest";
import { summarizeCoverage } from "./coverage";
import type { ExportPlan } from "./surface";

/** A verified plan exercising every parameter (no omissions). */
function verifiedPlan(name: string, arity: number): ExportPlan {
  return {
    name,
    arity,
    verified: true,
    exercised: Array.from({ length: arity }, (_, index) => ({
      index,
      spec: { kind: "number" as const },
    })),
    omitted: [],
  };
}

/** A verified plan that omits one optional parameter at `omitIndex`. */
function partiallyCoveredPlan(name: string, arity: number, omitIndex: number): ExportPlan {
  const exercised = [];
  const omitted = [];
  for (let index = 0; index < arity; index++) {
    if (index === omitIndex) {
      omitted.push({ index, reason: "optional parameter of unknown kind omitted" });
    } else {
      exercised.push({ index, spec: { kind: "number" as const } });
    }
  }
  return { name, arity, verified: true, exercised, omitted };
}

/** An unverified plan (a required parameter could not be generated). */
function unverifiedPlan(name: string, arity: number): ExportPlan {
  return {
    name,
    arity,
    verified: false,
    exercised: [],
    omitted: [],
    unverifiedReason: "required parameter #0 is of unknown kind and cannot be generated",
  };
}

describe("summarizeCoverage: fully covered (Requirement 6.4)", () => {
  it("reports fullyCovered when every function is verified, self-agreed, and exercises every parameter", () => {
    const plans = [verifiedPlan("add", 2), verifiedPlan("now", 0)];
    const selfAgreed = new Set(["add", "now"]);
    const cov = summarizeCoverage(plans, selfAgreed);

    expect(cov.functionsVerified).toBe(2);
    expect(cov.functionsUnverified).toBe(0);
    expect(cov.fullyCovered).toBe(true);
    expect(cov.perFunction).toEqual([
      { name: "add", verified: true, selfAgreed: true, params: { name: "add", exercised: [0, 1], omitted: [] } },
      { name: "now", verified: true, selfAgreed: true, params: { name: "now", exercised: [], omitted: [] } },
    ]);
  });
});

describe("summarizeCoverage: partially covered (Requirement 6.1, 6.2, 6.3)", () => {
  it("is not fullyCovered when a verified function omits an optional parameter", () => {
    const plans = [verifiedPlan("add", 2), partiallyCoveredPlan("encode", 2, 1)];
    const selfAgreed = new Set(["add", "encode"]);
    const cov = summarizeCoverage(plans, selfAgreed);

    expect(cov.functionsVerified).toBe(2);
    expect(cov.functionsUnverified).toBe(0);
    // An omitted parameter means coverage is partial, never full equivalence.
    expect(cov.fullyCovered).toBe(false);
    const encode = cov.perFunction.find((f) => f.name === "encode")!;
    expect(encode.params.exercised).toEqual([0]);
    expect(encode.params.omitted).toEqual([1]);
  });

  it("is not fullyCovered when any function is unverified, and totals add up", () => {
    const plans = [verifiedPlan("add", 2), unverifiedPlan("mystery", 1)];
    const selfAgreed = new Set(["add"]); // mystery was never run
    const cov = summarizeCoverage(plans, selfAgreed);

    expect(cov.functionsVerified).toBe(1);
    expect(cov.functionsUnverified).toBe(1);
    expect(cov.functionsVerified + cov.functionsUnverified).toBe(plans.length);
    expect(cov.fullyCovered).toBe(false);
  });

  it("does not count a verified plan that disagreed with itself as verified", () => {
    const plans = [verifiedPlan("rng", 0)];
    const selfAgreed = new Set<string>(); // rng failed self-agreement
    const cov = summarizeCoverage(plans, selfAgreed);

    expect(cov.functionsVerified).toBe(0);
    expect(cov.functionsUnverified).toBe(1);
    expect(cov.perFunction[0]).toEqual({
      name: "rng",
      verified: false,
      selfAgreed: false,
      params: { name: "rng", exercised: [], omitted: [] },
    });
    expect(cov.fullyCovered).toBe(false);
  });
});
