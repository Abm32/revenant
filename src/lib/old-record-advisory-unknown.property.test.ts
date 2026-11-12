// Feature: revenant-hardening, Property 14: old records load with advisory accounting unknown
//
// For any crypt record written before this requirement — one whose trial has
// no `advisoryAccounting` field — the loader parses it and `recordAdvisoryState`
// reports `"unknown"`, never `"clear"`, and `recordPublishable` is true only
// when the record's own status is `risen` (the status is not invented from a
// missing accounting). Validates Requirement 10.9.
//
// See .kiro/steering/testing.md: at least 100 runs; the generator covers every
// status and varied coverage so the missing-accounting default is exercised
// across the whole record space. No network, no clock.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  recordAdvisoryState,
  recordPublishable,
  type CryptRecord,
} from "./crypt";

const statusArb = fc.constantFrom<CryptRecord["status"]>(
  "risen",
  "possessed",
  "open-advisory",
  "failed",
);

/** A pre-hardening record: the trial carries NO `advisoryAccounting` field. */
const legacyRecordArb: fc.Arbitrary<CryptRecord> = fc
  .record({
    name: fc.string({ minLength: 1, maxLength: 8 }),
    version: fc.string({ minLength: 1, maxLength: 6 }),
    status: statusArb,
    verified: fc.integer({ min: 0, max: 5 }),
    unverified: fc.integer({ min: 0, max: 5 }),
  })
  .map(({ name, version, status, verified, unverified }) => ({
    corpse: { name, version },
    risen: { source: `crypt/${name}@${version}/risen`, publishedAs: null },
    status,
    stages: [{ stage: "exhume" as const, startedAt: "a", endedAt: "b", outcome: "ok" as const }],
    trial: {
      seed: 1,
      isolation: "child-process" as const,
      functionsVerified: verified,
      functionsUnverified: unverified,
      inputsRun: 200,
      possessions: [],
      exorcisms: [],
      unverifiedSurface: [],
      // Deliberately NO advisoryAccounting — exactly the pre-hardening shape.
    },
    kiroCliVersion: "kiro-cli 2.0.1",
  }));

describe("Property 14: old records load with advisory accounting unknown", () => {
  it("reports advisory state unknown (never clear) for a record with no accounting", () => {
    fc.assert(
      fc.property(legacyRecordArb, (record) => {
        expect(record.trial.advisoryAccounting).toBeUndefined();
        expect(recordAdvisoryState(record)).toBe("unknown");
        expect(recordAdvisoryState(record)).not.toBe("clear");
      }),
      { numRuns: 200 },
    );
  });

  it("derives publishability from the record's own status, not from the missing accounting", () => {
    fc.assert(
      fc.property(legacyRecordArb, (record) => {
        expect(recordPublishable(record)).toBe(record.status === "risen");
      }),
      { numRuns: 200 },
    );
  });
});
