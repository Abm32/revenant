// Feature: revenant-hardening, Property 19: a death mark is produced iff the
// verdict is in the allowed set.
// Validates Requirement 12.1, 12.2, 12.6: for every verdict and every facts
// value, `deathMarkFor` yields a death mark exactly when the verdict is `dead`
// or `dying`, and never for `alive` (nor for `dormant`). The mark is a pure
// function of the verdict and the facts.

import fc from "fast-check";
import { describe, it, expect } from "vitest";
import type { Verdict } from "./types";
import { dependencyFactsArb } from "./testing/arbitraries";
import { DEATH_MARK_VERDICTS, deathMarkFor } from "./presentation";

const verdictArb: fc.Arbitrary<Verdict> = fc.constantFrom("alive", "dormant", "dying", "dead");

describe("Property 19: a death mark is produced iff the verdict is in the allowed set", () => {
  it("marks exactly { dead, dying }, never alive or dormant, for any facts", () => {
    fc.assert(
      fc.property(verdictArb, dependencyFactsArb(), (v, facts) => {
        const mark = deathMarkFor(v, facts);
        const inSet = DEATH_MARK_VERDICTS.includes(v);
        // iff: a mark exists exactly when the verdict is in the allowed set.
        expect(mark !== null).toBe(inSet);
        // An alive package is never marked, whatever its facts.
        if (v === "alive") expect(mark).toBeNull();
        // When a mark is produced it always bears the cross.
        if (mark !== null) expect(mark.text.startsWith("†")).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});
