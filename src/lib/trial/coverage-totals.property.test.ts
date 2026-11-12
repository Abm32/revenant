// Feature: revenant-hardening, Property 7: coverage totals add up
//
// For any set of export plans and any self-agreement set, the coverage summary
// satisfies: `functionsVerified + functionsUnverified` equals the number of
// plans (the ground-truth exports considered), and `fullyCovered` is true iff
// there is at least one function and every function is both verified (planned
// verified AND self-agreed) and exercises every parameter (no omissions).
// Validates Requirement 6.4, 6.5.
//
// See .kiro/steering/testing.md: at least 100 runs; the generator covers
// verified and unverified plans, plans with and without omitted parameters,
// self-agreed and non-self-agreed exports, and the empty plan set.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { summarizeCoverage } from "./coverage";
import type { ExportPlan } from "./surface";

/** Build an export plan with the given shape. `arity` positional parameters are
 *  split: the first `exercisedCount` are exercised, the rest omitted (only
 *  meaningful when `verified`). */
function makePlan(
  name: string,
  verified: boolean,
  arity: number,
  exercisedCount: number,
): ExportPlan {
  const exercised = [];
  const omitted = [];
  if (verified) {
    for (let i = 0; i < arity; i++) {
      if (i < exercisedCount) exercised.push({ index: i, spec: { kind: "number" as const } });
      else omitted.push({ index: i, reason: "optional omitted" });
    }
  }
  return {
    name,
    arity,
    verified,
    exercised,
    omitted,
    ...(verified ? {} : { unverifiedReason: "required parameter cannot be generated" }),
  };
}

const planArb: fc.Arbitrary<ExportPlan & { agreed: boolean }> = fc
  .tuple(
    fc.boolean(), // verified (plan level)
    fc.integer({ min: 0, max: 5 }), // arity
    fc.boolean(), // self-agreed
    fc.integer({ min: 0, max: 5 }), // raw exercised count (clamped below)
  )
  .map(([verified, arity, agreed, rawExercised]) => {
    const exercisedCount = Math.min(rawExercised, arity);
    const plan = makePlan("f", verified, arity, exercisedCount);
    return { ...plan, agreed };
  });

const planSetArb = fc
  .array(planArb, { minLength: 0, maxLength: 8 })
  // Give each plan a distinct name so the self-agreement set is unambiguous.
  .map((plans) => plans.map((p, i) => ({ ...p, name: `f${i}` })));

describe("Property 7: coverage totals add up", () => {
  it("verified + unverified equals plan count, and fullyCovered iff all verified with no omissions", () => {
    fc.assert(
      fc.property(planSetArb, (plans) => {
        const selfAgreed = new Set(plans.filter((p) => p.agreed).map((p) => p.name));
        const bare: ExportPlan[] = plans.map(({ agreed: _agreed, ...plan }) => plan);
        const cov = summarizeCoverage(bare, selfAgreed);

        // Totals partition the plans.
        expect(cov.functionsVerified + cov.functionsUnverified).toBe(bare.length);
        expect(cov.perFunction).toHaveLength(bare.length);

        // Independent recomputation of the full-coverage predicate.
        const expectedFull =
          bare.length > 0 &&
          bare.every(
            (p) => p.verified && selfAgreed.has(p.name) && p.omitted.length === 0,
          );
        expect(cov.fullyCovered).toBe(expectedFull);
      }),
      { numRuns: 200 },
    );
  });
});
