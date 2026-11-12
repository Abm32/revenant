// Pure presentation helpers for the graveyard UI.
// Contract: see .kiro/specs/revenant-core/design.md ("Visual encodings: stone
// age (moss) scales with days since last publish; cracks equal advisory count
// (capped); ghost glow scales with log of weekly downloads. Each encoding has a
// text equivalent.") and Requirements 4.2, 4.3 in
// .kiro/specs/revenant-core/requirements.md.
//
// .kiro/steering/product.md, "Theme rule": every visual encoding must carry a
// real data point. So each encoding here is derived from a fact and is paired
// with the text that states the same datum (Requirement 4.3: "express every
// visual distinction … in text as well as in colour or imagery").
//
// These functions are pure (no clock, no I/O) so the encodings can be tested as
// plain data (see .kiro/steering/testing.md).

import type { DependencyFacts, Verdict, VerdictResult } from "./types";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Verdict label and the accessible phrasing used wherever the verdict is
 *  shown. The label is the text equivalent of the colour/imagery, satisfying
 *  Requirement 4.3. */
export const VERDICT_LABEL: Record<Verdict, string> = {
  dead: "Dead",
  dying: "Dying",
  dormant: "Dormant",
  alive: "Alive",
};

/** One short sentence explaining what each verdict means, for the tombstone's
 *  accessible description. */
export const VERDICT_MEANING: Record<Verdict, string> = {
  dead: "deprecated or its source repository is archived",
  dying: "not updated in over two years and has an open advisory",
  dormant: "not updated in over three years",
  alive: "still maintained",
};

/**
 * Moss level encodes staleness: how many whole days since the package's most
 * recent publish, bucketed 0–3. Unknown dates carry no moss and say so.
 *
 *   0  under a year        1  1–2 years        2  2–3 years        3  3+ years
 *
 * `now` is injected so this stays pure (never reads the clock).
 */
export interface MossEncoding {
  /** 0–3, higher means older/mossier; null when the publish date is unknown. */
  level: 0 | 1 | 2 | 3 | null;
  /** Whole days since last publish, or null when unknown. */
  days: number | null;
  /** Text equivalent of the moss, e.g. "last published 900 days ago". */
  text: string;
}

export function mossFor(facts: DependencyFacts, now: Date): MossEncoding {
  const latest = facts.latestPublishedAt;
  if (!latest.known) {
    return { level: null, days: null, text: "last publish date unknown" };
  }
  const then = Date.parse(latest.value);
  if (Number.isNaN(then)) {
    return { level: null, days: null, text: "last publish date unknown" };
  }
  const days = Math.max(0, Math.floor((now.getTime() - then) / MS_PER_DAY));
  const level: 0 | 1 | 2 | 3 = days >= 1095 ? 3 : days >= 730 ? 2 : days >= 365 ? 1 : 0;
  return { level, days, text: `last published ${days} days ago` };
}

/**
 * Cracks encode open advisories: one crack per advisory, capped at 5 so the
 * imagery stays legible. The text always states the true count, not the cap.
 */
export interface CrackEncoding {
  /** Number of cracks to draw (0–5); null when the advisory count is unknown. */
  count: number | null;
  /** True advisory count, uncapped; null when unknown. */
  advisories: number | null;
  text: string;
}

export const MAX_CRACKS = 5;

export function cracksFor(facts: DependencyFacts): CrackEncoding {
  const adv = facts.advisories;
  if (!adv.known) {
    return { count: null, advisories: null, text: "advisories unknown" };
  }
  const advisories = adv.value.length;
  return {
    count: Math.min(advisories, MAX_CRACKS),
    advisories,
    text: advisories === 1 ? "1 open advisory" : `${advisories} open advisories`,
  };
}

/**
 * Ghost glow encodes how much the dead package still haunts the ecosystem:
 * intensity scales with the base-10 log of weekly downloads, bucketed 0–4.
 * A package nobody installs barely glows; a popular corpse glows brightly.
 */
export interface GlowEncoding {
  /** 0–4, higher means more downloads; null when unknown. */
  intensity: 0 | 1 | 2 | 3 | 4 | null;
  /** Weekly downloads, or null when unknown. */
  downloads: number | null;
  text: string;
}

export function glowFor(facts: DependencyFacts): GlowEncoding {
  const d = facts.weeklyDownloads;
  if (!d.known) {
    return { intensity: null, downloads: null, text: "weekly downloads unknown" };
  }
  const downloads = d.value;
  // log10: 0 → 0, 10 → 1, 100 → 2, 1k → 3, 10k → 4, clamped to 4.
  const magnitude = downloads <= 0 ? 0 : Math.floor(Math.log10(downloads));
  const intensity = Math.max(0, Math.min(4, magnitude)) as 0 | 1 | 2 | 3 | 4;
  return {
    intensity,
    downloads,
    text: `${downloads.toLocaleString("en-US")} weekly downloads`,
  };
}

/** The resolved-version publish date as a short human string, or "unknown". */
export function resolvedPublishText(facts: DependencyFacts): string {
  const p = facts.resolvedPublishedAt;
  if (!p.known) return "publish date unknown";
  const t = Date.parse(p.value);
  if (Number.isNaN(t)) return "publish date unknown";
  return new Date(t).toISOString().slice(0, 10);
}

/** Whether a verdict gets a full tombstone (dead/dying) versus a plain plot
 *  (dormant/alive). Requirement 4.2 details tombstones for dead and dying. */
export function isTombstone(verdict: VerdictResult): boolean {
  return verdict.verdict === "dead" || verdict.verdict === "dying";
}

// --- Trial report honesty (task 12.2) ---------------------------------------

/**
 * How honestly to frame a trial's coverage. The core promise
 * (.kiro/steering/product.md) forbids presenting partial verification as full
 * equivalence, so this is computed from the counts rather than guessed in the
 * view: equivalence is only "full" when every function in the surface was
 * exercised AND at least one function was actually verified. A trial that
 * verified nothing is never "full".
 */
export interface TrialCoverage {
  verified: number;
  unverified: number;
  /** verified + unverified: the whole discoverable surface. */
  total: number;
  /** True only when `unverified === 0` and `verified > 0`. */
  fullyVerified: boolean;
}

export function trialCoverage(verified: number, unverified: number): TrialCoverage {
  const v = Math.max(0, Math.floor(verified));
  const u = Math.max(0, Math.floor(unverified));
  return {
    verified: v,
    unverified: u,
    total: v + u,
    fullyVerified: u === 0 && v > 0,
  };
}
