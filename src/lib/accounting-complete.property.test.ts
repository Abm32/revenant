// Feature: revenant-hardening, Property 11: accounting is complete exactly when the id sets are equal
//
// For any list of supplied advisory ids and any advisories.json dispositions,
// `accountingComplete` is true iff the set of ids the accounting covers equals
// the set of supplied ids with no missing id, no extra id, and each id exactly
// once. Validates Requirement 10.4, 10.10.
//
// See .kiro/steering/testing.md: at least 100 runs; the generator covers the
// empty set, complete accountings, missing ids, extra ids, and duplicates.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { accountingComplete, type AdvisoryDisposition } from "./advisories";

const idArb = fc.string({ minLength: 1, maxLength: 6 });

/** A disposition over a chosen id (fixed or not-fixed; the distinction is
 *  irrelevant to completeness, which is purely about the id sets). */
function dispositionFor(id: string, fixed: boolean): AdvisoryDisposition {
  return fixed
    ? { id, status: "fixed", rationale: "x" }
    : { id, status: "not-fixed", reason: "x" };
}

describe("Property 11: accounting is complete exactly when the id sets are equal", () => {
  it("matches an independent set-equality computation", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(idArb, { maxLength: 8 }), // supplied ids (unique)
        fc.array(fc.tuple(idArb, fc.boolean()), { maxLength: 10 }), // raw dispositions, possibly bad
        (supplied, raw) => {
          const dispositions = raw.map(([id, fixed]) => dispositionFor(id, fixed));

          // Independent oracle: complete iff every supplied id appears exactly
          // once in the dispositions and no disposition names an unsupplied id.
          const suppliedSet = new Set(supplied);
          const ids = dispositions.map((d) => d.id);
          const noExtra = ids.every((id) => suppliedSet.has(id));
          const counts = new Map<string, number>();
          for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
          const eachOnce = [...suppliedSet].every((id) => counts.get(id) === 1);
          const noDuplicate = [...counts.values()].every((c) => c === 1);
          const expected = noExtra && eachOnce && noDuplicate;

          expect(accountingComplete(supplied, dispositions)).toBe(expected);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("is always true for a disposition set that is exactly the supplied ids once each", () => {
    fc.assert(
      fc.property(fc.uniqueArray(idArb, { maxLength: 8 }), fc.array(fc.boolean(), { maxLength: 8 }), (supplied, fixes) => {
        const dispositions = supplied.map((id, i) => dispositionFor(id, fixes[i] ?? true));
        expect(accountingComplete(supplied, dispositions)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});
