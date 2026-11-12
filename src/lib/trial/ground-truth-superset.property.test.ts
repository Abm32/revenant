// Feature: revenant-hardening, Property 1: ground truth is a superset of the trial surface
//
// For any surface accepted by reconciliation (`ok === true`), every export the
// trial would exercise is present in the ground-truth exports — i.e. `extra` is
// empty. Equivalently, an accepted surface never names an export absent from
// ground truth. Validates Requirement 2.4 and 3.2.
//
// See .kiro/steering/testing.md: at least 100 runs; generators cover the real
// input space (empty export lists, shared and disjoint names, arity on either
// side of a match).

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type GroundTruth, reconcile } from "./exports";
import type { Surface } from "./surface";

const nameArb = fc.string({ minLength: 1, maxLength: 6 });
const arityArb = fc.integer({ min: 0, max: 5 });

/** A ground truth with a unique set of (name, arity) function exports. */
const truthArb: fc.Arbitrary<GroundTruth> = fc
  .uniqueArray(fc.record({ name: nameArb, arity: arityArb }), {
    selector: (e) => e.name,
    maxLength: 8,
  })
  .map((exports) => ({ entry: "index.mjs", exports }));

/** A surface with a unique set of exports; params are placeholders of the
 *  declared arity (reconcile only reads name and arity). */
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

describe("Property 1: ground truth is a superset of the trial surface", () => {
  it("an accepted surface never has extra exports", () => {
    fc.assert(
      fc.property(surfaceArb, truthArb, (surface, truth) => {
        const r = reconcile(surface, truth);
        if (r.ok) {
          // Accepted ⇒ nothing in the surface is absent from ground truth.
          expect(r.extra).toEqual([]);
          // And every surface export name is a ground-truth name.
          const truthNames = new Set(truth.exports.map((e) => e.name));
          for (const s of surface.exports) {
            expect(truthNames.has(s.name)).toBe(true);
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  it("is non-vacuous: a surface built from ground truth is accepted with no extra", () => {
    fc.assert(
      fc.property(truthArb, (truth) => {
        // A surface that exactly mirrors ground truth must be accepted.
        const surface: Surface = {
          entry: truth.entry,
          exports: truth.exports.map((e) => ({
            name: e.name,
            arity: e.arity,
            params: Array.from({ length: e.arity }, () => ({ kind: "unknown" as const })),
          })),
        };
        const r = reconcile(surface, truth);
        expect(r.ok).toBe(true);
        expect(r.extra).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
});
