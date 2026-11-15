// Feature: revenant-hardening, Property 22: a publish is allowed exactly when
// every gate holds. Validates: Requirement 16.4, 16.12.
//
// For an arbitrary crypt record and publish context, `publishGates` returns
// `allowed: true` iff all six gates hold; and a possessed, open-advisory,
// non-permissive, or already-published record is NEVER allowed, whatever the
// other fields. When not allowed the refusal list names at least one gate.
// Pure data-in/data-out; no registry, no spawn.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ALLOWED_LICENSES } from "../lib/license";
import { publishGates, type PublishGateInput, type PublishRecordView } from "./publish";

const statusArb = fc.constantFrom<PublishRecordView["status"]>(
  "risen",
  "possessed",
  "open-advisory",
  "failed",
);

const licenseArb = fc.oneof(
  fc.constantFrom(...ALLOWED_LICENSES),
  fc.constantFrom("GPL-3.0", "AGPL-3.0", "proprietary"),
  fc.constant(null),
);

const totalsArb = fc.record({
  functionsVerified: fc.nat({ max: 10 }),
  functionsUnverified: fc.nat({ max: 10 }),
  inputsRun: fc.nat({ max: 2000 }),
  possessions: fc.nat({ max: 5 }),
  exorcisms: fc.nat({ max: 5 }),
});

const inputArb: fc.Arbitrary<PublishGateInput> = fc
  .record({
    status: statusArb,
    publishedAs: fc.option(fc.constant("@me/pkg@1.0.0"), { nil: null }),
    possessions: fc.nat({ max: 3 }),
    exorcisms: fc.nat({ max: 3 }),
    corpseLicense: licenseArb,
    licensePresent: fc.boolean(),
    ritualMatches: fc.boolean(),
    alreadyOnRegistry: fc.option(fc.boolean(), { nil: null }),
  })
  .map((g) => {
    const trial = {
      functionsVerified: 2,
      functionsUnverified: 0,
      inputsRun: 400,
      possessions: Array.from({ length: g.possessions }, () => ({})),
      exorcisms: Array.from({ length: g.exorcisms }, () => ({})),
    };
    const record: PublishRecordView = {
      corpse: { name: "pkg", version: "1.0.0" },
      risen: { source: "crypt/pkg@1.0.0/risen", publishedAs: g.publishedAs },
      status: g.status,
      trial,
    };
    // When ritualMatches, mirror the record's totals; else perturb one.
    const ritualTotals = g.ritualMatches
      ? {
          functionsVerified: trial.functionsVerified,
          functionsUnverified: trial.functionsUnverified,
          inputsRun: trial.inputsRun,
          possessions: trial.possessions.length,
          exorcisms: trial.exorcisms.length,
        }
      : {
          functionsVerified: trial.functionsVerified,
          functionsUnverified: trial.functionsUnverified,
          inputsRun: trial.inputsRun + 1,
          possessions: trial.possessions.length,
          exorcisms: trial.exorcisms.length,
        };
    return {
      record,
      corpseLicense: g.corpseLicense,
      licensePresent: g.licensePresent,
      ritualTotals,
      alreadyOnRegistry: g.alreadyOnRegistry,
    };
  });

/** The independent re-computation of each gate, mirroring Requirement 16.4. */
function everyGateHolds(input: PublishGateInput): boolean {
  const { record, corpseLicense, licensePresent, ritualTotals, alreadyOnRegistry } = input;
  if (record.status !== "risen") return false;
  const permissive =
    corpseLicense !== null &&
    (ALLOWED_LICENSES as readonly string[])
      .map((l) => l.toLowerCase())
      .includes(corpseLicense.trim().toLowerCase());
  if (!permissive) return false;
  if (!licensePresent) return false;
  if (ritualTotals === null) return false;
  const t = record.trial;
  if (
    ritualTotals.functionsVerified !== t.functionsVerified ||
    ritualTotals.functionsUnverified !== t.functionsUnverified ||
    ritualTotals.inputsRun !== t.inputsRun ||
    ritualTotals.possessions !== t.possessions.length ||
    ritualTotals.exorcisms !== t.exorcisms.length
  ) {
    return false;
  }
  if (record.risen.publishedAs !== null) return false;
  if (alreadyOnRegistry === null || alreadyOnRegistry === true) return false;
  return true;
}

describe("Property 22: publish is allowed exactly when every gate holds", () => {
  it("allowed iff every gate holds, and the refusal list is non-empty otherwise", () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const r = publishGates(input);
        expect(r.allowed).toBe(everyGateHolds(input));
        if (!r.allowed) expect(r.refusals.length).toBeGreaterThan(0);
        else expect(r.refusals).toEqual([]);
      }),
      { numRuns: 500 },
    );
  });

  it("a possessed record is never allowed", () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const possessed = {
          ...input,
          record: { ...input.record, status: "possessed" as const },
        };
        expect(publishGates(possessed).allowed).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("an already-published record is never allowed", () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const published = {
          ...input,
          record: {
            ...input.record,
            risen: { ...input.record.risen, publishedAs: "@me/pkg@1.0.0" },
          },
        };
        expect(publishGates(published).allowed).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("a non-permissive license is never allowed", () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const bad = { ...input, corpseLicense: "GPL-3.0" };
        expect(publishGates(bad).allowed).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});
