// Trial outcome types and exorcism model (task 9.1, 9.5, 9.6).
// Contract: see .kiro/specs/revenant-core/design.md ("Trial harness") and
// Requirement 7.3-7.8.
//
// An `Outcome` is the serializable result of calling one exported function
// with one argument list, in either the corpse or the risen child process.
// Two outcomes are compared by `classify` in `diff.ts`. These types cross the
// process boundary (JSON over IPC), so they hold only plain data.

/** The built-in prototypes a prototype-pollution / built-in-override attack
 *  mutates, watched by the trial child before and after every call
 *  (revenant-hardening Requirement 18.1). The `Object` constructor itself is
 *  included because `Object.foo = …` is a real built-in override and is cheap
 *  to snapshot. */
export const WATCHED_PROTOTYPES = [
  "Object.prototype",
  "Array.prototype",
  "Function.prototype",
  "String.prototype",
  "Object",
] as const;

export type WatchedPrototype = (typeof WATCHED_PROTOTYPES)[number];

/** One change a call made to a built-in prototype (revenant-hardening
 *  Requirement 18.2): the prototype's name, the property key, whether the key
 *  was `added`, `removed`, or `changed`, and — for `added`/`changed` — the new
 *  value serialised the same way a returned value is. `value` is absent for
 *  `removed`. A call's side effects are recorded sorted by (proto, key) so the
 *  same call yields a byte-identical record on every run. */
export interface SideEffect {
  proto: WatchedPrototype;
  key: string;
  change: "added" | "removed" | "changed";
  value?: unknown;
}

/** The serializable result of a single call in a child process. Either the
 *  call returned a value, or it threw an error of a named class, or it timed
 *  out (an outcome of its own, design.md), or it crashed the process.
 *
 *  `sideEffects` (revenant-hardening Requirement 18) carries the changes the
 *  call made to the watched built-in prototypes, captured by a before/after
 *  snapshot in the child. Optional so outcomes recorded before this
 *  requirement and committed ritual logs still parse; an absent list equals an
 *  empty one (Requirement 18.3), and `outcomesAgree` normalises both to `[]`.
 *  Only `return` and `throw` can carry side effects; a `timeout` or `crash`
 *  produces no observed snapshot. */
export type Outcome =
  | { kind: "return"; value: unknown; sideEffects?: SideEffect[] }
  | { kind: "throw"; errorClass: string; message: string; sideEffects?: SideEffect[] }
  | { kind: "timeout" }
  | { kind: "crash"; message: string };

/** How a single input was classified when corpse and risen outcomes are
 *  compared (Requirement 7.3-7.5). */
export type Classification = "agree" | "exorcised" | "possession";

/** A declared, justified intended difference (Requirement 7.5). Read from
 *  `.morgue/<name>@<version>/risen/exorcisms.json`. `when` is JavaScript
 *  predicate source over the argument array `args`; it is evaluated only
 *  inside the trial child process (security note in design.md), never here.
 *
 *  `witnesses` (revenant-hardening Requirement 10.5) are one or more concrete
 *  argument arrays that demonstrate the intended difference. The trial runs
 *  each witness against corpse and risen and requires that the predicate
 *  matches it AND that corpse and risen really differ on it; a witness that
 *  agrees means the claimed fix changes nothing observable and fails the
 *  trial. */
export interface Exorcism {
  fn: string;
  when: string;
  reason: string;
  witnesses: unknown[][];
}

/** A witness that failed validation (revenant-hardening Requirement 10.5): the
 *  function, the witness input, and why it failed (the predicate did not match
 *  it, or corpse and risen agreed on it). Makes the resurrection
 *  non-publishable. */
export interface WitnessFailure {
  fn: string;
  input: unknown[];
  why: string;
}

/** A recorded unexplained difference (Requirement 7.4): the function, the
 *  minimal shrunk input that triggered it, and both outcomes. */
export interface Possession {
  fn: string;
  input: unknown[];
  corpse: Outcome;
  risen: Outcome;
}

/** An exorcised difference recorded for the report (Requirement 7.5, 7.8). */
export interface ExorcismReport {
  fn: string;
  input: unknown[];
  reason: string;
}

/** Per-export result of the corpse-vs-corpse self-agreement check
 *  (revenant-hardening Requirement 5.5). `agreed` is false when the corpse
 *  disagreed with itself on some input (non-determinism); such an export is
 *  moved to `unverifiedSurface` and not counted as verified (Requirement 5.2,
 *  5.3). */
export interface SelfAgreement {
  fn: string;
  agreed: boolean;
}

/** The counts and detail of a finished trial (Requirement 7.8). */
export interface TrialResult {
  seed: number;
  isolation: "child-process";
  functionsVerified: number;
  functionsUnverified: number;
  inputsRun: number;
  possessions: Possession[];
  exorcisms: ExorcismReport[];
  unverifiedSurface: { name: string; reason: string }[];
  /** Per-export self-agreement outcome (revenant-hardening Requirement 5.5).
   *  One entry per export that was run through the self-agreement check.
   *  Optional so crypt records written before revenant-hardening still parse
   *  (Requirement 7.1, 7.2); `runTrial` always populates it. */
  selfAgreement?: SelfAgreement[];
  /** Per-function and per-parameter coverage of the trial (revenant-hardening
   *  Requirement 6.1, 6.2). Optional so records written before this spec still
   *  parse; a record WITHOUT coverage is treated as coverage-unknown, never as
   *  full equivalence (Requirement 6.6, 7.2). `runTrial` always populates it. */
  coverage?: Coverage;
  /** How many coroner attempts the autopsy reconciliation loop used before a
   *  conforming surface was accepted (revenant-hardening Requirement 3.5).
   *  Optional for the same backward-compatibility reason; set by the worker,
   *  not by `runTrial` (the trial does not run the coroner). */
  coronerAttempts?: number;
  /** The authoritative function exports the autopsy reconciled the surface
   *  against (revenant-hardening Requirement 2.4, 3.5). Optional for backward
   *  compatibility; set by the worker. */
  groundTruthExports?: GroundTruthExport[];
  /** The advisory accounting carried through the resurrection (revenant-
   *  hardening Requirement 10.7). Optional so records written before that
   *  requirement still parse; a record WITHOUT it is treated as advisory
   *  accounting unknown, never as clear (Requirement 10.9). Set by the worker,
   *  not by `runTrial`. */
  advisoryAccounting?: AdvisoryAccounting;
  /** Exorcism witnesses that failed validation (revenant-hardening Requirement
   *  10.5): a non-empty list means a claimed fix did not actually change
   *  observable behaviour, which fails the trial stage. Optional for backward
   *  compatibility; `runTrial` always populates it (possibly empty). */
  witnessFailures?: WitnessFailure[];
  /** The upstream-oracle evidence for each advisory the necromancer claimed
   *  `fixed` (revenant-hardening Requirement 11.4-11.6). Optional: present only
   *  when an oracle was exhumed, and absent on records written before
   *  Requirement 11, which are treated as oracle-absent — never as a passed
   *  check (Requirement 11.10). Set by `runTrial`. */
  oracleResults?: OracleResult[];
}

// Coverage and ground-truth types are defined in their own modules; they are
// imported here so a finished `TrialResult` is a single self-describing value
// that the worker writes and the web app reads. Neither `coverage.ts` nor
// `exports.ts` imports this module, so there is no import cycle.

import type { Coverage } from "./coverage";
import type { GroundTruthExport } from "./exports";
import type { AdvisoryAccounting } from "../advisories";
import type { OracleResult } from "../oracle";

/** One message sent from the harness to a package child process. */
export interface CallRequest {
  id: number;
  fn: string;
  args: unknown[];
}

/** One reply from a package child process, echoing the request id. */
export interface CallReply {
  id: number;
  outcome: Outcome;
}
