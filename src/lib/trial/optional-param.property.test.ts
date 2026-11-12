// Feature: revenant-hardening, Property 3: omitting an optional parameter never reduces the verified set
//
// For any export signature, making one parameter optional never moves the
// function from verified to unverified: a parameter that would make the
// function unverified when required (an un-generatable `unknown`) must not do
// so once it is optional, and a function that was already verified stays
// verified. Validates Requirement 4.2, 4.4.
//
// See .kiro/steering/testing.md: at least 100 runs; generators cover the real
// input space (generatable and un-generatable kinds, several params, the
// zero-argument export, every parameter position).

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { planExport, type ParamSpec, type ScalarKind, type SurfaceExport } from "./surface";

const scalarKindArb: fc.Arbitrary<ScalarKind> = fc.constantFrom(
  "string",
  "number",
  "boolean",
  "array",
  "object",
  "unknown",
);

/** A simple param spec: a kind, sometimes already optional, sometimes a small
 *  literal set that makes even an `unknown` kind generatable. */
const paramSpecArb: fc.Arbitrary<ParamSpec> = fc
  .tuple(scalarKindArb, fc.boolean(), fc.boolean())
  .map(([kind, optional, withLiterals]) => {
    const spec: ParamSpec = { kind };
    if (optional) spec.optional = true;
    if (withLiterals) spec.literals = [0, 1];
    return spec;
  });

const exportArb: fc.Arbitrary<{ exp: SurfaceExport; index: number }> = fc
  .array(paramSpecArb, { minLength: 1, maxLength: 6 })
  .chain((params) =>
    fc.integer({ min: 0, max: params.length - 1 }).map((index) => ({
      exp: { name: "f", arity: params.length, params },
      index,
    })),
  );

describe("Property 3: omitting an optional parameter never reduces the verified set", () => {
  it("making a parameter optional never flips verified from true to false", () => {
    fc.assert(
      fc.property(exportArb, ({ exp, index }) => {
        const baseline = planExport(exp);

        // Same signature, but the chosen parameter is now optional.
        const madeOptional: SurfaceExport = {
          ...exp,
          params: exp.params.map((spec, i) =>
            i === index ? { ...spec, optional: true } : spec,
          ),
        };
        const relaxed = planExport(madeOptional);

        // Verified can only stay the same or improve (false → true), never
        // regress from true → false (Requirement 4.4).
        if (baseline.verified) {
          expect(relaxed.verified).toBe(true);
        }

        // And if the only thing blocking verification was that one param
        // being a required un-generatable, making it optional must verify.
        const blocker = exp.params[index]!;
        const blockerUngeneratable =
          blocker.kind === "unknown" && !(blocker.literals && blocker.literals.length > 0);
        const othersAllGeneratable = exp.params.every((spec, i) => {
          if (i === index) return true;
          const generatable = spec.kind !== "unknown" || (spec.literals?.length ?? 0) > 0;
          return generatable || spec.optional === true;
        });
        if (blockerUngeneratable && othersAllGeneratable && !blocker.optional) {
          expect(relaxed.verified).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });
});
