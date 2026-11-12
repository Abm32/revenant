// Feature: revenant-core, Property 4: unknown never condemns
// Validates Requirements 3.6 and 2.3: replacing a known fact with unknown
// never makes the verdict more severe. A failing data source must never
// produce a worse verdict than complete data would.

import fc from "fast-check";
import { describe, it, expect } from "vitest";
import type { DependencyFacts } from "./types";
import { dependencyFactsArb } from "./testing/arbitraries";
import { SEVERITY, verdict } from "./verdict";

// The facts the verdict actually reads. Making any of these unknown must not
// raise severity.
const INPUT_FACTS: (keyof DependencyFacts)[] = [
  "deprecated",
  "repoArchived",
  "latestPublishedAt",
  "advisories",
];

describe("Property 4: unknown never condemns", () => {
  it("replacing any one known fact with unknown does not increase severity", () => {
    fc.assert(
      fc.property(
        dependencyFactsArb(),
        fc.date({ min: new Date("2015-01-01"), max: new Date("2035-01-01") }),
        fc.constantFrom(...INPUT_FACTS),
        (facts, now, field) => {
          const baseSeverity = SEVERITY[verdict(facts, now).verdict];
          const blinded: DependencyFacts = {
            ...facts,
            [field]: { known: false, why: "blinded for property 4" },
          };
          const blindedSeverity = SEVERITY[verdict(blinded, now).verdict];
          expect(blindedSeverity).toBeLessThanOrEqual(baseSeverity);
        },
      ),
      { numRuns: 300 },
    );
  });
});
