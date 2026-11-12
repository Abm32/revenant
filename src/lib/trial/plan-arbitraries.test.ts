// Example tests for the rich-parameter arbitraries (revenant-hardening task
// 4.5). Requirement 4.1, 4.2.
//
// These assert the shape of generated values for the new specs (literals,
// object-with-keys, optional present/absent, variable-length tuples) and that
// everything stays JSON-serializable for the IPC boundary. No network, no
// clock; generation is seeded and deterministic.

import { describe, expect, it } from "vitest";
import { arbitraryForSpec, generatePlanInputs, planArgsArbitrary } from "./arbitraries";
import { planExport, type ParamSpec } from "./surface";
import fc from "fast-check";

/** Every generated value must survive a JSON round-trip (the IPC contract),
 *  tolerating NaN/Infinity which JSON renders as null. */
function isJsonSerializable(v: unknown): boolean {
  try {
    JSON.stringify(v);
    return true;
  } catch {
    return false;
  }
}

describe("arbitraryForSpec (Requirement 4.1)", () => {
  it("literals draw only from the declared closed set", () => {
    const spec: ParamSpec = { kind: "string", literals: ["&", ";", ","] };
    const samples = fc.sample(arbitraryForSpec(spec), { seed: 1, numRuns: 50 });
    for (const s of samples) {
      expect(["&", ";", ","]).toContain(s);
    }
  });

  it("object-with-keys always includes required keys and respects optionals", () => {
    const spec: ParamSpec = {
      kind: "object",
      keys: [
        { name: "sep", spec: { kind: "string" } },
        { name: "eq", spec: { kind: "string", optional: true } },
      ],
    };
    const samples = fc.sample(arbitraryForSpec(spec), { seed: 2, numRuns: 50 });
    for (const s of samples) {
      const obj = s as Record<string, unknown>;
      expect(Object.prototype.hasOwnProperty.call(obj, "sep")).toBe(true);
      // `eq` is optional: when present it is a string.
      if (Object.prototype.hasOwnProperty.call(obj, "eq")) {
        expect(typeof obj.eq).toBe("string");
      }
    }
  });

  it("throws for a bare unknown kind with no literals", () => {
    expect(() => arbitraryForSpec({ kind: "unknown" })).toThrow(/unknown/);
  });
});

describe("planArgsArbitrary / generatePlanInputs (Requirement 4.2)", () => {
  it("never emits an argument for an omitted (ungeneratable optional) parameter", () => {
    // Second param is an optional unknown ⇒ omitted; only the first is exercised.
    const plan = planExport({
      name: "parse",
      arity: 2,
      params: [{ kind: "string" }, { kind: "unknown", optional: true }],
    });
    expect(plan.omitted.map((o) => o.index)).toEqual([1]);

    const inputs = generatePlanInputs(plan, 7, 40);
    expect(inputs).toHaveLength(40);
    for (const args of inputs) {
      // Only the single required param is ever present; the omitted optional
      // never appears, so the tuple never exceeds length 1.
      expect(args.length).toBeLessThanOrEqual(1);
      expect(isJsonSerializable(args)).toBe(true);
    }
  });

  it("exercises both present and absent cases of a generatable optional", () => {
    const plan = planExport({
      name: "f",
      arity: 2,
      params: [{ kind: "number" }, { kind: "boolean", optional: true }],
    });
    const inputs = generatePlanInputs(plan, 11, 100);
    const lengths = new Set(inputs.map((a) => a.length));
    // Some calls include the optional (length 2), some omit it (length 1).
    expect(lengths.has(1)).toBe(true);
    expect(lengths.has(2)).toBe(true);
  });

  it("is deterministic for a given seed", () => {
    const plan = planExport({ name: "f", arity: 1, params: [{ kind: "string" }] });
    const a = planArgsArbitrary(plan);
    expect(fc.sample(a, { seed: 3, numRuns: 20 })).toEqual(
      fc.sample(a, { seed: 3, numRuns: 20 }),
    );
  });
});
