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

/** The resolved-version publish date as a short human string, or "unknown".
 *  This is the date the version the project actually depends on was published
 *  — NOT the package's newest version. Shown under the label
 *  "This version published". */
export function resolvedPublishText(facts: DependencyFacts): string {
  const p = facts.resolvedPublishedAt;
  if (!p.known) return "publish date unknown";
  const t = Date.parse(p.value);
  if (Number.isNaN(t)) return "publish date unknown";
  return new Date(t).toISOString().slice(0, 10);
}

/** The package's newest-version publish date as a short human string, or
 *  "unknown". This is the whole package's last publish, which may be far more
 *  recent than the resolved version the project depends on. Shown under the
 *  label "Package last published" so it never implies the dependency itself is
 *  fresh. */
export function latestPublishText(facts: DependencyFacts): string {
  const p = facts.latestPublishedAt;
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

// --- Death mark (arch cross + year, hardening Requirement 12) ---------------
//
// The death mark is the engraved cross (†) and the death year on a tombstone's
// arch. It is a visual encoding and, by the .kiro/steering/product.md theme
// rule, must carry a true datum: *this package has died*. Only `dead` and
// `dying` carry that meaning. An `alive` package has not died, and a `dormant`
// one (inactive, not confirmed dead) has not either — so the allowed set is
// exactly { dead, dying }, matching `isTombstone`. The earlier untruthful bug
// (react † 2024) came from carving the mark on every stone regardless of
// verdict; keeping the rule in this one pure helper pins it with a property
// test so it can never drift back.

/** The verdicts for which a death mark is truthful. Single source of truth,
 *  shared in spirit with `isTombstone`. */
export const DEATH_MARK_VERDICTS: readonly Verdict[] = ["dead", "dying"];

export interface DeathMark {
  /** The engraved line for the arch, e.g. "† 2024" or "† year unknown". */
  text: string;
  /** The four-digit death year, or null when the resolved date is unknown
   *  (Requirement 12.3: the mark still shows, bearing "year unknown"). */
  year: number | null;
}

/**
 * The death mark for a stone, or `null` when none should be engraved.
 *
 * A death mark is produced IF AND ONLY IF the verdict is in the allowed set
 * { dead, dying } (Requirement 12.1); it is never produced for `alive`
 * (Requirement 12.1) nor for `dormant` (Requirement 12.2). When the verdict is
 * in the set but the resolved version's year is unknown, the mark still bears
 * the cross and an explicit "year unknown" rather than inventing a year
 * (Requirement 12.3).
 *
 * Pure: it consults only the verdict and the facts (via the pure
 * `deathYear`), reads no clock, and does no I/O (Requirement 12.6).
 */
export function deathMarkFor(verdict: Verdict, facts: DependencyFacts): DeathMark | null {
  if (!DEATH_MARK_VERDICTS.includes(verdict)) return null;
  const year = deathYear(facts);
  return { year, text: year !== null ? `† ${year}` : "† year unknown" };
}

// --- Engraving helpers (arch area of the stele) -----------------------------
//
// The arched top of a tombstone is reserved for the package name and an
// engraved death year (the banner engraves "left-pad † 2018"). The name can be
// arbitrarily long (scoped names like `@babel/plugin-transform-runtime`), so it
// is truncated with an ellipsis for the carved line while the full name is kept
// for the element's `title`/accessible name. These are pure string helpers so
// the truncation rule is pinned by tests and never drifts.

/** The four-digit year the depended-on version was published — the engraving
 *  must describe the resolved version the project actually depends on, not the
 *  package's newest release. Using the resolved version's publish date keeps
 *  the engraving truthful: a project pinned to an old, deprecated version is
 *  engraved with that version's year even if the package shipped a release last
 *  month. `null` when the resolved version's publish date is unknown or
 *  unparseable, so the engraving omits the year honestly rather than inventing
 *  one (the caller carves nothing instead of a guess). */
export function deathYear(facts: DependencyFacts): number | null {
  const resolved = facts.resolvedPublishedAt;
  if (!resolved.known) return null;
  const t = Date.parse(resolved.value);
  if (Number.isNaN(t)) return null;
  return new Date(t).getUTCFullYear();
}

// --- Graveyard scene depth (task 9.1) ---------------------------------------

/**
 * Scene depth places a plot in a front/back row of the night-graveyard scene
 * (Requirement 9.2: every visual encoding carries data; 9.6: no decoration
 * that encodes nothing).
 *
 * Depth is a pure function of the plot's position in the already-ordered list
 * (`orderPlots`, Requirement 4.1): the list is sorted most-severe/most-haunting
 * first, so the earliest plots stand in the front row where they read largest
 * and brightest, and later plots recede. Depth therefore re-states the sort
 * ranking — the datum is the plot's rank — rather than being arbitrary.
 *
 * Rows cycle so the scene forms staggered ranks: index 0 → front, 1 → back,
 * 2 → front, 3 → back, … This keeps the most prominent plot in front while
 * spreading the rest across depth. The function reads no clock and does no I/O.
 */
export const SCENE_ROWS = 2;

export interface SceneDepth {
  /** Row 0 is the front (nearest, largest); higher rows recede. */
  row: number;
  /** 0 (front) … 1 (farthest): a normalized depth for scaling/dimming. */
  depth: number;
  /** Relative scale for the silhouette, 1 at the front, smaller behind. */
  scale: number;
  /** Text equivalent of the depth, so the placement is never image-only. */
  text: string;
}

/**
 * Depth for the plot at `index` in the ordered list. `rows` defaults to
 * `SCENE_ROWS`; a caller may pass fewer when there are fewer plots. Negative or
 * fractional indices are floored and clamped to 0 so the function is total.
 */
export function sceneDepthFor(index: number, rows: number = SCENE_ROWS): SceneDepth {
  const totalRows = Math.max(1, Math.floor(rows));
  const i = Math.max(0, Math.floor(index));
  const row = i % totalRows;
  // Normalize so the front row is 0 and the back row is 1 (a single row is 0).
  const depth = totalRows === 1 ? 0 : row / (totalRows - 1);
  // Recede by at most 12% so far stones stay legible at phone width
  // (Requirement 9.5); the shrink is small and still reinforces the ranking.
  const scale = 1 - depth * 0.12;
  const text = row === 0 ? "front row" : `row ${row + 1} of ${totalRows}`;
  return { row, depth, scale, text };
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

// --- Summary strip figures (revenant-hardening Requirement 14.4, 14.12) ------
//
// The summary strip above the graveyard shows the verdict counts and the worst
// advisories. The theme rule (.kiro/steering/product.md) forbids a decorative
// or invented number, so the figures are computed here as pure functions of the
// scanned plots — never guessed in the view. Both read no clock and do no I/O,
// and are total (an empty list yields all-zero counts / an empty worst list).
// Inputs are typed structurally so this module keeps no import of the UI's
// `Plot` type.

/** The count of plots in each verdict bucket plus the grand total. `scanned`
 *  equals the number of plots, so `dead + dying + dormant + alive === scanned`
 *  for any list (every plot has exactly one verdict). */
export interface VerdictTally {
  scanned: number;
  dead: number;
  dying: number;
  dormant: number;
  alive: number;
}

/**
 * Tally the plots by verdict for the live scan counters and the summary strip.
 * Pure: it reads only each plot's verdict. Every ticker figure in the UI is one
 * of these true counts, so no counter can show an invented number.
 */
export function tallyVerdicts(
  plots: readonly { verdict: { verdict: Verdict } }[],
): VerdictTally {
  const tally: VerdictTally = { scanned: 0, dead: 0, dying: 0, dormant: 0, alive: 0 };
  for (const plot of plots) {
    tally.scanned += 1;
    tally[plot.verdict.verdict] += 1;
  }
  return tally;
}

/** One dependency's advisory headline for the summary strip. `advisories` is
 *  the true open-advisory count for the resolved version. */
export interface AdvisorySummary {
  name: string;
  version: string;
  advisories: number;
}

/** Default number of worst-advisory entries shown in the summary strip. */
export const WORST_ADVISORIES_LIMIT = 3;

/**
 * The dependencies carrying the most open advisories, for the summary strip,
 * ordered by advisory count descending then by name ascending (a stable,
 * total order), and capped at `limit`. Only dependencies with at least one
 * advisory are included, so the strip never shows a "worst" entry that has no
 * advisory. An unknown advisory count is treated as zero (and therefore
 * excluded), so a figure is never invented from missing data.
 *
 * Pure: reads only the facts, no clock, no I/O.
 */
export function worstAdvisories(
  plots: readonly { facts: DependencyFacts }[],
  limit: number = WORST_ADVISORIES_LIMIT,
): AdvisorySummary[] {
  const cap = Math.max(0, Math.floor(limit));
  const rows: AdvisorySummary[] = [];
  for (const { facts } of plots) {
    const adv = facts.advisories;
    const count = adv.known ? adv.value.length : 0;
    if (count > 0) {
      rows.push({ name: facts.name, version: facts.resolvedVersion, advisories: count });
    }
  }
  rows.sort((a, b) => (b.advisories - a.advisories) || a.name.localeCompare(b.name));
  return rows.slice(0, cap);
}

// --- copy-paste fix: overrides snippet (revenant-hardening Requirement 15.14) ---

/** The minimum of a crypt record `overridesSnippet` reads. Typed structurally
 *  so `presentation.ts` stays free of a worker import. */
export interface OverridesRecord {
  corpse: { name: string; version: string };
  risen: { publishedAs: string | null };
}

/** The result of asking for a package.json `overrides` snippet for a risen
 *  package. Either a real snippet (the risen build is published) or an honest
 *  statement that nothing is published yet. */
export type OverridesResult =
  | { published: true; snippet: string }
  | { published: false; reason: string };

/**
 * The `package.json` `overrides` snippet that swaps a dead dependency for the
 * risen build, produced ONLY when `record.risen.publishedAs` is set
 * (revenant-hardening Requirement 15.14). While nothing is published the
 * snippet cannot point anywhere real, so this returns `published: false` with a
 * one-line reason instead of inventing a package name. Pure: no I/O, no clock.
 */
export function overridesSnippet(record: OverridesRecord): OverridesResult {
  const publishedAs = record.risen.publishedAs;
  if (!publishedAs) {
    return {
      published: false,
      reason: "The risen build is not published yet, so there is no package to override to.",
    };
  }
  // `publishedAs` is `<scope>/<basename>@<version>` when written by the
  // publish-risen path (revenant-hardening Requirement 16.9), so it already
  // pins the version. A value without a trailing `@<version>` (an older record)
  // falls back to `@latest`. The leading scope `@` is not a version separator,
  // so look only after the last `/`.
  const slash = publishedAs.lastIndexOf("/");
  const tail = slash >= 0 ? publishedAs.slice(slash + 1) : publishedAs;
  const target = tail.includes("@") ? `npm:${publishedAs}` : `npm:${publishedAs}@latest`;
  const snippet = JSON.stringify(
    { overrides: { [record.corpse.name]: target } },
    null,
    2,
  );
  return { published: true, snippet };
}

/** The exact local command that resurrects a package with the worker
 *  (revenant-hardening Requirement 15.12). Pure; the version is passed through
 *  verbatim so the command targets the scanned version. */
export function resurrectCommand(name: string, version: string): string {
  return `npm run resurrect -- ${name}@${version}`;
}

/** The npm registry page URL for a published scoped name. Pure. `publishedAs`
 *  is `<scope>/<basename>@<version>` (revenant-hardening Requirement 16.9); the
 *  registry page is keyed by the name without the version, so strip a trailing
 *  `@<version>` (never the leading scope `@`). Returns `null` when nothing is
 *  published. */
export function npmPackageUrl(publishedAs: string | null): string | null {
  if (!publishedAs) return null;
  const slash = publishedAs.lastIndexOf("/");
  const tail = slash >= 0 ? publishedAs.slice(slash + 1) : publishedAs;
  const atInTail = tail.lastIndexOf("@");
  const name =
    atInTail > 0 ? publishedAs.slice(0, slash + 1 + atInTail) : publishedAs;
  return `https://www.npmjs.com/package/${name}`;
}
