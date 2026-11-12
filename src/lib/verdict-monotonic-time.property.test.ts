// Feature: revenant-core, Property 3: verdict never improves with time
// Validates Requirements 3.2, 3.3, 3.4: for any facts and two scan times
// t1 <= t2, the verdict at t2 is at least as severe as at t1 under the order
// alive < dormant < dying < dead.
//
// Property 3 is a statement about two valid, ordered instants, so its
// generator is constrained to valid dates (noInvalidDate: true). Invalid scan
// times are defined behaviour but are a separate concern, covered by the
// invalid-scan-time property below and by verdict.test.ts.

import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { dependencyFactsArb } from "./testing/arbitraries";
import { SEVERITY, verdict } from "./verdict";

const validScanTime = fc.date({
  min: new Date("2015-01-01"),
  max: new Date("2035-01-01"),
  noInvalidDate: true,
});

describe("Property 3: verdict never improves with time", () => {
  it("severity is non-decreasing as the scan time advances", () => {
    fc.assert(
      fc.property(
        dependencyFactsArb(),
        validScanTime,
        validScanTime,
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

// Feature: revenant-core, Property 14: invalid scan time never condemns on age
// Validates Requirement 3.6: an invalid scan time makes the package age
// unknown, so the age-based criteria (dying, dormant) are never satisfied.
// A dead verdict (deprecated/archived) is independent of the scan time and is
// therefore unaffected; this property only rules out dying and dormant.
describe("Property 14: invalid scan time never yields dying or dormant", () => {
  it("never produces an age-based verdict for an invalid 'now'", () => {
    fc.assert(
      fc.property(dependencyFactsArb(), (facts) => {
        const v = verdict(facts, new Date(NaN)).verdict;
        expect(v === "dying" || v === "dormant").toBe(false);
      }),
      { numRuns: 300 },
    );
  });
});
