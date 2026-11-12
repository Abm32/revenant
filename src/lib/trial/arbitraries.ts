// Trial input generation (task 9.3, 9.4).
// Contract: see .kiro/specs/revenant-core/design.md ("Trial harness",
// `arbitraries.ts`) and Requirement 7.2, 7.9.
//
// Maps a parameter kind to a `fast-check` arbitrary that includes the boundary
// values called for by the design (empty string, 0, -0, NaN, large integers,
// empty array, nested objects). The generated values must be JSON-serializable
// so they can cross the IPC boundary to the package child processes.
//
// Seeded and reproducible (Requirement 7.9 / Property 12): `generateInputs`
// uses `fc.sample` with the given seed, so the same seed yields the same input
// sequence for the same export.

import fc from "fast-check";
import type { ParamKind, VerifiableExport } from "./surface";

/** A large integer boundary that stays an exact IEEE-754 double. */
const BIG_INT = Number.MAX_SAFE_INTEGER;

/** Boundary-heavy number arbitrary. Includes 0, -0, NaN, ±Infinity, and large
 *  magnitudes so corpse/risen numeric edge cases are exercised (design.md). */
const numberArb: fc.Arbitrary<number> = fc.oneof(
  fc.constantFrom(0, -0, Number.NaN, Infinity, -Infinity, 1, -1, BIG_INT, -BIG_INT),
  fc.integer(),
  fc.double({ noDefaultInfinity: false, noNaN: false }),
);

/** Boundary-heavy string arbitrary: empty string, whitespace, unicode. */
const stringArb: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom("", " ", "\n", "0", "null", "undefined", "💀"),
  fc.string(),
);

/** A JSON-serializable scalar used inside generated arrays and objects. */
const jsonScalarArb: fc.Arbitrary<unknown> = fc.oneof(
  stringArb,
  numberArb,
  fc.boolean(),
  fc.constant(null),
);

/** Arrays include the empty array and arrays of mixed scalars. */
const arrayArb: fc.Arbitrary<unknown[]> = fc.oneof(
  fc.constant([] as unknown[]),
  fc.array(jsonScalarArb, { maxLength: 6 }),
);

/** Plain objects, including the empty object and one nested level. */
const objectArb: fc.Arbitrary<Record<string, unknown>> = fc.oneof(
  fc.constant({} as Record<string, unknown>),
  fc.dictionary(fc.string({ maxLength: 8 }), jsonScalarArb, { maxKeys: 5 }),
  fc.dictionary(
    fc.string({ maxLength: 8 }),
    fc.dictionary(fc.string({ maxLength: 6 }), jsonScalarArb, { maxKeys: 3 }),
    { maxKeys: 3 },
  ),
);

/** Map a single parameter kind to its arbitrary. `unknown` has no mapping and
 *  must be filtered out before this is called (see `partitionSurface`). */
export function arbitraryForKind(kind: Exclude<ParamKind, "unknown">): fc.Arbitrary<unknown> {
  switch (kind) {
    case "string":
      return stringArb;
    case "number":
      return numberArb;
    case "boolean":
      return fc.boolean();
    case "array":
      return arrayArb;
    case "object":
      return objectArb;
  }
}

/** An arbitrary producing a full argument tuple for one verifiable export. */
export function argsArbitrary(exp: VerifiableExport): fc.Arbitrary<unknown[]> {
  if (exp.params.length === 0) return fc.constant([] as unknown[]);
  return fc.tuple(...exp.params.map(arbitraryForKind));
}

/**
 * Generate a reproducible sequence of argument tuples for one export
 * (Requirement 7.2: at least 200 inputs; 7.9: seeded repeats).
 *
 * Uses `fc.sample(arb, { seed, numRuns })`, which is deterministic for a given
 * seed (Property 12). The default count satisfies the ≥200-inputs requirement.
 */
export function generateInputs(
  exp: VerifiableExport,
  seed: number,
  numRuns = 200,
): unknown[][] {
  return fc.sample(argsArbitrary(exp), { seed, numRuns });
}
