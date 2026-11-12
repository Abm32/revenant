// Feature: revenant-hardening, Property 13: a witness on which corpse and risen agree fails validation
//
// A declared exorcism's witness is valid only when the exorcism predicate
// matches the witness AND the corpse and risen outcomes really differ on it
// (decided by the trial's own `outcomesAgree`). So whenever the two agree, or
// the predicate does not match, `witnessValid` is false: a claimed fix that
// changes nothing observable is not a real fix. Validates Requirement 10.5,
// 10.10.
//
// See .kiro/steering/testing.md: at least 100 runs; the generator covers all
// four combinations of (predicate matched, outcomes agreed) and ties the
// agreement input to the trial's own `outcomesAgree` over generated outcomes.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { witnessValid } from "./advisories";
import { outcomesAgree } from "./trial/diff";
import type { Outcome } from "./trial/types";

const outcomeArb: fc.Arbitrary<Outcome> = fc.oneof(
  fc.record({ kind: fc.constant("return" as const), value: fc.jsonValue() }),
  fc.record({
    kind: fc.constant("throw" as const),
    errorClass: fc.constantFrom("TypeError", "URIError", "RangeError", "Error"),
    message: fc.string(),
  }),
  fc.constant({ kind: "timeout" as const }),
  fc.record({ kind: fc.constant("crash" as const), message: fc.string() }),
);

describe("Property 13: a witness on which corpse and risen agree fails validation", () => {
  it("is valid iff the predicate matched and the outcomes genuinely differ", () => {
    fc.assert(
      fc.property(fc.boolean(), outcomeArb, outcomeArb, (predicateMatched, corpse, risen) => {
        const agreed = outcomesAgree(corpse, risen);
        const valid = witnessValid(predicateMatched, agreed);
        // Valid exactly when the predicate matched and the two disagree.
        expect(valid).toBe(predicateMatched && !agreed);
        // Specifically: agreement on the witness is always invalid.
        if (agreed) expect(valid).toBe(false);
      }),
      { numRuns: 300 },
    );
  });

  it("is always invalid when corpse and risen are identical outcomes", () => {
    fc.assert(
      fc.property(fc.boolean(), outcomeArb, (predicateMatched, o) => {
        // A corpse/risen pair that is the same outcome always agrees.
        expect(witnessValid(predicateMatched, outcomesAgree(o, o))).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});
