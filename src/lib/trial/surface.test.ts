// Example tests for the surface parser, planner, and backward-compatible
// partitioner (revenant-core task 9.3; revenant-hardening task 4.1, 4.2).
// Requirement 7.2, 7.6 (revenant-core); 4.1–4.6 (revenant-hardening).

import { describe, expect, it } from "vitest";
import { parseSurface, partitionSurface, planExport } from "./surface";

describe("parseSurface (Requirement 7.2)", () => {
  it("parses a well-formed legacy (flat kind) surface and normalises params", () => {
    const s = parseSurface({
      entry: "index.mjs",
      exports: [{ name: "add", arity: 2, params: ["number", "number"] }],
    });
    expect(s.entry).toBe("index.mjs");
    expect(s.exports).toHaveLength(1);
    expect(s.exports[0]).toEqual({
      name: "add",
      arity: 2,
      params: [{ kind: "number" }, { kind: "number" }],
    });
  });

  it("defaults arity to the params length when omitted", () => {
    const s = parseSurface({ entry: "i.mjs", exports: [{ name: "f", params: ["string"] }] });
    expect(s.exports[0]!.arity).toBe(1);
  });

  it("rejects a non-object", () => {
    expect(() => parseSurface(null)).toThrow(/expected a JSON object/);
  });

  it("rejects a missing entry", () => {
    expect(() => parseSurface({ exports: [] })).toThrow(/entry/);
  });

  it("rejects an unknown parameter kind", () => {
    expect(() =>
      parseSurface({ entry: "i.mjs", exports: [{ name: "f", params: ["bigint"] }] }),
    ).toThrow(/known parameter kind/);
  });

  it("rejects arity that disagrees with params length", () => {
    expect(() =>
      parseSurface({ entry: "i.mjs", exports: [{ name: "f", arity: 2, params: ["string"] }] }),
    ).toThrow(/arity/);
  });
});

describe("parseSurface rich param specs (revenant-hardening Requirement 4.1)", () => {
  it("parses optional, object-with-keys, and literal specs", () => {
    const s = parseSurface({
      entry: "index.mjs",
      exports: [
        {
          name: "stringify",
          arity: 2,
          params: [
            { kind: "object", keys: [{ name: "a", spec: { kind: "string" } }] },
            { kind: "string", optional: true, literals: ["&", ";"] },
          ],
        },
      ],
    });
    const [exp] = s.exports;
    expect(exp!.params[0]).toEqual({
      kind: "object",
      keys: [{ name: "a", spec: { kind: "string" } }],
    });
    expect(exp!.params[1]).toEqual({ kind: "string", optional: true, literals: ["&", ";"] });
  });

  it("rejects a non-boolean optional flag", () => {
    expect(() =>
      parseSurface({
        entry: "i.mjs",
        exports: [{ name: "f", arity: 1, params: [{ kind: "string", optional: "yes" }] }],
      }),
    ).toThrow(/optional must be a boolean/);
  });

  it("rejects an empty literal set", () => {
    expect(() =>
      parseSurface({
        entry: "i.mjs",
        exports: [{ name: "f", arity: 1, params: [{ kind: "string", literals: [] }] }],
      }),
    ).toThrow(/literals/);
  });

  it("rejects a non-serializable literal", () => {
    expect(() =>
      parseSurface({
        entry: "i.mjs",
        exports: [{ name: "f", arity: 1, params: [{ kind: "object", literals: [{}] }] }],
      }),
    ).toThrow(/literals must contain only/);
  });
});

describe("planExport (revenant-hardening Requirement 4.2–4.5)", () => {
  it("required-unknown parameter ⇒ unverified", () => {
    const plan = planExport({
      name: "readFile",
      arity: 1,
      params: [{ kind: "unknown" }],
    });
    expect(plan.verified).toBe(false);
    expect(plan.unverifiedReason).toMatch(/required parameter/);
    expect(plan.exercised).toEqual([]);
  });

  it("optional-ungeneratable parameter ⇒ exercised with it omitted, still verified", () => {
    const plan = planExport({
      name: "parse",
      arity: 2,
      params: [{ kind: "string" }, { kind: "unknown", optional: true }],
    });
    expect(plan.verified).toBe(true);
    expect(plan.exercised.map((p) => p.index)).toEqual([0]);
    expect(plan.omitted.map((p) => p.index)).toEqual([1]);
  });

  it("all-generatable parameters ⇒ verified and all exercised", () => {
    const plan = planExport({
      name: "add",
      arity: 2,
      params: [{ kind: "number" }, { kind: "number" }],
    });
    expect(plan.verified).toBe(true);
    expect(plan.exercised.map((p) => p.index)).toEqual([0, 1]);
    expect(plan.omitted).toEqual([]);
  });

  it("an unknown kind with a literal set is generatable", () => {
    const plan = planExport({
      name: "pick",
      arity: 1,
      params: [{ kind: "unknown", literals: [1, 2, 3] }],
    });
    expect(plan.verified).toBe(true);
    expect(plan.exercised.map((p) => p.index)).toEqual([0]);
  });

  it("a zero-argument export is verified", () => {
    const plan = planExport({ name: "now", arity: 0, params: [] });
    expect(plan.verified).toBe(true);
    expect(plan.exercised).toEqual([]);
  });
});

describe("partitionSurface (revenant-core Requirement 7.6, via planExport)", () => {
  it("marks exports with a required unknown parameter as unverified and keeps the rest", () => {
    const surface = parseSurface({
      entry: "i.mjs",
      exports: [
        { name: "ok", arity: 1, params: ["string"] },
        { name: "readFile", arity: 1, params: ["unknown"] },
      ],
    });
    const { verifiable, unverified } = partitionSurface(surface);
    expect(verifiable.map((e) => e.name)).toEqual(["ok"]);
    expect(unverified).toEqual([
      { name: "readFile", reason: expect.stringContaining("unknown kind") },
    ]);
  });

  it("treats a zero-argument export as verifiable", () => {
    const surface = parseSurface({
      entry: "i.mjs",
      exports: [{ name: "now", arity: 0, params: [] }],
    });
    const { verifiable } = partitionSurface(surface);
    expect(verifiable).toHaveLength(1);
  });
});
