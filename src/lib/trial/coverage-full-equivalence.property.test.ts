// Feature: revenant-hardening, Property 8: full equivalence requires full coverage
//
// For any coverage summary, the "full equivalence" claim is permitted only when
// `fullyCovered` is true. Any unverified function, or any omitted parameter of
// a verified function, yields a "partial" claim — a partial result is never
// presented as full equivalence. Validates Requirement 6.3, 6.4.
//
// See .kiro/steering/testing.md: at least 100 runs; the generator covers
// fully-covered sets, sets with an unverified function, sets with an omitted
// parameter, non-self-agreed exports, and the empty set.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { equivalenceClaim, summarizeCoverage } from "./coverage";
import type { ExportPlan } from "./surface";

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

const planArb = fc
  .tuple(
    fc.boolean(),
    fc.integer({ min: 0, max: 4 }),
    fc.boolean(),
    fc.integer({ min: 0, max: 4 }),
  )
  .map(([verified, arity, agreed, rawExercised]) => ({
    plan: makePlan("f", verified, arity, Math.min(rawExercised, arity)),
    agreed,
  }));

const planSetArb = fc
  .array(planArb, { minLength: 0, maxLength: 8 })
  .map((entries) =>
    entries.map((e, i) => ({ plan: { ...e.plan, name: `f${i}` }, agreed: e.agreed })),
  );

describe("Property 8: full equivalence requires full coverage", () => {
  it("claims full only when every function is verified, self-agreed, and fully exercised", () => {
    fc.assert(
      fc.property(planSetArb, (entries) => {
        const plans: ExportPlan[] = entries.map((e) => e.plan);
        const selfAgreed = new Set(entries.filter((e) => e.agreed).map((e) => e.plan.name));
        const cov = summarizeCoverage(plans, selfAgreed);
        const claim = equivalenceClaim(cov);

        const anyUnverified = cov.perFunction.some((f) => !f.verified);
        const anyOmitted = cov.perFunction.some((f) => f.params.omitted.length > 0);

        if (claim === "full") {
          // A full claim forbids any unverified function or omitted parameter.
          expect(anyUnverified).toBe(false);
          expect(anyOmitted).toBe(false);
          expect(cov.fullyCovered).toBe(true);
          expect(plans.length).toBeGreaterThan(0);
        } else {
          // Whenever anything is unverified or omitted, the claim must be partial.
          expect(cov.fullyCovered).toBe(false);
        }

        // The claim is exactly the fullyCovered gate.
        expect(claim).toBe(cov.fullyCovered ? "full" : "partial");
      }),
      { numRuns: 200 },
    );
  });
});
