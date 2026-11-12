// Feature: revenant-hardening, Property 12: an open advisory is never publishable
//
// For any advisory accounting with at least one `not-fixed` entry, or with
// unknown advisory data, and for any opt-in flags, the resurrection's status
// is never `risen`, so `publishDecision` and `pullRequestDecision` both return
// false: a resurrection that still carries an unhandled advisory can never be
// published or proposed as a pull request. Validates Requirement 10.7, 10.10.
//
// See .kiro/steering/testing.md: at least 100 runs; the generator covers
// not-fixed advisories, unknown accountings, and all flag combinations.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  publishDecision,
  pullRequestDecision,
  resurrectionStatus,
  type RiseFlags,
} from "./rise";
import type { AdvisoryAccounting, AdvisoryDisposition } from "../lib/advisories";
import type { TrialResult } from "../lib/trial/types";

const dispositionArb: fc.Arbitrary<AdvisoryDisposition> = fc.oneof(
  fc.record({
    id: fc.string({ minLength: 1, maxLength: 6 }),
    status: fc.constant("fixed" as const),
    rationale: fc.constant("no observable change"),
  }),
  fc.record({
    id: fc.string({ minLength: 1, maxLength: 6 }),
    status: fc.constant("not-fixed" as const),
    reason: fc.constant("no upstream fix"),
  }),
);

/** An accounting that is NOT clear: either at least one not-fixed entry, or an
 *  unknown accounting. */
const openAccountingArb: fc.Arbitrary<AdvisoryAccounting> = fc.oneof(
  // Unknown: advisory data could not be fetched.
  fc.record({ known: fc.constant(false as const), why: fc.string() }),
  // Known with at least one not-fixed advisory.
  fc
    .uniqueArray(dispositionArb, { minLength: 1, maxLength: 5, selector: (d) => d.id })
    .filter((ds) => ds.some((d) => d.status === "not-fixed"))
    .map((dispositions) => ({
      known: true as const,
      supplied: dispositions.map((d) => d.id),
      dispositions,
    })),
);

const flagsArb: fc.Arbitrary<RiseFlags> = fc.record({
  publish: fc.option(fc.boolean(), { nil: undefined }),
  openPr: fc.option(fc.string(), { nil: undefined }),
  npmScope: fc.option(fc.string(), { nil: undefined }),
});

function trialWith(accounting: AdvisoryAccounting): TrialResult {
  return {
    seed: 1,
    isolation: "child-process",
    functionsVerified: 1,
    functionsUnverified: 0,
    inputsRun: 200,
    possessions: [], // no possession: the ONLY reason it is non-publishable is the advisory
    exorcisms: [],
    unverifiedSurface: [],
    witnessFailures: [],
    advisoryAccounting: accounting,
  };
}

describe("Property 12: an open advisory is never publishable", () => {
  it("never yields a publishable status or a publish/PR decision", () => {
    fc.assert(
      fc.property(openAccountingArb, flagsArb, (accounting, flags) => {
        const trial = trialWith(accounting);
        const status = resurrectionStatus(trial);
        // Status is never `risen` when advisories are not clear.
        expect(status).not.toBe("risen");
        // And the publish/PR gates both refuse, whatever the flags.
        expect(publishDecision(status, flags)).toBe(false);
        expect(pullRequestDecision(status, flags)).toBe(false);
      }),
      { numRuns: 300 },
    );
  });
});
