// Feature: revenant-hardening, Property 16: downgrading is monotonic.
//
// For any oracle result classified `fixed`, adding an attack input on which
// risen equals corpse never leaves the checked disposition at `fixed` (it moves
// to `open`); and adding an attack input on which risen and corpse differ never
// changes a `fixed` into anything worse (it stays `fixed`). Validates
// Requirement 11.7, 11.11.
//
// See .kiro/steering/testing.md: at least 100 runs; the generator builds a
// genuinely-fixed oracle (all attack inputs differ, all witnesses agree) and
// then adds one more attack input of either kind.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkedStatus, type AttackInput, type UpstreamComparison } from "./oracle";

/** A `fixed` oracle: every attack input differs (risen != corpse) and every
 *  witness agrees with upstream. */
function fixedOracle(
  attackInputs: AttackInput[],
  witnesses: UpstreamComparison[],
) {
  return {
    id: "ADV",
    hasOracle: true as const,
    upstreamVersion: "2.0.0",
    export: "parse",
    witnesses,
    attackInputs,
  };
}

const safeAttack: fc.Arbitrary<AttackInput> = fc.record({
  input: fc.array(fc.jsonValue(), { maxLength: 3 }) as fc.Arbitrary<unknown[]>,
  risenEqualsCorpse: fc.constant(false),
});

const agreeingWitness: fc.Arbitrary<UpstreamComparison> = fc.record({
  input: fc.array(fc.jsonValue(), { maxLength: 3 }) as fc.Arbitrary<unknown[]>,
  risenAgreesWithUpstream: fc.constant(true),
});

describe("Property 16: downgrading is monotonic", () => {
  it("adding a surviving attack input turns fixed into open", () => {
    fc.assert(
      fc.property(
        fc.array(safeAttack, { maxLength: 6 }),
        fc.array(agreeingWitness, { maxLength: 4 }),
        (attacks, witnesses) => {
          const base = fixedOracle([...attacks], [...witnesses]);
          expect(checkedStatus(base)).toBe("fixed");

          const worse = fixedOracle(
            [...attacks, { input: ["toString=pwned"], risenEqualsCorpse: true }],
            [...witnesses],
          );
          expect(checkedStatus(worse)).toBe("open");
        },
      ),
      { numRuns: 200 },
    );
  });

  it("adding a genuinely-fixed attack input keeps fixed as fixed", () => {
    fc.assert(
      fc.property(
        fc.array(safeAttack, { maxLength: 6 }),
        fc.array(agreeingWitness, { maxLength: 4 }),
        (attacks, witnesses) => {
          const base = fixedOracle([...attacks], [...witnesses]);
          expect(checkedStatus(base)).toBe("fixed");

          const stillFixed = fixedOracle(
            [...attacks, { input: ["__proto__=x"], risenEqualsCorpse: false }],
            [...witnesses],
          );
          expect(checkedStatus(stillFixed)).toBe("fixed");
        },
      ),
      { numRuns: 200 },
    );
  });
});
