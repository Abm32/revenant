// Pure classification of a single trial input (task 9.1).
// Contract: see .kiro/specs/revenant-core/design.md ("Trial harness",
// `diff.ts`) and Requirement 7.3, 7.4, 7.5.
//
// `classify` decides, for one generated input, whether the corpse and risen
// outcomes agree, are an exorcised (declared) difference, or are an
// unexplained possession. It is pure: values are compared with Node's
// `isDeepStrictEqual`, errors by class name. It reads no clock and performs no
// I/O, so Property 10 and Property 11 can exercise it directly.
//
// Exorcism predicates are JavaScript source evaluated only inside the trial
// child process (security note in design.md); by the time an outcome pair
// reaches `classify`, whether a declared exorcism matched this input has
// already been decided and is passed in as `exorcised`.

import { isDeepStrictEqual } from "node:util";
import type { Classification, Outcome } from "./types";
import { sideEffectsEqual } from "./side-effects";

/**
 * True when two outcomes are behaviourally equal (Requirement 7.3):
 *   - both returned deeply-equal values, or
 *   - both threw errors of the same class,
 * AND their side effects on the watched built-in prototypes are equal
 * (revenant-hardening Requirement 18.5). A difference in side effects with
 * otherwise-identical return values is a real difference, so a prototype
 * pollution the corpse performs and the risen package does not makes the two
 * outcomes disagree even though both returned the same value. An absent
 * side-effect list equals an empty one (Requirement 18.3).
 * A timeout agrees only with a timeout; a crash agrees only with a crash
 * (neither carries side effects).
 */
export function outcomesAgree(a: Outcome, b: Outcome): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "return": {
      const r = b as Extract<Outcome, { kind: "return" }>;
      return isDeepStrictEqual(a.value, r.value) && sideEffectsEqual(a.sideEffects, r.sideEffects);
    }
    case "throw": {
      const r = b as Extract<Outcome, { kind: "throw" }>;
      return a.errorClass === r.errorClass && sideEffectsEqual(a.sideEffects, r.sideEffects);
    }
    case "timeout":
      return true;
    case "crash":
      return true;
  }
}

/**
 * Classify one input's outcome pair (Requirement 7.3-7.5).
 *
 * - Agreeing outcomes are `agree`, whether or not an exorcism was declared.
 * - A difference that a declared exorcism covers (`exorcised === true`) is
 *   `exorcised`.
 * - Any other difference is a `possession`.
 *
 * @param corpse  outcome from the original package.
 * @param risen   outcome from the modernized fork.
 * @param exorcised whether a declared exorcism predicate matched this input.
 *                  Defaults to `false`, matching the design's `classify(a, b, [])`.
 */
export function classify(
  corpse: Outcome,
  risen: Outcome,
  exorcised = false,
): Classification {
  if (outcomesAgree(corpse, risen)) return "agree";
  return exorcised ? "exorcised" : "possession";
}
