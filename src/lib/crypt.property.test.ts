// Property test for the crypt loader's backward compatibility with records
// written before revenant-hardening (task 7.3).
// Contract: .kiro/specs/revenant-hardening/design.md ("Correctness
// properties", Property 9) and Requirements 6.6, 7.1, 7.2.
//
// Tests never hit the network and read only a temp fixture tree
// (.kiro/steering/testing.md). The generator builds records in the
// pre-hardening shape — no `coverage`, `coronerAttempts`, or
// `groundTruthExports` — so this exercises exactly the records already
// committed under `crypt/` before this spec.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cryptKey,
  findCryptRecord,
  loadCryptRecords,
  recordEquivalence,
  type CryptRecord,
} from "./crypt";

let cryptDir: string;
beforeEach(() => {
  cryptDir = mkdtempSync(join(tmpdir(), "revenant-crypt-prop-"));
});
afterEach(() => {
  rmSync(cryptDir, { recursive: true, force: true });
});

/** An arbitrary npm-ish package name: non-empty, no path separators or `@` so
 *  it maps cleanly to a `<name>@<version>` directory key. */
const nameArb = fc
  .string({ minLength: 1, maxLength: 20 })
  .map((s) => s.replace(/[^a-zA-Z0-9-]/g, "a"))
  .filter((s) => s.length > 0);

const versionArb = fc
  .tuple(
    fc.integer({ min: 0, max: 20 }),
    fc.integer({ min: 0, max: 20 }),
    fc.integer({ min: 0, max: 20 }),
  )
  .map(([a, b, c]) => `${a}.${b}.${c}`);

/** A crypt record in the PRE-hardening shape: the trial carries only the
 *  original revenant-core fields and NONE of the fields this spec adds. */
const legacyRecordArb: fc.Arbitrary<CryptRecord> = fc
  .record({
    name: nameArb,
    version: versionArb,
    status: fc.constantFrom<CryptRecord["status"]>("risen", "possessed", "failed"),
    functionsVerified: fc.integer({ min: 0, max: 10 }),
    functionsUnverified: fc.integer({ min: 0, max: 10 }),
    inputsRun: fc.integer({ min: 0, max: 100000 }),
    seed: fc.integer({ min: 0, max: 1_000_000 }),
  })
  .map((r) => ({
    corpse: { name: r.name, version: r.version },
    risen: { source: `crypt/${r.name}@${r.version}/risen`, publishedAs: null },
    status: r.status,
    stages: [{ stage: "exhume" as const, startedAt: "a", endedAt: "b", outcome: "ok" as const }],
    trial: {
      seed: r.seed,
      isolation: "child-process" as const,
      functionsVerified: r.functionsVerified,
      functionsUnverified: r.functionsUnverified,
      inputsRun: r.inputsRun,
      possessions: [],
      exorcisms: [],
      unverifiedSurface: [],
      // Deliberately NO coverage / coronerAttempts / groundTruthExports.
    },
    kiroCliVersion: "kiro-cli 2.0.1",
  }));

describe("Property 9: old crypt records still parse", () => {
  // Feature: revenant-hardening, Property 9: old crypt records still parse
  it("parses pre-hardening records and never reports full equivalence", () => {
    fc.assert(
      fc.property(legacyRecordArb, (rec) => {
        const dir = join(cryptDir, cryptKey(rec.corpse.name, rec.corpse.version));
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "record.json"), JSON.stringify(rec), "utf8");

        // The loader parses the legacy record without error.
        const found = findCryptRecord(rec.corpse.name, rec.corpse.version, cryptDir);
        expect(found).not.toBeNull();
        // It carries no coverage (the pre-hardening shape).
        expect(found!.trial.coverage).toBeUndefined();
        // Coverage is reported as unknown — NEVER as full equivalence
        // (Requirement 6.6, 7.2).
        expect(recordEquivalence(found!)).toBe("unknown");
        expect(recordEquivalence(found!)).not.toBe("full");

        rmSync(dir, { recursive: true, force: true });
        return true;
      }),
      { numRuns: 100 },
    );
  });

  // Feature: revenant-hardening, Property 9: old crypt records still parse
  it("loads a directory of legacy records together, none reported full", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(
          fc.record({ rec: legacyRecordArb }),
          {
            minLength: 1,
            maxLength: 6,
            selector: (x) => cryptKey(x.rec.corpse.name, x.rec.corpse.version),
          },
        ),
        (items) => {
          // Fresh directory per run so records do not accumulate.
          const dir = mkdtempSync(join(tmpdir(), "revenant-crypt-prop-batch-"));
          try {
            for (const { rec } of items) {
              const d = join(dir, cryptKey(rec.corpse.name, rec.corpse.version));
              mkdirSync(d, { recursive: true });
              writeFileSync(join(d, "record.json"), JSON.stringify(rec), "utf8");
            }
            const loaded = loadCryptRecords(dir);
            expect(loaded).toHaveLength(items.length);
            for (const r of loaded) {
              expect(recordEquivalence(r)).not.toBe("full");
            }
            return true;
          } finally {
            rmSync(dir, { recursive: true, force: true });
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});
