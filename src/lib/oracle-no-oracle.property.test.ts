// Feature: revenant-hardening, Property 17: no oracle is never `fixed` and
// never publishable.
//
// For any advisory the necromancer marked `fixed` with no available oracle,
// the checked disposition is `fix-claimed-unverified`, never `fixed`; and a
// resurrection carrying any `fix-claimed-unverified` disposition is never
// advisory-clear, so it is never publishable. Validates Requirement 11.3,
// 11.8, 11.11.
//
// See .kiro/steering/testing.md: at least 100 runs.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkedStatus, type OracleResult } from "./oracle";
import { advisoriesClear, type AdvisoryDisposition } from "./advisories";

const whyArb = fc.string({ maxLength: 40 });

describe("Property 17: no oracle is never fixed", () => {
  it("a no-oracle result is always fix-claimed-unverified", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 8 }), whyArb, (id, why) => {
        const result: OracleResult = { id, hasOracle: false, why };
        expect(checkedStatus(result)).toBe("fix-claimed-unverified");
      }),
      { numRuns: 200 },
    );
  });

  it("any fix-claimed-unverified disposition makes the accounting not clear", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            id: fc.string({ minLength: 1, maxLength: 6 }),
            status: fc.constant("fixed" as const),
            rationale: fc.constant("checked"),
          }),
          { maxLength: 4 },
        ),
        fc.string({ minLength: 1, maxLength: 6 }),
        (fixedOnes, unverifiedId) => {
          // Build a disposition set where exactly one id is fix-claimed-unverified.
          const dispositions: AdvisoryDisposition[] = [
            ...fixedOnes.map((d, i) => ({ ...d, id: `fixed-${i}` })),
            { id: unverifiedId, status: "fix-claimed-unverified", reason: "no oracle" },
          ];
          const supplied = dispositions.map((d) => d.id);
          const clear = advisoriesClear({ known: true, supplied, dispositions });
          expect(clear).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });
});
