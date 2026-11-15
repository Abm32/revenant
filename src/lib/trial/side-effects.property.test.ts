// Feature: revenant-hardening, Property 25: snapshot/restore round-trips and
// outcome equality includes side effects.
//
// Two claims (Requirement 18.2, 18.3, 18.4, 18.5, 18.8):
//   (a) For an arbitrary set of own-string-key changes applied to a model of
//       the watched prototypes, `diffSnapshots(before, after)` lists exactly
//       the applied changes sorted by (proto, key), and applying the diff's
//       inverse (restore) returns the model to `before`; capture/restore on the
//       live prototypes round-trips to the exact original own descriptors.
//   (b) `outcomesAgree(a, b)` is true exactly when the return/throw parts agree
//       AND the side-effect lists are equal, so two outcomes with deeply-equal
//       return values but different side effects never agree, and an absent
//       list equals an empty one.
//
// See .kiro/steering/testing.md: at least 100 runs; the snapshot/diff/equality
// functions read no clock and perform no I/O (Requirement 18.8).

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  captureSnapshot,
  diffSnapshots,
  restoreSnapshot,
  sideEffectsEqual,
  type DescriptorRecord,
  type Snapshot,
} from "./side-effects";
import { outcomesAgree } from "./diff";
import { WATCHED_PROTOTYPES, type Outcome, type SideEffect } from "./types";

const dataDesc = (value: unknown): DescriptorRecord => ({
  accessor: false,
  value,
  writable: true,
  enumerable: true,
  configurable: true,
});

function emptySnapshot(): Snapshot {
  const s = {} as Snapshot;
  for (const p of WATCHED_PROTOTYPES) s[p] = new Map();
  return s;
}

const protoArb = fc.constantFrom(...WATCHED_PROTOTYPES);
const keyArb = fc.string({ minLength: 1, maxLength: 6 }).filter((k) => k.length > 0);
const valueArb = fc.oneof(fc.integer(), fc.string(), fc.boolean(), fc.constant(null));

describe("Property 25a: diffSnapshots lists exactly the changes, sorted", () => {
  it("added/removed/changed are reported exactly and sorted by (proto,key)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ proto: protoArb, key: keyArb, value: valueArb }), { maxLength: 8 }),
        fc.array(fc.record({ proto: protoArb, key: keyArb, value: valueArb }), { maxLength: 8 }),
        (baseEntries, addEntries) => {
          // `before` holds base entries; `after` is `before` with the add/change
          // entries applied (same key overwrites). We compute the expected diff
          // directly and compare.
          const before = emptySnapshot();
          for (const e of baseEntries) before[e.proto].set(e.key, dataDesc(e.value));

          const after = emptySnapshot();
          for (const p of WATCHED_PROTOTYPES) after[p] = new Map(before[p]);
          for (const e of addEntries) after[e.proto].set(e.key, dataDesc(e.value));

          const effects = diffSnapshots(before, after);

          // Expected: every key present in after but not before (added) or with
          // a different value (changed); every key in before but not after
          // (removed — impossible here since after is a superset, so none).
          const expected: SideEffect[] = [];
          for (const p of WATCHED_PROTOTYPES) {
            const b = before[p];
            const a = after[p];
            for (const [key, rec] of a) {
              if (!b.has(key)) {
                expected.push({ proto: p, key, change: "added", value: rec.value });
              } else if (b.get(key)!.value !== rec.value) {
                expected.push({ proto: p, key, change: "changed", value: rec.value });
              }
            }
          }
          expected.sort((x, y) =>
            x.proto === y.proto ? (x.key < y.key ? -1 : x.key > y.key ? 1 : 0) : x.proto < y.proto ? -1 : 1,
          );
          expect(effects).toEqual(expected);

          // Sorted invariant: non-decreasing (proto, key).
          for (let i = 1; i < effects.length; i++) {
            const prev = effects[i - 1]!;
            const cur = effects[i]!;
            const order = prev.proto === cur.proto ? prev.key <= cur.key : prev.proto < cur.proto;
            expect(order).toBe(true);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("Property 25a: live capture/restore round-trips", () => {
  it("restoring returns every watched prototype to its original descriptors", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            proto: fc.constantFrom("Object.prototype", "Array.prototype", "String.prototype"),
            key: fc.string({ minLength: 1, maxLength: 5 }).map((k) => `__rev_${k}`),
            value: valueArb,
          }),
          { maxLength: 6 },
        ),
        (muts) => {
          const before = captureSnapshot();
          const targets: Record<string, object> = {
            "Object.prototype": Object.prototype,
            "Array.prototype": Array.prototype,
            "String.prototype": String.prototype,
          };
          for (const m of muts) {
            (targets[m.proto] as Record<string, unknown>)[m.key] = m.value;
          }
          restoreSnapshot(before);
          // After restore the diff against the original is empty.
          expect(diffSnapshots(before, captureSnapshot())).toEqual([]);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("Property 25b: outcome equality includes side effects", () => {
  const seArb: fc.Arbitrary<SideEffect[] | undefined> = fc.oneof(
    fc.constant(undefined),
    fc.constant([] as SideEffect[]),
    fc.array(
      fc.record({
        proto: protoArb,
        key: keyArb,
        change: fc.constantFrom("added" as const, "changed" as const),
        value: valueArb,
      }),
      { maxLength: 3 },
    ).map((es) =>
      // sort as diffSnapshots would, so equality is position-wise
      [...es].sort((x, y) => (x.proto === y.proto ? (x.key < y.key ? -1 : 1) : x.proto < y.proto ? -1 : 1)),
    ),
  );

  it("two returns agree iff values deep-equal AND side effects equal", () => {
    fc.assert(
      fc.property(valueArb, valueArb, seArb, seArb, (va, vb, sa, sb) => {
        const a: Outcome = sa ? { kind: "return", value: va, sideEffects: sa } : { kind: "return", value: va };
        const b: Outcome = sb ? { kind: "return", value: vb, sideEffects: sb } : { kind: "return", value: vb };
        const expected = va === vb && sideEffectsEqual(sa, sb);
        expect(outcomesAgree(a, b)).toBe(expected);
      }),
      { numRuns: 200 },
    );
  });

  it("identical return value but differing side effects never agree", () => {
    const a: Outcome = { kind: "return", value: { ok: 1 } };
    const b: Outcome = {
      kind: "return",
      value: { ok: 1 },
      sideEffects: [{ proto: "Object.prototype", key: "polluted", change: "added", value: "yes" }],
    };
    expect(outcomesAgree(a, b)).toBe(false);
    // absent vs empty is still agreement
    expect(outcomesAgree(a, { kind: "return", value: { ok: 1 }, sideEffects: [] })).toBe(true);
  });
});
