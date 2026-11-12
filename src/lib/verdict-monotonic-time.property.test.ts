// Feature: revenant-core, Property 3: verdict never improves with time
// Validates Requirements 3.2, 3.3, 3.4: for any facts and two scan times
// t1 <= t2, the verdict at t2 is at least as severe as at t1 under the order
// alive < dormant < dying < dead.

import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { dependencyFactsArb } from "./testing/arbitraries";
import { SEVERITY, verdict } from "./verdict";

describe("Property 3: verdict never improves with time", () => {
  it("severity is non-decreasing as the scan time advances", () => {
    fc.assert(
      fc.property(
        dependencyFactsArb(),
        fc.date({ min: new Date("2015-01-01"), max: new Date("2035-01-01") }),
        fc.date({ min: new Date("2015-01-01"), max: new Date("2035-01-01") }),
        (facts, d1, d2) => {
          const t1 = d1.getTime() <= d2.getTime() ? d1 : d2;
          const t2 = d1.getTime() <= d2.getTime() ? d2 : d1;
          const s1 = SEVERITY[verdict(facts, t1).verdict];
          const s2 = SEVERITY[verdict(facts, t2).verdict];
          expect(s2).toBeGreaterThanOrEqual(s1);
        },
      ),
      { numRuns: 300 },
    );
  });
});
