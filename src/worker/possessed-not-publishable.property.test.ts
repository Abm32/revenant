// Feature: revenant-core, Property 13: possessed is never publishable
// Validates: Requirement 8.2, 8.3 (design.md "Correctness properties").
//
// For any trial result with one or more possessions, the publish decision is
// false whatever flags are passed. Publication requires the explicit opt-in
// AND a non-possessed resurrection; a possessed resurrection must never be
// publishable. We generate arbitrary possession counts, flags, and statuses
// and assert the decision is pure data-in/data-out (no I/O, testing.md).

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { publishDecision, resurrectionStatus, type RiseFlags } from "./rise";
import type { Outcome, Possession, TrialResult } from "../lib/trial/types";

const outcomeArb: fc.Arbitrary<Outcome> = fc.oneof(
  fc.record({ kind: fc.constant("return" as const), value: fc.anything() }),
  fc.record({
    kind: fc.constant("throw" as const),
    errorClass: fc.string(),
    message: fc.string(),
  }),
  fc.constant({ kind: "timeout" as const }),
  fc.record({ kind: fc.constant("crash" as const), message: fc.string() }),
);

const possessionArb: fc.Arbitrary<Possession> = fc.record({
  fn: fc.string({ minLength: 1 }),
  input: fc.array(fc.anything()),
  corpse: outcomeArb,
  risen: outcomeArb,
});

const trialArb: fc.Arbitrary<TrialResult> = fc.record({
  seed: fc.integer(),
  isolation: fc.constant("child-process" as const),
  functionsVerified: fc.nat(),
  functionsUnverified: fc.nat(),
  inputsRun: fc.nat(),
  possessions: fc.array(possessionArb),
  exorcisms: fc.constant([]),
  unverifiedSurface: fc.constant([]),
});

const flagsArb: fc.Arbitrary<RiseFlags> = fc.record({
  publish: fc.boolean(),
  openPr: fc.option(fc.string(), { nil: null }),
  npmScope: fc.option(fc.string(), { nil: undefined }),
});

describe("Property 13: possessed is never publishable", () => {
  it("a trial with any possession is never publishable, whatever the flags", () => {
    fc.assert(
      fc.property(trialArb, flagsArb, (trial, flags) => {
        const status = resurrectionStatus(trial);
        const decision = publishDecision(status, flags);
        if (trial.possessions.length > 0) {
          // Possessed: publish must be false regardless of flags.
          expect(status).toBe("possessed");
          expect(decision).toBe(false);
        } else {
          // Not possessed: publish iff the explicit opt-in was passed.
          expect(decision).toBe(flags.publish === true);
        }
      }),
      { numRuns: 200 },
    );
  });
});
