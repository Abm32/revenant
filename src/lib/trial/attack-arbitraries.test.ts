// Example tests for the security-biased attack-input arbitraries
// (revenant-hardening task 12.3, Requirement 11.5). No network, no clock;
// generation is seeded and deterministic.

import { describe, expect, it } from "vitest";
import {
  attackArgsArbitrary,
  generateAttackInputs,
  securityStrings,
} from "./arbitraries";
import type { VerifiableExport } from "./surface";
import fc from "fast-check";

const parseExport: VerifiableExport = {
  name: "parse",
  arity: 1,
  params: [{ kind: "string" }],
};

describe("securityStrings (Requirement 11.5)", () => {
  it("includes Object.prototype member names and the pollution keys", () => {
    const set = new Set(securityStrings());
    expect(set.has("toString")).toBe(true);
    expect(set.has("valueOf")).toBe(true);
    expect(set.has("hasOwnProperty")).toBe(true);
    expect(set.has("__proto__")).toBe(true);
    expect(set.has("constructor")).toBe(true);
    expect(set.has("prototype")).toBe(true);
  });
});

describe("attack arbitraries", () => {
  it("are seeded and reproducible", () => {
    const a = generateAttackInputs(parseExport, 42, 50);
    const b = generateAttackInputs(parseExport, 42, 50);
    expect(a).toEqual(b);
  });

  it("surface built-in-override query strings like `toString=pwned`", () => {
    const inputs = generateAttackInputs(parseExport, 42, 300);
    const flat = inputs.map((args) => String(args[0]));
    // Over 300 seeded draws the security-biased generator should hit at least
    // one built-in-override fragment.
    expect(flat.some((s) => /(^|&)toString=/.test(s))).toBe(true);
  });

  it("keep every generated argument JSON-serializable", () => {
    const samples = fc.sample(attackArgsArbitrary(parseExport), { seed: 7, numRuns: 100 });
    for (const args of samples) {
      expect(() => JSON.stringify(args)).not.toThrow();
    }
  });

  it("produce a tuple of the declared arity", () => {
    const samples = fc.sample(attackArgsArbitrary(parseExport), { seed: 1, numRuns: 20 });
    for (const args of samples) {
      expect(args.length).toBe(1);
    }
  });
});
