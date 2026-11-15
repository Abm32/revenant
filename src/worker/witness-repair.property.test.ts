// Feature: revenant-hardening, Property 26: rejected witnesses are repaired,
// never ignored.
//
// For any trial result, `repairPlan` asks for a repair round exactly when the
// trial reported a possession or rejected a witness, hands every rejected
// witness to the necromancer unchanged, and `necromancerPrompt` names the
// witness-repair file exactly when there is a witness to repair and the drift
// file exactly when there is drift (Requirement 20.1, 20.2, 20.5).

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  necromancerPrompt,
  repairPlan,
  REPAIR_INPUT_FILE,
  WITNESS_REPAIR_INPUT_FILE,
} from "./modernize";
import type { Outcome, WitnessFailure } from "../lib/trial/types";

const outcomeArb: fc.Arbitrary<Outcome> = fc.oneof(
  fc.jsonValue().map((value) => ({ kind: "return" as const, value })),
  fc.string().map((message) => ({ kind: "throw" as const, errorClass: "Error", message })),
);
const possessionArb = fc.record({
  fn: fc.string({ minLength: 1 }),
  input: fc.array(fc.jsonValue(), { maxLength: 3 }),
  corpse: outcomeArb,
  risen: outcomeArb,
});
const witnessArb: fc.Arbitrary<WitnessFailure> = fc.record({
  fn: fc.string({ minLength: 1 }),
  input: fc.array(fc.jsonValue(), { maxLength: 3 }),
  why: fc.string(),
});

describe("Property 26: rejected witnesses are repaired, never ignored", () => {
  it("a repair is needed iff there is drift or a rejected witness, and prompts name the right files", () => {
    fc.assert(
      fc.property(
        fc.array(possessionArb, { maxLength: 4 }),
        fc.option(fc.array(witnessArb, { maxLength: 4 }), { nil: undefined }),
        (possessions, witnessFailures) => {
          const plan = repairPlan({ possessions, witnessFailures });
          const rejected = witnessFailures ?? [];

          expect(plan.needed).toBe(possessions.length > 0 || rejected.length > 0);
          expect(plan.witnesses).toEqual(rejected);
          expect(plan.drift.map((d) => [d.fn, d.input])).toEqual(possessions.map((p) => [p.fn, p.input]));

          const prompt = necromancerPrompt(plan.drift.length, plan.witnesses.length);
          expect(prompt.includes(`\`${WITNESS_REPAIR_INPUT_FILE}\``)).toBe(rejected.length > 0);
          expect(prompt.includes(`\`${REPAIR_INPUT_FILE}\``)).toBe(possessions.length > 0);
        },
      ),
      { numRuns: 200 },
    );
  });
});
