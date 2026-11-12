// Feature: revenant-core, Property 2: deprecated or archived implies dead
// Validates Requirement 3.1: a known non-null deprecation message, or a
// known-archived repository, forces `dead` regardless of every other field.

import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { dependencyFactsArb } from "./testing/arbitraries";
import { verdict } from "./verdict";

describe("Property 2: deprecated or archived implies dead", () => {
  it("is dead whenever a non-null deprecation message is known", () => {
    fc.assert(
      fc.property(
        dependencyFactsArb(),
        fc.date({ min: new Date("2015-01-01"), max: new Date("2035-01-01") }),
        fc.string({ minLength: 1, maxLength: 40 }),
        (facts, now, message) => {
          const forced = { ...facts, deprecated: { known: true as const, value: message } };
          expect(verdict(forced, now).verdict).toBe("dead");
        },
      ),
      { numRuns: 200 },
    );
  });

  it("is dead whenever the repository is known to be archived", () => {
    fc.assert(
      fc.property(
        dependencyFactsArb(),
        fc.date({ min: new Date("2015-01-01"), max: new Date("2035-01-01") }),
        (facts, now) => {
          const forced = { ...facts, repoArchived: { known: true as const, value: true } };
          expect(verdict(forced, now).verdict).toBe("dead");
        },
      ),
      { numRuns: 200 },
    );
  });
});
