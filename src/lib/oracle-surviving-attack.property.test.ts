// Feature: revenant-hardening, Property 15: a checked disposition is never
// `fixed` with a surviving attack input.
//
// For any oracle result, if any attack input has the risen package behaving
// like the corpse (risenEqualsCorpse === true), the pipeline's checked
// disposition is not `fixed`. Validates Requirement 11.6, 11.7, 11.11.
//
// See .kiro/steering/testing.md: at least 100 runs; the generator covers
// oracles with and without surviving attack inputs and with/without witnesses.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { checkedStatus, type AttackInput, type UpstreamComparison } from "./oracle";

const attackArb: fc.Arbitrary<AttackInput> = fc.record({
  input: fc.array(fc.jsonValue(), { maxLength: 3 }) as fc.Arbitrary<unknown[]>,
  risenEqualsCorpse: fc.boolean(),
});

const witnessArb: fc.Arbitrary<UpstreamComparison> = fc.record({
  input: fc.array(fc.jsonValue(), { maxLength: 3 }) as fc.Arbitrary<unknown[]>,
  risenAgreesWithUpstream: fc.boolean(),
});

describe("Property 15: fixed requires no surviving attack input", () => {
  it("never returns fixed when some attack input has risen equal to corpse", () => {
    fc.assert(
      fc.property(
        fc.array(attackArb, { maxLength: 8 }),
        fc.array(witnessArb, { maxLength: 4 }),
        (attackInputs, witnesses) => {
          const result = {
            id: "ADV",
            hasOracle: true as const,
            upstreamVersion: "2.0.0",
            export: "parse",
            witnesses,
            attackInputs,
          };
          const status = checkedStatus(result);
          const anySurvived = attackInputs.some((a) => a.risenEqualsCorpse);
          if (anySurvived) {
            expect(status).not.toBe("fixed");
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
