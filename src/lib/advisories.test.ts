// Example tests for the pure advisory-accounting module (task 11.1).
// Requirement 10.3, 10.4, 10.6, 10.7, 10.10. No network, no clock.

import { describe, expect, it } from "vitest";
import {
  accountingComplete,
  advisoriesClear,
  advisoryState,
  applyOracleResults,
  openAdvisoryLines,
  parseAdvisoryAccounting,
  referencedExorcisms,
  witnessValid,
  type AdvisoryAccounting,
  type AdvisoryDisposition,
} from "./advisories";
import type { OracleResult } from "./oracle";

describe("accountingComplete (Requirement 10.4)", () => {
  it("is true when the accounted ids equal the supplied ids", () => {
    const d: AdvisoryDisposition[] = [
      { id: "GHSA-a", status: "fixed", exorcism: "parse-proto" },
      { id: "GHSA-b", status: "not-fixed", reason: "no upstream fix" },
    ];
    expect(accountingComplete(["GHSA-a", "GHSA-b"], d)).toBe(true);
  });
  it("is false when a supplied id is unaccounted for", () => {
    expect(accountingComplete(["GHSA-a", "GHSA-b"], [{ id: "GHSA-a", status: "fixed", rationale: "x" }])).toBe(false);
  });
  it("is false when an accounted id was not supplied", () => {
    expect(
      accountingComplete(["GHSA-a"], [
        { id: "GHSA-a", status: "fixed", rationale: "x" },
        { id: "GHSA-z", status: "fixed", rationale: "x" },
      ]),
    ).toBe(false);
  });
  it("is false when an id is accounted for twice", () => {
    expect(
      accountingComplete(["GHSA-a"], [
        { id: "GHSA-a", status: "fixed", rationale: "x" },
        { id: "GHSA-a", status: "not-fixed", reason: "y" },
      ]),
    ).toBe(false);
  });
  it("is true for an empty supplied set and empty dispositions", () => {
    expect(accountingComplete([], [])).toBe(true);
  });
});

describe("advisoriesClear / advisoryState (Requirement 10.6, 10.7)", () => {
  it("is clear only when known and every advisory is fixed", () => {
    const acc: AdvisoryAccounting = {
      known: true,
      supplied: ["GHSA-a"],
      dispositions: [{ id: "GHSA-a", status: "fixed", exorcism: "e" }],
    };
    expect(advisoriesClear(acc)).toBe(true);
    expect(advisoryState(acc)).toBe("clear");
  });
  it("is open (not clear) when any advisory is not fixed", () => {
    const acc: AdvisoryAccounting = {
      known: true,
      supplied: ["GHSA-a", "GHSA-b"],
      dispositions: [
        { id: "GHSA-a", status: "fixed", rationale: "no behaviour change" },
        { id: "GHSA-b", status: "not-fixed", reason: "no fix available" },
      ],
    };
    expect(advisoriesClear(acc)).toBe(false);
    expect(advisoryState(acc)).toBe("open");
  });
  it("is unknown (never clear) when advisory data could not be fetched", () => {
    const acc: AdvisoryAccounting = { known: false, why: "OSV timed out" };
    expect(advisoriesClear(acc)).toBe(false);
    expect(advisoryState(acc)).toBe("unknown");
  });
  it("is not clear when the accounting is incomplete even if all present are fixed", () => {
    const acc: AdvisoryAccounting = {
      known: true,
      supplied: ["GHSA-a", "GHSA-b"],
      dispositions: [{ id: "GHSA-a", status: "fixed", rationale: "x" }],
    };
    expect(advisoriesClear(acc)).toBe(false);
  });
});

describe("openAdvisoryLines (Requirement 10.8)", () => {
  it("lists not-fixed advisories as text", () => {
    const lines = openAdvisoryLines({
      known: true,
      supplied: ["GHSA-a", "GHSA-b"],
      dispositions: [
        { id: "GHSA-a", status: "fixed", exorcism: "e" },
        { id: "GHSA-b", status: "not-fixed", reason: "no upstream fix" },
      ],
    });
    expect(lines).toEqual(["GHSA-b: not fixed — no upstream fix"]);
  });
  it("states advisories are unknown when data is unavailable", () => {
    const lines = openAdvisoryLines({ known: false, why: "OSV 500" });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/unknown/);
  });
  it("is empty when every advisory is fixed", () => {
    expect(
      openAdvisoryLines({ known: true, supplied: ["GHSA-a"], dispositions: [{ id: "GHSA-a", status: "fixed", rationale: "x" }] }),
    ).toEqual([]);
  });
});

describe("referencedExorcisms", () => {
  it("collects exorcism names from fixed dispositions", () => {
    expect(
      referencedExorcisms([
        { id: "GHSA-a", status: "fixed", exorcism: "parse-proto" },
        { id: "GHSA-b", status: "fixed", rationale: "no behaviour change" },
        { id: "GHSA-c", status: "not-fixed", reason: "x" },
      ]),
    ).toEqual(["parse-proto"]);
  });
});

describe("parseAdvisoryAccounting (Requirement 10.3, 10.4)", () => {
  it("parses a valid fixed+not-fixed array", () => {
    const parsed = parseAdvisoryAccounting([
      { id: "GHSA-a", status: "fixed", exorcism: "e" },
      { id: "GHSA-b", status: "not-fixed", reason: "r" },
    ]);
    expect(parsed).toEqual([
      { id: "GHSA-a", status: "fixed", exorcism: "e" },
      { id: "GHSA-b", status: "not-fixed", reason: "r" },
    ]);
  });
  it("accepts a fixed entry justified by rationale instead of an exorcism", () => {
    expect(parseAdvisoryAccounting([{ id: "GHSA-a", status: "fixed", rationale: "no observable change" }])).toEqual([
      { id: "GHSA-a", status: "fixed", rationale: "no observable change" },
    ]);
  });
  it("rejects a non-array", () => {
    expect(() => parseAdvisoryAccounting({})).toThrow(/must be an array/);
  });
  it("rejects a fixed entry with neither exorcism nor rationale", () => {
    expect(() => parseAdvisoryAccounting([{ id: "GHSA-a", status: "fixed" }])).toThrow(/neither an exorcism nor a rationale/);
  });
  it("rejects a not-fixed entry with no reason", () => {
    expect(() => parseAdvisoryAccounting([{ id: "GHSA-a", status: "not-fixed" }])).toThrow(/no reason/);
  });
  it("rejects an unknown status", () => {
    expect(() => parseAdvisoryAccounting([{ id: "GHSA-a", status: "maybe" }])).toThrow(
      /must be 'fixed', 'not-fixed', or 'fix-claimed-unverified'/,
    );
  });
  it("rejects an entry with no id", () => {
    expect(() => parseAdvisoryAccounting([{ status: "fixed", rationale: "x" }])).toThrow(/id/);
  });
});

describe("witnessValid (Requirement 10.5)", () => {
  it("is valid when the predicate matched and the outcomes differ", () => {
    expect(witnessValid(true, false)).toBe(true);
  });
  it("is invalid when corpse and risen agree (claimed fix changes nothing)", () => {
    expect(witnessValid(true, true)).toBe(false);
  });
  it("is invalid when the predicate did not match the witness", () => {
    expect(witnessValid(false, false)).toBe(false);
  });
});

describe("applyOracleResults (Requirement 11.7, 11.8)", () => {
  const ID = "GHSA-hxcm-v35h-mg2x";

  it("keeps a fixed disposition fixed and attaches the oracle when the fix holds", () => {
    const result: OracleResult = {
      id: ID,
      hasOracle: true,
      upstreamVersion: "2.0.0",
      export: "parse",
      witnesses: [{ input: ["__proto__=x"], risenAgreesWithUpstream: true }],
      attackInputs: [{ input: ["toString=pwned"], risenEqualsCorpse: false }],
    };
    const [d] = applyOracleResults([{ id: ID, status: "fixed", exorcism: "e" }], [result]);
    expect(d!.status).toBe("fixed");
    expect((d as { oracle?: unknown }).oracle).toBe(result);
  });

  it("downgrades a fixed claim to not-fixed when an attack input survives", () => {
    // The real querystringify defect: toString=pwned still pollutes.
    const result: OracleResult = {
      id: ID,
      hasOracle: true,
      upstreamVersion: "2.0.0",
      export: "parse",
      witnesses: [{ input: ["__proto__=x"], risenAgreesWithUpstream: true }],
      attackInputs: [{ input: ["toString=pwned"], risenEqualsCorpse: true }],
    };
    const [d] = applyOracleResults([{ id: ID, status: "fixed", exorcism: "e" }], [result]);
    expect(d!.status).toBe("not-fixed");
    expect((d as { attackInputs?: unknown[][] }).attackInputs).toEqual([["toString=pwned"]]);
    // And the whole accounting is no longer clear.
    expect(
      advisoriesClear({ known: true, supplied: [ID], dispositions: [d!] }),
    ).toBe(false);
  });

  it("marks a fixed claim fix-claimed-unverified when there is no oracle", () => {
    const result: OracleResult = { id: ID, hasOracle: false, why: "no fixed version named" };
    const [d] = applyOracleResults([{ id: ID, status: "fixed", rationale: "claimed" }], [result]);
    expect(d!.status).toBe("fix-claimed-unverified");
    expect(advisoriesClear({ known: true, supplied: [ID], dispositions: [d!] })).toBe(false);
  });

  it("marks a fixed claim fix-claimed-unverified when no oracle result exists for it", () => {
    const [d] = applyOracleResults([{ id: ID, status: "fixed", rationale: "claimed" }], []);
    expect(d!.status).toBe("fix-claimed-unverified");
  });

  it("leaves a not-fixed disposition untouched", () => {
    const original: AdvisoryDisposition = { id: ID, status: "not-fixed", reason: "known" };
    const [d] = applyOracleResults([original], []);
    expect(d).toEqual(original);
  });
});
