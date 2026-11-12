// Example tests for the advisory-fix oracle decision (revenant-hardening task
// 12.1, Requirement 11). Concrete cases, including the no-oracle path.

import { describe, expect, it } from "vitest";
import {
  checkedStatus,
  firstFixedVersion,
  survivingAttackInputs,
  type OracleResult,
} from "./oracle";

const ID = "GHSA-hxcm-v35h-mg2x";

function withOracle(
  attackInputs: OracleResult extends { attackInputs: infer A } ? A : never,
  witnesses: { input: unknown[]; risenAgreesWithUpstream: boolean }[] = [],
): OracleResult {
  return {
    id: ID,
    hasOracle: true,
    upstreamVersion: "2.0.0",
    export: "parse",
    witnesses,
    attackInputs,
  };
}

describe("checkedStatus", () => {
  it("is fix-claimed-unverified when there is no oracle", () => {
    const result: OracleResult = { id: ID, hasOracle: false, why: "no fixed version named" };
    expect(checkedStatus(result)).toBe("fix-claimed-unverified");
  });

  it("is open when an attack input still has risen behaving like the corpse", () => {
    // The real querystringify defect: `toString=pwned` still pollutes, so
    // risen equals corpse on that attack input.
    const result = withOracle([
      { input: ["__proto__=x"], risenEqualsCorpse: false },
      { input: ["toString=pwned"], risenEqualsCorpse: true },
    ]);
    expect(checkedStatus(result)).toBe("open");
  });

  it("is open when a witness diverges from the upstream fix", () => {
    const result = withOracle(
      [{ input: ["a=b"], risenEqualsCorpse: false }],
      [{ input: ["__proto__=x"], risenAgreesWithUpstream: false }],
    );
    expect(checkedStatus(result)).toBe("open");
  });

  it("is fixed only when every attack input differs and every witness agrees", () => {
    const result = withOracle(
      [
        { input: ["__proto__=x"], risenEqualsCorpse: false },
        { input: ["toString=pwned"], risenEqualsCorpse: false },
      ],
      [{ input: ["__proto__=x"], risenAgreesWithUpstream: true }],
    );
    expect(checkedStatus(result)).toBe("fixed");
  });

  it("is fixed with an oracle that found no attack inputs and has no witnesses", () => {
    expect(checkedStatus(withOracle([]))).toBe("fixed");
  });
});

describe("survivingAttackInputs", () => {
  it("lists exactly the inputs on which risen still equals corpse", () => {
    const result = withOracle([
      { input: ["__proto__=x"], risenEqualsCorpse: false },
      { input: ["toString=pwned"], risenEqualsCorpse: true },
      { input: ["valueOf=y"], risenEqualsCorpse: true },
    ]);
    expect(survivingAttackInputs(result)).toEqual([["toString=pwned"], ["valueOf=y"]]);
  });

  it("is empty with no oracle", () => {
    expect(survivingAttackInputs({ id: ID, hasOracle: false, why: "x" })).toEqual([]);
  });
});

describe("firstFixedVersion", () => {
  it("returns null for no declared fixed versions", () => {
    expect(firstFixedVersion([])).toBeNull();
  });

  it("picks the lowest fixed version by semver", () => {
    expect(firstFixedVersion(["2.0.0"])).toBe("2.0.0");
    expect(firstFixedVersion(["2.1.0", "2.0.0", "3.0.0"])).toBe("2.0.0");
    expect(firstFixedVersion(["1.2.10", "1.2.3"])).toBe("1.2.3");
  });

  it("ignores unparseable versions but still returns a usable one", () => {
    expect(firstFixedVersion(["not-a-version", "2.0.0"])).toBe("2.0.0");
    expect(firstFixedVersion(["garbage"])).toBeNull();
  });
});
