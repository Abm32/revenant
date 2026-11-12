// Feature: revenant-hardening, Property 2: reconciliation is exact on arity
//
// For any surface and ground truth, `reconcile` reports `ok === true` if and
// only if `missing`, `extra`, and `arityMismatch` are all empty. In particular
// an arity disagreement on a shared export always appears in `arityMismatch`
// and always makes the surface not ok. Validates Requirement 3.2.
//
// See .kiro/steering/testing.md: at least 100 runs; generators cover shared
// names with equal and unequal arities, names on one side only, and empties.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type GroundTruth, reconcile } from "./exports";
import type { Surface } from "./surface";

const nameArb = fc.string({ minLength: 1, maxLength: 6 });
const arityArb = fc.integer({ min: 0, max: 5 });

const truthArb: fc.Arbitrary<GroundTruth> = fc
  .uniqueArray(fc.record({ name: nameArb, arity: arityArb }), {
    selector: (e) => e.name,
    maxLength: 8,
  })
  .map((exports) => ({ entry: "index.mjs", exports }));

const surfaceArb: fc.Arbitrary<Surface> = fc
  .uniqueArray(fc.record({ name: nameArb, arity: arityArb }), {
    selector: (e) => e.name,
    maxLength: 8,
  })
  .map((entries) => ({
    entry: "index.mjs",
    exports: entries.map((e) => ({
      name: e.name,
      arity: e.arity,
      params: Array.from({ length: e.arity }, () => ({ kind: "unknown" as const })),
    })),
  }));

describe("Property 2: reconciliation is exact on arity", () => {
  it("ok iff missing, extra, and arityMismatch are all empty", () => {
    fc.assert(
      fc.property(surfaceArb, truthArb, (surface, truth) => {
        const r = reconcile(surface, truth);
        const allEmpty =
          r.missing.length === 0 && r.extra.length === 0 && r.arityMismatch.length === 0;
        expect(r.ok).toBe(allEmpty);
      }),
      { numRuns: 300 },
    );
  });

  it("a shared export with differing arity is always an arityMismatch and not ok", () => {
    fc.assert(
      fc.property(
        nameArb,
        arityArb,
        arityArb,
        (name, a, b) => {
          fc.pre(a !== b);
          const surface: Surface = {
            entry: "index.mjs",
            exports: [
              { name, arity: a, params: Array.from({ length: a }, () => ({ kind: "unknown" as const })) },
            ],
          };
          const truth: GroundTruth = { entry: "index.mjs", exports: [{ name, arity: b }] };
          const r = reconcile(surface, truth);
          expect(r.ok).toBe(false);
          expect(r.arityMismatch).toEqual([{ name, surface: a, truth: b }]);
          expect(r.missing).toEqual([]);
          expect(r.extra).toEqual([]);
        },
      ),
      { numRuns: 200 },
    );
  });
});
