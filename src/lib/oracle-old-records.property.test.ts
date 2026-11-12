// Feature: revenant-hardening, Property 18: old records load with oracle
// result absent.
//
// For any crypt record written before Requirement 11 (a `fixed` disposition
// with no `oracle` field), the loader parses it and reports the disposition's
// oracle result as absent — never as a passed oracle check. Validates
// Requirement 11.10.
//
// Tests never hit the network and read only a temp fixture tree
// (.kiro/steering/testing.md). The generator builds records whose advisory
// accounting has `fixed` dispositions without any `oracle` field, exactly the
// shape committed before this requirement.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadCryptRecords, type CryptRecord } from "./crypt";
import { dispositionOracleResult, wasOracleChecked } from "./oracle";
import type { AdvisoryAccounting } from "./advisories";

let cryptDir: string;
beforeEach(() => {
  cryptDir = mkdtempSync(join(tmpdir(), "revenant-oracle-prop-"));
});
afterEach(() => {
  rmSync(cryptDir, { recursive: true, force: true });
});

const idArb = fc.string({ minLength: 1, maxLength: 8 }).map((s) => `GHSA-${s.replace(/[^a-z0-9]/gi, "a")}`);

/** A pre-Requirement-11 accounting: every supplied advisory is `fixed` with no
 *  `oracle` field (the shape the necromancer wrote before the oracle check). */
const legacyAccountingArb: fc.Arbitrary<AdvisoryAccounting> = fc
  .uniqueArray(idArb, { minLength: 1, maxLength: 4 })
  .map((ids) => ({
    known: true as const,
    supplied: ids,
    dispositions: ids.map((id) => ({ id, status: "fixed" as const, rationale: "claimed fixed" })),
  }));

function writeRecord(dir: string, accounting: AdvisoryAccounting): void {
  const record: CryptRecord = {
    corpse: { name: "legacy", version: "1.0.0" },
    risen: { source: "crypt/legacy@1.0.0/risen", publishedAs: null },
    status: "risen",
    stages: [],
    trial: {
      seed: 0,
      isolation: "child-process",
      functionsVerified: 0,
      functionsUnverified: 0,
      inputsRun: 0,
      possessions: [],
      exorcisms: [],
      unverifiedSurface: [],
      advisoryAccounting: accounting,
    },
    kiroCliVersion: "test",
  };
  const plot = join(dir, "legacy@1.0.0");
  mkdirSync(plot, { recursive: true });
  writeFileSync(join(plot, "record.json"), JSON.stringify(record) + "\n", "utf8");
}

describe("Property 18: old records load with oracle result absent", () => {
  it("reports every fixed disposition's oracle result as absent and unchecked", () => {
    fc.assert(
      fc.property(legacyAccountingArb, (accounting) => {
        rmSync(cryptDir, { recursive: true, force: true });
        mkdirSync(cryptDir, { recursive: true });
        writeRecord(cryptDir, accounting);

        const [loaded] = loadCryptRecords(cryptDir);
        expect(loaded).toBeDefined();
        const parsed = loaded!.trial.advisoryAccounting;
        expect(parsed && parsed.known).toBe(true);
        if (parsed && parsed.known) {
          for (const d of parsed.dispositions) {
            expect(dispositionOracleResult(d)).toBeNull();
            expect(wasOracleChecked(d)).toBe(false);
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});
