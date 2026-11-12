// Feature: revenant-core, Property 8: graveyard order is total and stable
//
// For any list of plots, `orderPlots` yields a permutation of the input in
// which no plot precedes a plot of more severe verdict, and sorting twice
// equals sorting once. Validates Requirement 4.1.
//
// See .kiro/steering/testing.md: at least 100 runs; generators cover the real
// input space (empty list, unknown download counts, every verdict).

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { Verdict } from "@/lib/types";
import { orderPlots, type Plot } from "@/lib/order";
import { SEVERITY } from "@/lib/verdict";
import { dependencyFactsArb } from "@/lib/testing/arbitraries";

const verdictArb: fc.Arbitrary<Verdict> = fc.constantFrom(
  "alive",
  "dormant",
  "dying",
  "dead",
);

/** A plot pairs generated facts with a generated verdict. The verdict is drawn
 *  independently of the facts: ordering must hold for any verdict label, not
 *  only the one the engine would assign. */
const plotArb: fc.Arbitrary<Plot> = fc.record({
  facts: dependencyFactsArb(),
  verdict: fc.record({
    verdict: verdictArb,
    reasons: fc.constant([]),
  }),
});

const plotsArb: fc.Arbitrary<Plot[]> = fc.array(plotArb, { maxLength: 40 });

/** Multiset key for permutation checks: identity is not enough because two
 *  generated plots can be structurally equal. Use a stable JSON encoding. */
function key(p: Plot): string {
  return JSON.stringify([p.facts, p.verdict]);
}

function multiset(plots: readonly Plot[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const p of plots) m.set(key(p), (m.get(key(p)) ?? 0) + 1);
  return m;
}

describe("Property 8: graveyard order is total and stable", () => {
  it("is a permutation of the input (no plots added or lost)", () => {
    fc.assert(
      fc.property(plotsArb, (plots) => {
        const sorted = orderPlots(plots);
        expect(sorted).toHaveLength(plots.length);
        expect(multiset(sorted)).toEqual(multiset(plots));
      }),
      { numRuns: 200 },
    );
  });

  it("never lets a plot precede one of more severe verdict", () => {
    fc.assert(
      fc.property(plotsArb, (plots) => {
        const sorted = orderPlots(plots);
        for (let i = 1; i < sorted.length; i++) {
          const prev = SEVERITY[sorted[i - 1]!.verdict.verdict];
          const curr = SEVERITY[sorted[i]!.verdict.verdict];
          // Earlier plot must be at least as severe as the later one.
          expect(prev).toBeGreaterThanOrEqual(curr);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("is idempotent: sorting twice equals sorting once", () => {
    fc.assert(
      fc.property(plotsArb, (plots) => {
        const once = orderPlots(plots);
        const twice = orderPlots(once);
        expect(twice).toEqual(once);
      }),
      { numRuns: 200 },
    );
  });
});
