// Feature: revenant-core, Property 5: every verdict is explained
// Validates Requirement 3.5: a verdict other than `alive` has at least one
// reason, and every reason names a fact that exists on the input facts.

import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { dependencyFactsArb } from "./testing/arbitraries";
import { verdict } from "./verdict";

describe("Property 5: every verdict is explained", () => {
  it("non-alive verdicts have reasons, and every reason names a real fact", () => {
    fc.assert(
      fc.property(
        dependencyFactsArb(),
        fc.date({ min: new Date("2015-01-01"), max: new Date("2035-01-01") }),
        (facts, now) => {
          const result = verdict(facts, now);
          if (result.verdict !== "alive") {
            expect(result.reasons.length).toBeGreaterThan(0);
          }
          for (const reason of result.reasons) {
            // The named fact must be a real key of the input facts.
            expect(Object.prototype.hasOwnProperty.call(facts, reason.fact)).toBe(true);
            expect(typeof reason.source).toBe("string");
            expect(reason.source.length).toBeGreaterThan(0);
            expect(reason.note.length).toBeGreaterThan(0);
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});
