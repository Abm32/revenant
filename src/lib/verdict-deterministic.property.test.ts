// Feature: revenant-core, Property 1: verdict is deterministic
// Validates Requirement 3.7: verdict is a deterministic function of the
// dependency facts and the scan time only.

import fc from "fast-check";
import { isDeepStrictEqual } from "node:util";
import { describe, it } from "vitest";
import { dependencyFactsArb } from "./testing/arbitraries";
import { verdict } from "./verdict";

describe("Property 1: verdict is deterministic", () => {
  it("returns deeply equal results when called twice with the same inputs", () => {
    fc.assert(
      fc.property(
        dependencyFactsArb(),
        fc.date({ min: new Date("2015-01-01"), max: new Date("2035-01-01") }),
        (facts, now) => {
          const a = verdict(facts, now);
          const b = verdict(facts, now);
          return isDeepStrictEqual(a, b);
        },
      ),
      { numRuns: 300 },
    );
  });
});
