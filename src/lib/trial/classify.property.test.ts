// Feature: revenant-core, Property 11: classification is symmetric in agreement
//
// For any two outcomes, `classify(a, b, [])` is `agree` exactly when
// `classify(b, a, [])` is `agree`. Validates Requirement 7.3, 7.4.
//
// See .kiro/steering/testing.md: at least 100 runs; generators cover the real
// input space (every outcome kind, deeply-equal and differing values).

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { classify, outcomesAgree } from "./diff";
import type { Outcome } from "./types";

/** JSON-serializable values an outcome can carry, including boundary values. */
const valueArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom(0, -0, Number.NaN, 1, -1, "", "x", null, true, false),
  fc.integer(),
  fc.string(),
  fc.array(fc.integer(), { maxLength: 4 }),
  fc.dictionary(fc.string({ maxLength: 4 }), fc.integer(), { maxKeys: 3 }),
);

const outcomeArb: fc.Arbitrary<Outcome> = fc.oneof(
  valueArb.map((value) => ({ kind: "return", value }) as Outcome),
  fc
    .record({
      errorClass: fc.constantFrom("Error", "TypeError", "RangeError"),
      message: fc.string({ maxLength: 10 }),
    })
    .map((r) => ({ kind: "throw", ...r }) as Outcome),
  fc.constant({ kind: "timeout" } as Outcome),
  fc.constant({ kind: "crash", message: "exited" } as Outcome),
);

describe("Property 11: classification is symmetric in agreement", () => {
  it("classify(a,b,[]) is agree exactly when classify(b,a,[]) is agree", () => {
    fc.assert(
      fc.property(outcomeArb, outcomeArb, (a, b) => {
        const ab = classify(a, b) === "agree";
        const ba = classify(b, a) === "agree";
        expect(ab).toBe(ba);
      }),
      { numRuns: 300 },
    );
  });

  it("agreement itself is symmetric", () => {
    fc.assert(
      fc.property(outcomeArb, outcomeArb, (a, b) => {
        expect(outcomesAgree(a, b)).toBe(outcomesAgree(b, a));
      }),
      { numRuns: 300 },
    );
  });

  it("without an exorcism, a non-agreeing pair is always a possession", () => {
    fc.assert(
      fc.property(outcomeArb, outcomeArb, (a, b) => {
        if (!outcomesAgree(a, b)) {
          expect(classify(a, b)).toBe("possession");
        }
      }),
      { numRuns: 300 },
    );
  });
});
