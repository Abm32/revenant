// Feature: revenant-hardening, Property 6: self-agreement uses the trial's own agreement
//
// For any pair of outcomes, the per-input decision the self-agreement check
// makes (`selfAgreesOnPair`) equals `outcomesAgree(a, b)`. The self-agreement
// check and the corpse-vs-risen trial therefore share one notion of agreement
// and cannot drift apart. Validates Requirement 5.4.
//
// See .kiro/steering/testing.md: at least 100 runs; the generator covers every
// outcome kind (return of varied JSON values, throw of varied error classes,
// timeout, crash) on either side, including the boundary where only the kind or
// only the value/class differs.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { outcomesAgree } from "./diff";
import { selfAgreesOnPair } from "./index";
import type { Outcome } from "./types";

const jsonValueArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom(0, -0, 1, Number.NaN, null, "", "x", true, false),
  fc.integer(),
  fc.string(),
  fc.array(fc.integer(), { maxLength: 4 }),
  fc.dictionary(fc.string({ maxLength: 4 }), fc.integer(), { maxKeys: 3 }),
);

const errorClassArb = fc.constantFrom("Error", "TypeError", "RangeError", "SyntaxError");

const outcomeArb: fc.Arbitrary<Outcome> = fc.oneof(
  jsonValueArb.map((value) => ({ kind: "return", value }) as Outcome),
  fc
    .tuple(errorClassArb, fc.string({ maxLength: 8 }))
    .map(([errorClass, message]) => ({ kind: "throw", errorClass, message }) as Outcome),
  fc.constant({ kind: "timeout" } as Outcome),
  fc.string({ maxLength: 8 }).map((message) => ({ kind: "crash", message }) as Outcome),
);

describe("Property 6: self-agreement uses the trial's own agreement", () => {
  it("selfAgreesOnPair equals outcomesAgree for every outcome pair", () => {
    fc.assert(
      fc.property(outcomeArb, outcomeArb, (a, b) => {
        expect(selfAgreesOnPair(a, b)).toBe(outcomesAgree(a, b));
      }),
      { numRuns: 300 },
    );
  });
});
