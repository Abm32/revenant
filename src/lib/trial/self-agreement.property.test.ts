// Feature: revenant-core, Property 10: a package agrees with itself
//
// For any generated surface and inputs, running the trial with the same
// package as corpse and risen yields zero possessions. Validates
// Requirement 7.3.
//
// See .kiro/steering/testing.md: at least 100 runs. To keep process spawning
// bounded, one corpse/risen pair (the same fixture package loaded twice) is
// started once and reused across all generated seeds and surface subsets; the
// children are always terminated afterwards by `withPackagePair`.

import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runTrial } from "./index";
import { withPackagePair } from "./runner";
import type { Surface, SurfaceExport } from "./surface";

const DIR = fileURLToPath(new URL("./__fixtures__/identical", import.meta.url));
const CORPSE = `${DIR}/corpse`;
const RISEN = `${DIR}/risen`;

/** The exports the identical fixture actually provides, with their kinds
 *  (normalised `ParamSpec` form). */
const ALL_EXPORTS: SurfaceExport[] = [
  { name: "add", arity: 2, params: [{ kind: "number" }, { kind: "number" }] },
  { name: "concat", arity: 2, params: [{ kind: "string" }, { kind: "string" }] },
  { name: "lengthOf", arity: 1, params: [{ kind: "array" }] },
];

/** A non-empty subset of the real exports, in any order. */
const surfaceArb: fc.Arbitrary<Surface> = fc
  .subarray(ALL_EXPORTS, { minLength: 1 })
  .map((exports) => ({ entry: "index.mjs", exports }));

describe("Property 10: a package agrees with itself", () => {
  it("yields zero possessions for any seed and surface subset", async () => {
    await withPackagePair(CORPSE, "index.mjs", RISEN, "index.mjs", async (pair) => {
      await fc.assert(
        fc.asyncProperty(
          surfaceArb,
          fc.integer({ min: 0, max: 2 ** 31 - 1 }),
          async (surface, seed) => {
            const result = await runTrial(pair, surface, [], { seed, numRuns: 15 });
            expect(result.possessions).toEqual([]);
            expect(result.exorcisms).toEqual([]);
            expect(result.functionsVerified).toBe(surface.exports.length);
          },
        ),
        { numRuns: 100 },
      );
    });
  }, 120_000);
});
