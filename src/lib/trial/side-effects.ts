// Side-effect observation on built-in prototypes (revenant-hardening task 19,
// Requirement 18).
// Contract: see .kiro/specs/revenant-hardening/design.md ("Observe side
// effects on built-in prototypes") and Requirement 18.1, 18.2, 18.4, 18.5,
// 18.8.
//
// Prototype pollution is a side effect on shared built-in prototypes, so an
// outcome that records only the return value is blind to it. This module lets
// the trial child capture a before/after snapshot of the watched prototypes
// around each call, diff them into a deterministic `SideEffect[]`, and restore
// the prototypes so one input cannot contaminate the next.
//
// The diff and equality functions are PURE (plain data in, plain data out, no
// I/O, no clock), so Property 25 exercises them directly. `captureSnapshot`
// and `restoreSnapshot` read and write the live built-ins and run only inside
// the trial child process.

import { isDeepStrictEqual } from "node:util";
import { WATCHED_PROTOTYPES, type SideEffect, type WatchedPrototype } from "./types";

/** A comparable record of one own property descriptor. `value` is the stored
 *  value (for data properties); `accessor` is true for a getter/setter, whose
 *  identity is not compared (its presence is the signal). The boolean
 *  attributes complete the descriptor so a change to, for example,
 *  `writable` is seen. Plain data, so a snapshot is diffable and testable. */
export interface DescriptorRecord {
  accessor: boolean;
  /** Present for a data property; absent for an accessor. */
  value?: unknown;
  writable: boolean;
  enumerable: boolean;
  configurable: boolean;
}

/** One watched prototype's own string-keyed property descriptors, keyed by
 *  property name. A `Map` (not a plain object) so dangerous keys like
 *  `__proto__` and `constructor` are stored as ordinary entries rather than
 *  mutating the map's own prototype. */
export type ProtoSnapshot = Map<string, DescriptorRecord>;

/** A snapshot of every watched prototype. */
export type Snapshot = Record<WatchedPrototype, ProtoSnapshot>;

/** Map a watched-prototype name to the live object it refers to. Used only by
 *  the impure capture/restore; kept here so the one mapping is shared. */
function liveTarget(proto: WatchedPrototype): object {
  switch (proto) {
    case "Object.prototype":
      return Object.prototype;
    case "Array.prototype":
      return Array.prototype;
    case "Function.prototype":
      return Function.prototype;
    case "String.prototype":
      return String.prototype;
    case "Object":
      return Object;
  }
}

/** Turn a live property descriptor into a comparable `DescriptorRecord`. */
function recordOf(desc: PropertyDescriptor): DescriptorRecord {
  const accessor = desc.get !== undefined || desc.set !== undefined;
  return {
    accessor,
    ...(accessor ? {} : { value: desc.value }),
    writable: Boolean(desc.writable),
    enumerable: Boolean(desc.enumerable),
    configurable: Boolean(desc.configurable),
  };
}

/**
 * Capture the current own-string-key property descriptors of every watched
 * prototype (revenant-hardening Requirement 18.1). Impure: reads the live
 * built-ins. Only own *string* keys are tracked — symbol keys and the
 * prototype chain are out of scope, because pollution attacks set string keys.
 */
export function captureSnapshot(): Snapshot {
  const snap = {} as Snapshot;
  for (const proto of WATCHED_PROTOTYPES) {
    const target = liveTarget(proto);
    const protoSnap: ProtoSnapshot = new Map();
    for (const key of Object.getOwnPropertyNames(target)) {
      const desc = Object.getOwnPropertyDescriptor(target, key);
      if (desc) protoSnap.set(key, recordOf(desc));
    }
    snap[proto] = protoSnap;
  }
  return snap;
}

/**
 * The side effects that turn `before` into `after` (revenant-hardening
 * Requirement 18.2), sorted by (proto, key) so the record is deterministic. A
 * key present only in `after` is `added`; only in `before` is `removed`;
 * present in both with a different descriptor is `changed`. Pure.
 */
export function diffSnapshots(before: Snapshot, after: Snapshot): SideEffect[] {
  const effects: SideEffect[] = [];
  for (const proto of WATCHED_PROTOTYPES) {
    const b = before[proto] ?? new Map();
    const a = after[proto] ?? new Map();
    const keys = new Set<string>([...b.keys(), ...a.keys()]);
    for (const key of keys) {
      const hadBefore = b.has(key);
      const hasAfter = a.has(key);
      if (hadBefore && !hasAfter) {
        effects.push({ proto, key, change: "removed" });
      } else if (!hadBefore && hasAfter) {
        effects.push({ proto, key, change: "added", value: describeValue(a.get(key)!) });
      } else if (hadBefore && hasAfter && !descriptorsEqual(b.get(key)!, a.get(key)!)) {
        effects.push({ proto, key, change: "changed", value: describeValue(a.get(key)!) });
      }
    }
  }
  effects.sort((x, y) => (x.proto === y.proto ? cmp(x.key, y.key) : cmp(x.proto, y.proto)));
  return effects;
}

/** The value recorded for an `added`/`changed` side effect: the data value, or
 *  the marker `"[accessor]"` for a getter/setter (whose value is not a plain
 *  datum). Serialised the same way a returned value is (the IPC path handles
 *  JSON-like structured values). */
function describeValue(rec: DescriptorRecord): unknown {
  return rec.accessor ? "[accessor]" : rec.value;
}

/** Two descriptor records are equal when their kind, value, and attributes
 *  match. Accessor identity is not compared (presence is the signal). */
function descriptorsEqual(a: DescriptorRecord, b: DescriptorRecord): boolean {
  if (a.accessor !== b.accessor) return false;
  if (a.writable !== b.writable) return false;
  if (a.enumerable !== b.enumerable) return false;
  if (a.configurable !== b.configurable) return false;
  if (a.accessor) return true; // both accessors: value not compared
  return isDeepStrictEqual(a.value, b.value);
}

/**
 * Restore every watched prototype to its `before` snapshot (revenant-hardening
 * Requirement 18.4): remove keys the call added, re-add keys it removed, and
 * restore changed descriptors. Impure: writes the live built-ins. Best-effort
 * and never throws — a non-configurable built-in cannot be polluted anyway, so
 * a failed restore of such a key is harmless and is swallowed.
 */
export function restoreSnapshot(before: Snapshot): void {
  for (const proto of WATCHED_PROTOTYPES) {
    const target = liveTarget(proto);
    const want = before[proto] ?? new Map();
    // Remove any key not in the before snapshot (added by the call).
    for (const key of Object.getOwnPropertyNames(target)) {
      if (!want.has(key)) {
        try {
          delete (target as Record<string, unknown>)[key];
        } catch {
          /* non-configurable built-in: cannot be polluted; ignore */
        }
      }
    }
    // Re-add or restore every key that should be present.
    for (const [key, rec] of want) {
      const current = Object.getOwnPropertyDescriptor(target, key);
      if (current && descriptorsEqual(recordOf(current), rec)) continue;
      try {
        if (rec.accessor) {
          // We did not capture the live accessor functions; a changed accessor
          // on a built-in is not something a pollution attack produces, so we
          // leave an existing accessor in place rather than fabricate one.
          continue;
        }
        Object.defineProperty(target, key, {
          value: rec.value,
          writable: rec.writable,
          enumerable: rec.enumerable,
          configurable: rec.configurable,
        });
      } catch {
        /* non-configurable built-in: ignore */
      }
    }
  }
}

/**
 * Two side-effect lists are equal (revenant-hardening Requirement 18.5) when
 * they are equal as lists: same length and, position for position, the same
 * `proto`, `key`, `change`, and (deeply-equal) `value`. An absent list equals
 * an empty one (Requirement 18.3). Both inputs are already sorted by
 * `diffSnapshots`, so a position-wise comparison is a set comparison. Pure.
 */
export function sideEffectsEqual(
  a: SideEffect[] | undefined,
  b: SideEffect[] | undefined,
): boolean {
  const x = a ?? [];
  const y = b ?? [];
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) {
    const p = x[i]!;
    const q = y[i]!;
    if (p.proto !== q.proto || p.key !== q.key || p.change !== q.change) return false;
    if (!isDeepStrictEqual(p.value, q.value)) return false;
  }
  return true;
}

/** Plain string comparison for deterministic sorting. */
function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * A short human sentence for a call's side effects (revenant-hardening
 * Requirement 18.9), reused by the trial report and the ritual replay: for
 * each effect `pollutes <proto>.<key>` (added/changed) or `deletes
 * <proto>.<key>` (removed). Empty string when there are none. Pure.
 */
export function sideEffectText(sideEffects: SideEffect[] | undefined): string {
  if (!sideEffects || sideEffects.length === 0) return "";
  return sideEffects
    .map((e) => (e.change === "removed" ? `deletes ${e.proto}.${e.key}` : `pollutes ${e.proto}.${e.key}`))
    .join(", ");
}
