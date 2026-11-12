// Example tests for the build-time crypt loader (task 12.1).
// Requirements 4.6, 10.2. Tests never hit the network and read only a temp
// fixture tree (.kiro/steering/testing.md).

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  cryptKey,
  findCryptRecord,
  loadCryptRecords,
  recordEquivalence,
  risenKeySet,
  type CryptRecord,
} from "./crypt";

function record(name: string, version: string, status: CryptRecord["status"] = "risen"): CryptRecord {
  return {
    corpse: { name, version },
    risen: { source: `crypt/${name}@${version}/risen`, publishedAs: null },
    status,
    stages: [{ stage: "exhume", startedAt: "a", endedAt: "b", outcome: "ok" }],
    trial: {
      seed: 1,
      isolation: "child-process",
      functionsVerified: 2,
      functionsUnverified: 1,
      inputsRun: 400,
      possessions: [],
      exorcisms: [],
      unverifiedSurface: [{ name: "x", reason: "unknown kind" }],
    },
    kiroCliVersion: "kiro-cli 2.0.1",
  };
}

let cryptDir: string;
beforeEach(() => {
  cryptDir = mkdtempSync(join(tmpdir(), "revenant-crypt-test-"));
});
afterEach(() => {
  rmSync(cryptDir, { recursive: true, force: true });
});

function write(rec: CryptRecord): void {
  const dir = join(cryptDir, cryptKey(rec.corpse.name, rec.corpse.version));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "record.json"), JSON.stringify(rec), "utf8");
}

describe("cryptKey / risenKeySet (pure)", () => {
  it("builds a name@version key", () => {
    expect(cryptKey("left-pad", "1.3.0")).toBe("left-pad@1.3.0");
  });
  it("builds the set of keys that have a record", () => {
    const set = risenKeySet([record("a", "1.0.0"), record("b", "2.0.0")]);
    expect(set.has("a@1.0.0")).toBe(true);
    expect(set.has("b@2.0.0")).toBe(true);
    expect(set.has("c@3.0.0")).toBe(false);
  });
});

describe("loadCryptRecords (task 12.1)", () => {
  it("returns an empty list when the crypt directory is absent", () => {
    expect(loadCryptRecords(join(cryptDir, "does-not-exist"))).toEqual([]);
  });

  it("loads every valid record, sorted by key", () => {
    write(record("zeta", "1.0.0"));
    write(record("alpha", "2.0.0"));
    const records = loadCryptRecords(cryptDir);
    expect(records.map((r) => cryptKey(r.corpse.name, r.corpse.version))).toEqual([
      "alpha@2.0.0",
      "zeta@1.0.0",
    ]);
  });

  it("skips a subdirectory without a record.json and malformed JSON", () => {
    write(record("good", "1.0.0"));
    mkdirSync(join(cryptDir, "empty@1.0.0"), { recursive: true });
    const badDir = join(cryptDir, "bad@1.0.0");
    mkdirSync(badDir, { recursive: true });
    writeFileSync(join(badDir, "record.json"), "{ not json", "utf8");

    const records = loadCryptRecords(cryptDir);
    expect(records).toHaveLength(1);
    expect(records[0]!.corpse.name).toBe("good");
  });

  it("skips a well-formed JSON file that is not a crypt record", () => {
    const dir = join(cryptDir, "wrong@1.0.0");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "record.json"), JSON.stringify({ hello: "world" }), "utf8");
    expect(loadCryptRecords(cryptDir)).toEqual([]);
  });
});

describe("findCryptRecord (Requirement 10.2)", () => {
  it("finds a record by name and version", () => {
    write(record("left-pad", "1.3.0"));
    const found = findCryptRecord("left-pad", "1.3.0", cryptDir);
    expect(found?.corpse).toEqual({ name: "left-pad", version: "1.3.0" });
  });

  it("returns null when no record exists", () => {
    expect(findCryptRecord("ghost", "9.9.9", cryptDir)).toBeNull();
  });
});

describe("recordEquivalence (revenant-hardening Requirement 6.6, 7.2)", () => {
  it("treats a pre-hardening record with no coverage as unknown, never full", () => {
    // `record()` builds a trial without a `coverage` field — exactly the shape
    // written before revenant-hardening.
    const rec = record("legacy", "1.0.0");
    expect(rec.trial.coverage).toBeUndefined();
    expect(recordEquivalence(rec)).toBe("unknown");
  });

  it("reports full equivalence only when coverage is fully covered", () => {
    const rec = record("full", "1.0.0");
    rec.trial.coverage = {
      perFunction: [
        {
          name: "add",
          verified: true,
          selfAgreed: true,
          params: { name: "add", exercised: [0, 1], omitted: [] },
        },
      ],
      functionsVerified: 1,
      functionsUnverified: 0,
      fullyCovered: true,
    };
    expect(recordEquivalence(rec)).toBe("full");
  });

  it("reports partial when coverage is present but not fully covered", () => {
    const rec = record("partial", "1.0.0");
    rec.trial.coverage = {
      perFunction: [
        {
          name: "encode",
          verified: true,
          selfAgreed: true,
          params: { name: "encode", exercised: [0], omitted: [1] },
        },
      ],
      functionsVerified: 1,
      functionsUnverified: 0,
      fullyCovered: false,
    };
    expect(recordEquivalence(rec)).toBe("partial");
  });
});
