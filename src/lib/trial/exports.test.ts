// Example tests for the ground-truth export model (revenant-hardening task 2.2).
// Requirement 2.4, 3.2.

import { describe, expect, it } from "vitest";
import { type GroundTruth, reconcile } from "./exports";
import type { Surface } from "./surface";

/** Build a surface with the given (name, arity) exports; params are filled with
 *  `unknown` spec placeholders of the right length (reconcile only reads
 *  name/arity). */
function surfaceOf(entries: { name: string; arity: number }[]): Surface {
  return {
    entry: "index.mjs",
    exports: entries.map((e) => ({
      name: e.name,
      arity: e.arity,
      params: Array.from({ length: e.arity }, () => ({ kind: "unknown" as const })),
    })),
  };
}

function truthOf(entry: string, exports: { name: string; arity: number }[]): GroundTruth {
  return { entry, exports };
}

describe("reconcile (Requirement 3.2)", () => {
  it("reports ok with no discrepancies when surface matches ground truth", () => {
    const surface = surfaceOf([
      { name: "add", arity: 2 },
      { name: "now", arity: 0 },
    ]);
    const truth = truthOf("index.mjs", [
      { name: "add", arity: 2 },
      { name: "now", arity: 0 },
    ]);
    const r = reconcile(surface, truth);
    expect(r).toEqual({ ok: true, missing: [], extra: [], arityMismatch: [] });
  });

  it("flags a ground-truth export missing from the surface", () => {
    const surface = surfaceOf([{ name: "add", arity: 2 }]);
    const truth = truthOf("index.mjs", [
      { name: "add", arity: 2 },
      { name: "sub", arity: 2 },
    ]);
    const r = reconcile(surface, truth);
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(["sub"]);
    expect(r.extra).toEqual([]);
    expect(r.arityMismatch).toEqual([]);
  });

  it("flags a surface entry absent from ground truth as extra", () => {
    const surface = surfaceOf([
      { name: "add", arity: 2 },
      { name: "ghost", arity: 1 },
    ]);
    const truth = truthOf("index.mjs", [{ name: "add", arity: 2 }]);
    const r = reconcile(surface, truth);
    expect(r.ok).toBe(false);
    expect(r.extra).toEqual(["ghost"]);
    expect(r.missing).toEqual([]);
    expect(r.arityMismatch).toEqual([]);
  });

  it("flags an arity mismatch with both arities", () => {
    const surface = surfaceOf([{ name: "add", arity: 3 }]);
    const truth = truthOf("index.mjs", [{ name: "add", arity: 2 }]);
    const r = reconcile(surface, truth);
    expect(r.ok).toBe(false);
    expect(r.arityMismatch).toEqual([{ name: "add", surface: 3, truth: 2 }]);
    expect(r.missing).toEqual([]);
    expect(r.extra).toEqual([]);
  });

  it("reports several discrepancies at once", () => {
    const surface = surfaceOf([
      { name: "add", arity: 2 },
      { name: "ghost", arity: 0 },
      { name: "wrong", arity: 1 },
    ]);
    const truth = truthOf("index.mjs", [
      { name: "add", arity: 2 },
      { name: "missing", arity: 1 },
      { name: "wrong", arity: 2 },
    ]);
    const r = reconcile(surface, truth);
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(["missing"]);
    expect(r.extra).toEqual(["ghost"]);
    expect(r.arityMismatch).toEqual([{ name: "wrong", surface: 1, truth: 2 }]);
  });
});
