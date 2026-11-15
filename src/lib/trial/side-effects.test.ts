// Example tests for the pure side-effect snapshot/diff/restore/equality
// (revenant-hardening task 19.2). Requirement 18.1, 18.2, 18.4, 18.8.

import { describe, expect, it } from "vitest";
import {
  captureSnapshot,
  diffSnapshots,
  restoreSnapshot,
  sideEffectsEqual,
  type DescriptorRecord,
  type Snapshot,
} from "./side-effects";
import type { SideEffect } from "./types";

/** Build a minimal snapshot from a partial description, filling the other
 *  watched prototypes with empty maps so the diff only sees what we set. */
function snap(partial: Partial<Record<string, Record<string, DescriptorRecord>>>): Snapshot {
  const s = {
    "Object.prototype": new Map<string, DescriptorRecord>(),
    "Array.prototype": new Map<string, DescriptorRecord>(),
    "Function.prototype": new Map<string, DescriptorRecord>(),
    "String.prototype": new Map<string, DescriptorRecord>(),
    Object: new Map<string, DescriptorRecord>(),
  } as Snapshot;
  for (const [proto, entries] of Object.entries(partial)) {
    const m = s[proto as keyof Snapshot];
    for (const [key, rec] of Object.entries(entries ?? {})) m.set(key, rec);
  }
  return s;
}

const dataDesc = (value: unknown): DescriptorRecord => ({
  accessor: false,
  value,
  writable: true,
  enumerable: true,
  configurable: true,
});

describe("diffSnapshots (Requirement 18.2)", () => {
  it("reports an added own property as a pollution side effect", () => {
    const before = snap({});
    const after = snap({ "Object.prototype": { polluted: dataDesc("yes") } });
    expect(diffSnapshots(before, after)).toEqual<SideEffect[]>([
      { proto: "Object.prototype", key: "polluted", change: "added", value: "yes" },
    ]);
  });

  it("reports a removed property", () => {
    const before = snap({ "Array.prototype": { gone: dataDesc(1) } });
    const after = snap({});
    expect(diffSnapshots(before, after)).toEqual<SideEffect[]>([
      { proto: "Array.prototype", key: "gone", change: "removed" },
    ]);
  });

  it("reports a changed value", () => {
    const before = snap({ "Object.prototype": { k: dataDesc(1) } });
    const after = snap({ "Object.prototype": { k: dataDesc(2) } });
    expect(diffSnapshots(before, after)).toEqual<SideEffect[]>([
      { proto: "Object.prototype", key: "k", change: "changed", value: 2 },
    ]);
  });

  it("reports nothing when nothing changed", () => {
    const before = snap({ "Object.prototype": { k: dataDesc(1) } });
    const after = snap({ "Object.prototype": { k: dataDesc(1) } });
    expect(diffSnapshots(before, after)).toEqual([]);
  });

  it("sorts effects by (proto, key) deterministically", () => {
    const before = snap({});
    const after = snap({
      "String.prototype": { b: dataDesc(1) },
      "Object.prototype": { z: dataDesc(1), a: dataDesc(1) },
    });
    const effects = diffSnapshots(before, after);
    expect(effects.map((e) => `${e.proto}.${e.key}`)).toEqual([
      "Object.prototype.a",
      "Object.prototype.z",
      "String.prototype.b",
    ]);
  });
});

describe("sideEffectsEqual (Requirement 18.3, 18.5)", () => {
  it("treats absent and empty as equal", () => {
    expect(sideEffectsEqual(undefined, [])).toBe(true);
    expect(sideEffectsEqual([], undefined)).toBe(true);
  });

  it("distinguishes lists that differ in key, change, or value", () => {
    const a: SideEffect[] = [{ proto: "Object.prototype", key: "p", change: "added", value: 1 }];
    expect(sideEffectsEqual(a, [{ proto: "Object.prototype", key: "p", change: "added", value: 2 }])).toBe(false);
    expect(sideEffectsEqual(a, [{ proto: "Object.prototype", key: "q", change: "added", value: 1 }])).toBe(false);
    expect(sideEffectsEqual(a, a)).toBe(true);
  });
});

describe("captureSnapshot / restoreSnapshot round-trip (Requirement 18.4)", () => {
  it("restores Object.prototype to its exact own keys after a pollution", () => {
    const before = captureSnapshot();
    // Pollute, as a malicious corpse would.
    (Object.prototype as Record<string, unknown>).__revenantTestPollution = "x";
    try {
      const after = captureSnapshot();
      const effects = diffSnapshots(before, after);
      expect(effects).toContainEqual({
        proto: "Object.prototype",
        key: "__revenantTestPollution",
        change: "added",
        value: "x",
      });
    } finally {
      restoreSnapshot(before);
    }
    // After restore the polluting key is gone and the snapshot matches.
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, "__revenantTestPollution")).toBe(false);
    expect(diffSnapshots(before, captureSnapshot())).toEqual([]);
  });
});
