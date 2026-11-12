// Example tests for the surface parser/partitioner (task 9.3).
// Requirement 7.2, 7.6.

import { describe, expect, it } from "vitest";
import { parseSurface, partitionSurface } from "./surface";

describe("parseSurface (Requirement 7.2)", () => {
  it("parses a well-formed surface", () => {
    const s = parseSurface({
      entry: "index.mjs",
      exports: [{ name: "add", arity: 2, params: ["number", "number"] }],
    });
    expect(s.entry).toBe("index.mjs");
    expect(s.exports).toHaveLength(1);
    expect(s.exports[0]).toEqual({ name: "add", arity: 2, params: ["number", "number"] });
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
    ).toThrow(/parameter kinds/);
  });

  it("rejects arity that disagrees with params length", () => {
    expect(() =>
      parseSurface({ entry: "i.mjs", exports: [{ name: "f", arity: 2, params: ["string"] }] }),
    ).toThrow(/arity/);
  });
});

describe("partitionSurface (Requirement 7.6)", () => {
  it("marks exports with an unknown parameter as unverified and keeps the rest", () => {
    const { verifiable, unverified } = partitionSurface({
      entry: "i.mjs",
      exports: [
        { name: "ok", arity: 1, params: ["string"] },
        { name: "readFile", arity: 1, params: ["unknown"] },
      ],
    });
    expect(verifiable.map((e) => e.name)).toEqual(["ok"]);
    expect(unverified).toEqual([
      { name: "readFile", reason: expect.stringContaining("unknown kind") },
    ]);
  });

  it("treats a zero-argument export as verifiable", () => {
    const { verifiable } = partitionSurface({
      entry: "i.mjs",
      exports: [{ name: "now", arity: 0, params: [] }],
    });
    expect(verifiable).toHaveLength(1);
  });
});
