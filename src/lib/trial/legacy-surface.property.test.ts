// Feature: revenant-hardening, Property 10: legacy surface files still parse
//
// For any `surface.json` in the flat `params: ParamKind[]` form, `parseSurface`
// yields the same export set as before, each flat kind becoming `{ kind }`.
// Validates Requirement 7 (backward compatibility) and 3.1.
//
// See .kiro/steering/testing.md: at least 100 runs; generators cover the real
// input space (every parameter kind, the zero-argument export, several
// exports, empty exports list).

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PARAM_KINDS, parseSurface, type ParamKind } from "./surface";

const kindArb: fc.Arbitrary<ParamKind> = fc.constantFrom(...PARAM_KINDS);

/** A legacy export: a name, an arity, and `arity` flat kind strings. */
const legacyExportArb = fc
  .tuple(
    fc.string({ minLength: 1, maxLength: 12 }),
    fc.array(kindArb, { maxLength: 5 }),
  )
  .map(([name, params]) => ({ name, arity: params.length, params }));

/** A legacy surface file in the flat form. */
const legacySurfaceArb = fc.record({
  entry: fc.constantFrom("index.js", "index.mjs", "lib/main.js", "dist/index.cjs"),
  exports: fc.array(legacyExportArb, { maxLength: 6 }),
});

describe("Property 10: legacy surface files still parse", () => {
  it("accepts the flat form and normalises each kind to { kind }", () => {
    fc.assert(
      fc.property(legacySurfaceArb, (raw) => {
        const parsed = parseSurface(raw);

        // Same entry and same export names/arities, in order.
        expect(parsed.entry).toBe(raw.entry);
        expect(parsed.exports.map((e) => e.name)).toEqual(raw.exports.map((e) => e.name));
        expect(parsed.exports.map((e) => e.arity)).toEqual(raw.exports.map((e) => e.arity));

        // Each flat kind becomes exactly { kind }, preserving order.
        parsed.exports.forEach((exp, i) => {
          const original = raw.exports[i]!;
          expect(exp.params).toEqual(original.params.map((kind) => ({ kind })));
        });
      }),
      { numRuns: 200 },
    );
  });
});
