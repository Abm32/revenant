// Pure verdict engine for Revenant.
// Contract: see .kiro/specs/revenant-core/design.md (`src/lib/verdict.ts`)
// and requirements 3.1-3.7 in .kiro/specs/revenant-core/requirements.md.
//
// `verdict(facts, now)` is a deterministic function of the dependency facts
// and the scan time only (Requirement 3.7). It performs no I/O and never
// reads the clock: `now` is always supplied by the caller
// (see .kiro/steering/testing.md, "What must be pure").

import type { DependencyFacts, Known, Reason, Verdict, VerdictResult } from "./types";

/** A package whose most recent publish is at least this many days before the
 *  scan time, and which has an open advisory, is `dying` (Requirement 3.2). */
export const DYING_DAYS = 730;

/** A package whose most recent publish is at least this many days before the
 *  scan time is `dormant` (Requirement 3.3). */
export const DORMANT_DAYS = 1095;

/** Severity order used by the graveyard and by the correctness properties:
 *  alive < dormant < dying < dead (design.md, Property 3). */
export const SEVERITY: Record<Verdict, number> = {
  alive: 0,
  dormant: 1,
  dying: 2,
  dead: 3,
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Which external source each fact came from, for the reason trail
 *  (Requirement 3.5: "each naming the fact and its source"). */
const FACT_SOURCE: Partial<Record<keyof DependencyFacts, string>> = {
  deprecated: "npm-registry",
  repoArchived: "github",
  latestPublishedAt: "npm-registry",
  advisories: "osv",
};

function sourceFor(fact: keyof DependencyFacts): string {
  return FACT_SOURCE[fact] ?? "unknown";
}

/** Whole days from an ISO date string to `now`. Positive when the date is in
 *  the past. Returns null when the date cannot be parsed. */
function daysSince(iso: string, now: Date): number | null {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return null;
  return Math.floor((now.getTime() - then) / MS_PER_DAY);
}

/**
 * Decide a verdict for one dependency.
 *
 * Evaluation order is dead, dying, dormant, alive; the first match wins
 * (design.md). An unknown fact never satisfies a criterion and contributes a
 * reason whose note begins with "unknown:" (Requirement 3.6).
 */
export function verdict(facts: DependencyFacts, now: Date): VerdictResult {
  const reasons: Reason[] = [];

  // --- Requirement 3.1: dead ------------------------------------------------
  // Deprecated message present, OR source repository archived.
  const deprecated = facts.deprecated;
  const repoArchived = facts.repoArchived;

  let dead = false;

  if (deprecated.known) {
    if (deprecated.value !== null) {
      dead = true;
      reasons.push({
        fact: "deprecated",
        source: sourceFor("deprecated"),
        note: `deprecated: ${deprecated.value}`,
      });
    }
  } else {
    reasons.push({
      fact: "deprecated",
      source: sourceFor("deprecated"),
      note: `unknown: ${deprecated.why}`,
    });
  }

  if (repoArchived.known) {
    if (repoArchived.value === true) {
      dead = true;
      reasons.push({
        fact: "repoArchived",
        source: sourceFor("repoArchived"),
        note: "source repository is archived",
      });
    }
  } else {
    reasons.push({
      fact: "repoArchived",
      source: sourceFor("repoArchived"),
      note: `unknown: ${repoArchived.why}`,
    });
  }

  if (dead) {
    return { verdict: "dead", reasons };
  }

  // An invalid scan time means the package age cannot be computed, so the age
  // is unknown: no age-based criterion is satisfied and we note the invalid
  // scan time (Requirement 3.6: unknown never condemns). The dead path above
  // does not depend on `now`, so deprecated/archived still yields dead.
  const nowValid = !Number.isNaN(now.getTime());

  // Age of the package's most recent publish, shared by dying and dormant.
  const latest = facts.latestPublishedAt;
  let ageDays: number | null = null;
  if (!nowValid) {
    reasons.push({
      fact: "latestPublishedAt",
      source: sourceFor("latestPublishedAt"),
      note: `unknown: invalid scan time ${String(now.valueOf())}`,
    });
  } else if (latest.known) {
    ageDays = daysSince(latest.value, now);
    if (ageDays === null) {
      reasons.push({
        fact: "latestPublishedAt",
        source: sourceFor("latestPublishedAt"),
        note: `unknown: unparseable date ${latest.value}`,
      });
    }
  } else {
    reasons.push({
      fact: "latestPublishedAt",
      source: sourceFor("latestPublishedAt"),
      note: `unknown: ${latest.why}`,
    });
  }

  // --- Requirement 3.2: dying ----------------------------------------------
  // Not dead AND latest publish >= 730 days ago AND >= 1 open advisory.
  const advisories = facts.advisories;
  const oldEnoughForDying = ageDays !== null && ageDays >= DYING_DAYS;
  let advisoryCount = 0;
  if (advisories.known) {
    advisoryCount = advisories.value.length;
  } else {
    reasons.push({
      fact: "advisories",
      source: sourceFor("advisories"),
      note: `unknown: ${advisories.why}`,
    });
  }

  if (oldEnoughForDying && advisoryCount > 0) {
    reasons.push({
      fact: "latestPublishedAt",
      source: sourceFor("latestPublishedAt"),
      note: `last publish ${ageDays} days ago (>= ${DYING_DAYS})`,
    });
    reasons.push({
      fact: "advisories",
      source: sourceFor("advisories"),
      note: `${advisoryCount} open advisory(ies)`,
    });
    return { verdict: "dying", reasons };
  }

  // --- Requirement 3.3: dormant --------------------------------------------
  // Not dead/dying AND latest publish >= 1095 days ago.
  const oldEnoughForDormant = ageDays !== null && ageDays >= DORMANT_DAYS;
  if (oldEnoughForDormant) {
    reasons.push({
      fact: "latestPublishedAt",
      source: sourceFor("latestPublishedAt"),
      note: `last publish ${ageDays} days ago (>= ${DORMANT_DAYS})`,
    });
    return { verdict: "dormant", reasons };
  }

  // --- Requirement 3.4: alive ----------------------------------------------
  // None of the above. Reasons may still contain unknown notes (Requirement 3.6).
  return { verdict: "alive", reasons };
}

/** Narrowing helper kept local; avoids importing a type guard elsewhere. */
export function isKnown<T>(k: Known<T>): k is { known: true; value: T } {
  return k.known;
}
