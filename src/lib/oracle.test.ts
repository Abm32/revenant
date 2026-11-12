// Example tests for the advisory-fix oracle decision (revenant-hardening task
// 12.1, Requirement 11). Concrete cases, including the no-oracle path.

import { describe, expect, it } from "vitest";
import {
  checkedStatus,
  classifyDivergence,
  corpseVulnerable,
  firstFixedVersion,
  survivingAttackInputs,
  type AttackInput,
  type OracleResult,
  type UpstreamComparison,
} from "./oracle";

const ID = "GHSA-hxcm-v35h-mg2x";

function withOracle(
  attackInputs: AttackInput[],
  witnesses: UpstreamComparison[] = [],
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

describe("corpseVulnerable (Requirement 13.2)", () => {
  it("is true when the corpse result owns a security-relevant key", () => {
    // `parse('toString=pwned')` on the corpse returns { toString: 'pwned' }:
    // a built-in name was shadowed, so the corpse is attackable here.
    expect(corpseVulnerable({ kind: "return", value: { toString: "pwned" } })).toBe(true);
    expect(corpseVulnerable({ kind: "return", value: { constructor: "c" } })).toBe(true);
    expect(corpseVulnerable({ kind: "return", value: { valueOf: "1" } })).toBe(true);
  });

  it("is true when the corpse result prototype was polluted", () => {
    const polluted = Object.create({ polluted: true }) as Record<string, unknown>;
    polluted.a = "b";
    expect(corpseVulnerable({ kind: "return", value: polluted })).toBe(true);
  });

  it("is false for an ordinary object with only plain keys", () => {
    // `parse('a=b+c')` on the corpse returns { a: 'b+c' }: no built-in was
    // touched, so a risen divergence here is drift, not a security fix.
    expect(corpseVulnerable({ kind: "return", value: { a: "b+c" } })).toBe(false);
    expect(corpseVulnerable({ kind: "return", value: { x: "2" } })).toBe(false);
    expect(corpseVulnerable({ kind: "return", value: {} })).toBe(false);
  });

  it("is false for non-object returns, throws, timeouts, and crashes", () => {
    expect(corpseVulnerable({ kind: "return", value: "a string" })).toBe(false);
    expect(corpseVulnerable({ kind: "return", value: null })).toBe(false);
    expect(corpseVulnerable({ kind: "throw", errorClass: "TypeError", message: "x" })).toBe(false);
    expect(corpseVulnerable({ kind: "timeout" })).toBe(false);
    expect(corpseVulnerable({ kind: "crash", message: "boom" })).toBe(false);
  });
});

describe("classifyDivergence (Requirement 13.1, 13.3, 13.7)", () => {
  it("is exorcised only when the predicate matched and the corpse is vulnerable", () => {
    expect(classifyDivergence(true, true)).toBe("exorcised");
  });

  it("is a possession when a predicate matched but the corpse is not vulnerable (drift)", () => {
    // The `'+'`-to-space drift on `a=b+c`: the exorcism predicate matched, but
    // the corpse was not advisory-vulnerable, so this is drift, not a fix.
    expect(classifyDivergence(true, false)).toBe("possession");
  });

  it("is a possession when no exorcism predicate matched", () => {
    expect(classifyDivergence(false, true)).toBe("possession");
    expect(classifyDivergence(false, false)).toBe("possession");
  });
});
