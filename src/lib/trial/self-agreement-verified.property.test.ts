// Feature: revenant-hardening, Property 5: a function that disagrees with itself is never verified
//
// For any seed and any surface subset that includes a non-deterministic export
// (`flaky`, which returns a fresh random number each call), the self-agreement
// check marks it non-deterministic: it appears in `unverifiedSurface` with the
// "disagreed with itself" reason and is never counted in `functionsVerified`.
// The deterministic export (`pure`) stays verified. Validates Requirement 5.2,
// 5.3.
//
// See .kiro/steering/testing.md: at least 100 runs. One corpse/risen pair is
// started once and reused across all generated seeds and subsets to keep
// process spawning bounded; the children are always terminated by
// `withPackagePair`.

import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runTrial } from "./index";
import { withPackagePair } from "./runner";
import type { Surface, SurfaceExport } from "./surface";

const DIR = fileURLToPath(new URL("./__fixtures__/nondeterministic", import.meta.url));
const CORPSE = `${DIR}/corpse`;
const RISEN = `${DIR}/risen`;

const PURE: SurfaceExport = { name: "pure", arity: 1, params: [{ kind: "number" }] };
const FLAKY: SurfaceExport = { name: "flaky", arity: 1, params: [{ kind: "number" }] };

/** A surface that always includes the non-deterministic `flaky` export and
 *  sometimes also the deterministic `pure` export, in either order. */
const surfaceArb: fc.Arbitrary<Surface> = fc
  .subarray([PURE], { minLength: 0 })
  .chain((maybePure) =>
    fc.boolean().map((flakyFirst) => {
      const exports = flakyFirst ? [FLAKY, ...maybePure] : [...maybePure, FLAKY];
      return { entry: "index.mjs", exports };
    }),
  );

describe("Property 5: a function that disagrees with itself is never verified", () => {
  it("marks a non-deterministic export unverified and never counts it as verified", async () => {
    await withPackagePair(CORPSE, "index.mjs", RISEN, "index.mjs", async (pair) => {
      await fc.assert(
        fc.asyncProperty(
          surfaceArb,
          fc.integer({ min: 0, max: 2 ** 31 - 1 }),
          async (surface, seed) => {
            const result = await runTrial(pair, surface, [], { seed, numRuns: 12 });

            // flaky failed self-agreement.
            expect(result.selfAgreement).toContainEqual({ fn: "flaky", agreed: false });

            // flaky is listed as unverified surface with the self-disagreement
            // reason, and never counted among verified functions.
            const flakyUnverified = result.unverifiedSurface.find((u) => u.name === "flaky");
            expect(flakyUnverified).toBeDefined();
            expect(flakyUnverified!.reason).toMatch(/disagreed with itself/);

            const hasPure = surface.exports.some((e) => e.name === "pure");
            expect(result.functionsVerified).toBe(hasPure ? 1 : 0);
            if (hasPure) {
              expect(result.selfAgreement).toContainEqual({ fn: "pure", agreed: true });
            }
          },
        ),
        { numRuns: 100 },
      );
    });
  }, 180_000);
});
