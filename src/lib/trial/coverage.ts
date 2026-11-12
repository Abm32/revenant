// Coverage model: per-function and per-parameter coverage of a finished trial
// (revenant-hardening task 6.4).
// Contract: see .kiro/specs/revenant-hardening/design.md ("Coverage model")
// and Requirements 6.1-6.5, 4.3.
//
// `summarizeCoverage` folds the per-export plans produced by `planExport`
// (surface.ts) together with the set of exports that passed the self-agreement
// check into a single `Coverage` value. It is pure — no I/O, no clock — so it
// can be property-tested (design Properties 4, 7, 8).
//
// The whole-function counts of revenant-core Requirement 7.8 (functions
// verified / unverified) are kept, and the per-parameter record is added
// alongside them so the totals stay internally consistent (Requirement 6.2):
// `functionsVerified + functionsUnverified === perFunction.length`, which is
// the number of ground-truth exports considered (Requirement 6.5).
//
// `fullyCovered` is the ONLY signal the UI or crypt record may use to claim
// full equivalence (Requirement 6.3, 6.4): it is true exactly when every
// function is verified, every verified function also passed self-agreement,
// and no parameter of any function was omitted.

import type { ExportPlan } from "./surface";

/** Per-parameter coverage for one export: which positional parameter indices
 *  were exercised (a value was generated) and which were omitted (an optional
 *  parameter the generator could not produce). Every parameter index of the
 *  export appears in exactly one list (design Property 4). */
export interface ParamCoverage {
  name: string;
  exercised: number[];
  omitted: number[];
}

/** Per-function coverage: whether the function was verified, whether it passed
 *  the self-agreement check, and its parameter coverage. */
export interface FunctionCoverage {
  name: string;
  verified: boolean;
  selfAgreed: boolean;
  params: ParamCoverage;
}

/** The coverage summary of a finished trial. `fullyCovered` is the sole gate
 *  for a "full equivalence" claim (Requirement 6.3, 6.4). */
export interface Coverage {
  perFunction: FunctionCoverage[];
  functionsVerified: number;
  functionsUnverified: number;
  /** True iff every function is verified, each verified function passed
   *  self-agreement, and no parameter was omitted anywhere. */
  fullyCovered: boolean;
}

/**
 * Summarize coverage from the per-export plans and the set of export names
 * that passed the self-agreement check (Requirement 6.1, 6.2, 6.5). Pure.
 *
 * A function counts as verified only when its plan is verified AND it passed
 * self-agreement: a non-deterministic export (one that disagreed with itself)
 * is never counted as verified (Requirement 5.3, surfaced here through
 * `selfAgreed`). An unverified plan is never self-agreed, so callers may pass
 * only the verified-and-agreed names in `selfAgreed`.
 *
 * `functionsVerified + functionsUnverified` always equals `perFunction.length`
 * — the number of ground-truth exports considered (Requirement 6.5).
 */
export function summarizeCoverage(
  plans: ExportPlan[],
  selfAgreed: ReadonlySet<string>,
): Coverage {
  const perFunction: FunctionCoverage[] = plans.map((plan) => {
    const exercised = plan.exercised.map((p) => p.index).sort((a, b) => a - b);
    const omitted = plan.omitted.map((o) => o.index).sort((a, b) => a - b);
    const agreed = selfAgreed.has(plan.name);
    return {
      name: plan.name,
      // A function is only truly verified if it both planned as verified and
      // agreed with itself (Requirement 5.3).
      verified: plan.verified && agreed,
      selfAgreed: agreed,
      params: { name: plan.name, exercised, omitted },
    };
  });

  const functionsVerified = perFunction.filter((f) => f.verified).length;
  const functionsUnverified = perFunction.length - functionsVerified;

  const fullyCovered =
    perFunction.length > 0 &&
    perFunction.every((f) => f.verified && f.params.omitted.length === 0);

  return { perFunction, functionsVerified, functionsUnverified, fullyCovered };
}

/** The equivalence claim the UI and crypt record are permitted to make for a
 *  coverage summary (Requirement 6.3, 6.4). "full" is allowed only when every
 *  function is verified and every parameter was exercised; any unverified
 *  function or omitted parameter yields "partial". Pure. This is the single
 *  gate callers must use so partial results are never labelled full
 *  equivalence (design Property 8). */
export function equivalenceClaim(coverage: Coverage): "full" | "partial" {
  return coverage.fullyCovered ? "full" : "partial";
}
