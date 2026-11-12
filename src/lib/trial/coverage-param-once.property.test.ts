// Feature: revenant-hardening, Property 4: coverage records every parameter exactly once
//
// For any export, the coverage derived from its plan records each parameter
// index in exactly one of `exercised` or `omitted` — never both, never
// neither — for a verified function. For an unverified function nothing is
// exercised (the function is set aside whole), so its coverage lists are empty.
// Validates Requirement 6.1, 4.3.
//
// See .kiro/steering/testing.md: at least 100 runs; the generator covers
// generatable and un-generatable kinds, optional and required parameters, the
// zero-argument export, and literals that make even an `unknown` generatable.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { summarizeCoverage } from "./coverage";
import { planExport, type ParamSpec, type ScalarKind, type SurfaceExport } from "./surface";

const scalarKindArb: fc.Arbitrary<ScalarKind> = fc.constantFrom(
  "string",
  "number",
  "boolean",
  "array",
  "object",
  "unknown",
);

const paramSpecArb: fc.Arbitrary<ParamSpec> = fc
  .tuple(scalarKindArb, fc.boolean(), fc.boolean())
  .map(([kind, optional, withLiterals]) => {
    const spec: ParamSpec = { kind };
    if (optional) spec.optional = true;
    if (withLiterals) spec.literals = [0, 1];
    return spec;
  });

const exportArb: fc.Arbitrary<SurfaceExport> = fc
  .array(paramSpecArb, { minLength: 0, maxLength: 6 })
  .map((params) => ({ name: "f", arity: params.length, params }));

describe("Property 4: coverage records every parameter exactly once", () => {
  it("each parameter index appears in exactly one of exercised/omitted for a verified function", () => {
    fc.assert(
      fc.property(exportArb, (exp) => {
        const plan = planExport(exp);
        // Self-agreement is orthogonal here; assume the function agreed so its
        // coverage reflects the plan's exercised/omitted split.
        const cov = summarizeCoverage([plan], new Set([plan.name]));
        const pc = cov.perFunction[0]!.params;

        const seen = [...pc.exercised, ...pc.omitted];
        // No index appears twice.
        expect(new Set(seen).size).toBe(seen.length);
        // No index appears in both lists.
        for (const i of pc.exercised) expect(pc.omitted).not.toContain(i);

        if (plan.verified) {
          // Every parameter index is covered exactly once.
          const expected = Array.from({ length: exp.arity }, (_, i) => i).sort((a, b) => a - b);
          expect([...seen].sort((a, b) => a - b)).toEqual(expected);
        } else {
          // An unverified function exercises nothing.
          expect(pc.exercised).toEqual([]);
          expect(pc.omitted).toEqual([]);
        }
      }),
      { numRuns: 200 },
    );
  });
});
