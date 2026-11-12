// Feature: revenant-hardening, Property 20: an exorcism is justified only by an
// applicable advisory.
//
// For any `predicateMatched` flag and any `corpseVulnerable` flag,
// `classifyDivergence` is "exorcised" iff BOTH are true, and "possession"
// otherwise. So a predicate match on an input where the corpse is not
// advisory-vulnerable is always a possession (drift), never an exorcism.
// Validates Requirement 13.1, 13.3, 13.7.
//
// See .kiro/steering/testing.md: at least 100 runs; the two booleans span the
// whole input space of the pure decision, so the generator covers every case
// on both sides of the justification threshold.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { classifyDivergence, corpseVulnerable } from "./oracle";
import type { Outcome } from "./trial/types";

describe("Property 20: an exorcism is justified iff predicate-matched and advisory-vulnerable", () => {
  it("is exorcised exactly when both flags are true", () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), (predicateMatched, vulnerable) => {
        const verdict = classifyDivergence(predicateMatched, vulnerable);
        const shouldExorcise = predicateMatched && vulnerable;
        expect(verdict).toBe(shouldExorcise ? "exorcised" : "possession");
      }),
      { numRuns: 200 },
    );
  });

  it("classifies a predicate match on a non-vulnerable corpse as a possession (drift)", () => {
    // Model the real querystringify defect: the exorcism predicate matches, but
    // the corpse's outcome carries no security-relevant key (a plain parse
    // result such as { a: 'b+c' }), so the corpse is not advisory-vulnerable
    // and the divergence must be drift.
    const plainKeyArb = fc.string({ maxLength: 6 }).filter((k) => {
      const reserved = new Set([
        ...Object.getOwnPropertyNames(Object.prototype),
        "__proto__",
        "constructor",
        "prototype",
      ]);
      return k.length > 0 && !reserved.has(k);
    });
    fc.assert(
      fc.property(
        fc.dictionary(plainKeyArb, fc.string({ maxLength: 6 }), { maxKeys: 4 }),
        (value) => {
          const corpse: Outcome = { kind: "return", value };
          // No security-relevant own key ⇒ corpse not vulnerable ⇒ a matched
          // predicate still yields a possession.
          expect(corpseVulnerable(corpse)).toBe(false);
          expect(classifyDivergence(true, corpseVulnerable(corpse))).toBe("possession");
        },
      ),
      { numRuns: 200 },
    );
  });

  it("classifies a predicate match on a vulnerable corpse as exorcised", () => {
    const securityNames = [
      ...Object.getOwnPropertyNames(Object.prototype),
      "__proto__",
      "constructor",
      "prototype",
    ];
    fc.assert(
      fc.property(
        fc.constantFrom(...securityNames),
        fc.string({ maxLength: 6 }),
        (secName, v) => {
          const value: Record<string, unknown> = {};
          Object.defineProperty(value, secName, {
            value: v,
            enumerable: true,
            configurable: true,
            writable: true,
          });
          const corpse: Outcome = { kind: "return", value };
          expect(corpseVulnerable(corpse)).toBe(true);
          expect(classifyDivergence(true, corpseVulnerable(corpse))).toBe("exorcised");
        },
      ),
      { numRuns: 200 },
    );
  });
});
