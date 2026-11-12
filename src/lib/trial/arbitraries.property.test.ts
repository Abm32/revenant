// Feature: revenant-core, Property 12: seeded trials repeat
//
// For any seed, generating inputs twice yields identical sequences. Validates
// Requirement 7.9.
//
// See .kiro/steering/testing.md: at least 100 runs; generators cover the real
// input space (every parameter kind, the zero-argument export, varying counts).

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { generateInputs } from "./arbitraries";
import type { ParamKind, VerifiableExport } from "./surface";

const serializableKindArb: fc.Arbitrary<Exclude<ParamKind, "unknown">> = fc.constantFrom(
  "string",
  "number",
  "boolean",
  "array",
  "object",
);

/** A verifiable export with a generated signature (0–4 serializable params).
 *  Params are the normalised `ParamSpec` form (`{ kind }`). */
const exportArb: fc.Arbitrary<VerifiableExport> = fc
  .array(serializableKindArb, { maxLength: 4 })
  .map((kinds) => ({
    name: "f",
    arity: kinds.length,
    params: kinds.map((kind) => ({ kind })),
  }));

describe("Property 12: seeded trials repeat", () => {
  it("generateInputs is deterministic for a given seed and export", () => {
    fc.assert(
      fc.property(
        exportArb,
        fc.integer({ min: 0, max: 2 ** 31 - 1 }),
        fc.integer({ min: 1, max: 50 }),
        (exp, seed, numRuns) => {
          const a = generateInputs(exp, seed, numRuns);
          const b = generateInputs(exp, seed, numRuns);
          expect(a).toHaveLength(numRuns);
          // Deep-equal with NaN handled: JSON cannot encode NaN, so compare
          // with Node's structural equality via Vitest's toEqual.
          expect(a).toEqual(b);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("different seeds generally produce different sequences for non-trivial params", () => {
    // A weak sanity check: with a non-empty signature, two distinct seeds
    // should not collapse to identical sequences (not a correctness property,
    // guards against a broken seed being ignored).
    const exp: VerifiableExport = { name: "f", arity: 1, params: [{ kind: "number" }] };
    const a = generateInputs(exp, 1, 30);
    const b = generateInputs(exp, 999_999, 30);
    expect(a).not.toEqual(b);
  });
});
