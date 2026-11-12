// Pure plot ordering for the graveyard.
// Contract: see .kiro/specs/revenant-core/design.md ("Graveyard: … sorts plots
// per Requirement 4.1") and Requirement 4.1 in
// .kiro/specs/revenant-core/requirements.md:
//
//   "display one plot per dependency, ordered `dead`, `dying`, `dormant`,
//    `alive`, then by weekly downloads descending."
//
// This is a pure function of its input so it can be property-tested
// (Property 8: graveyard order is total and stable). It reads no clock and
// performs no I/O (see .kiro/steering/testing.md, "What must be pure").

import type { DependencyFacts, Verdict, VerdictResult } from "./types";
import { SEVERITY } from "./verdict";

/** One dependency as shown in the graveyard: the facts plus its verdict. This
 *  is exactly the payload of a `plot` stream line (see `ScanLine` in
 *  `types.ts`), so the UI can order the lines it receives directly. */
export interface Plot {
  facts: DependencyFacts;
  verdict: VerdictResult;
}

/** Weekly downloads used for the secondary sort key. An `unknown` count must
 *  not jump ahead of known, larger counts, so it sorts as the lowest possible
 *  value (−1; real counts are ≥ 0). */
function downloadsOf(plot: Plot): number {
  const d = plot.facts.weeklyDownloads;
  return d.known ? d.value : -1;
}

/** Severity rank with `dead` highest, so `dead` plots sort first.
 *  `SEVERITY` ranks `alive` lowest; the graveyard wants the reverse order. */
function severityRank(verdict: Verdict): number {
  return SEVERITY[verdict];
}

/**
 * Compare two plots for graveyard order (Requirement 4.1):
 *   1. more severe verdict first (dead, dying, dormant, alive), then
 *   2. higher weekly downloads first.
 *
 * Returns a negative number when `a` should precede `b`, positive when `b`
 * should precede `a`, and 0 when neither ranks ahead of the other. The 0 case
 * is what makes a stable sort keep the input order between equal-ranked plots
 * (Property 8).
 */
export function comparePlots(a: Plot, b: Plot): number {
  const bySeverity = severityRank(b.verdict.verdict) - severityRank(a.verdict.verdict);
  if (bySeverity !== 0) return bySeverity;

  const byDownloads = downloadsOf(b) - downloadsOf(a);
  if (byDownloads !== 0) return byDownloads;

  return 0;
}

/**
 * Order a list of plots for display. Returns a new array; the input is not
 * mutated. `Array.prototype.sort` is stable (ECMAScript 2019+), so plots that
 * compare equal keep their input order — this is relied on by Property 8 and
 * lets the UI preserve arrival order among equal-ranked tombstones.
 */
export function orderPlots(plots: readonly Plot[]): Plot[] {
  return [...plots].sort(comparePlots);
}
