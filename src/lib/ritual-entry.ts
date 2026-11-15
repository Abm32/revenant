// Choosing which source file the Modernize act features in its diff
// (revenant-hardening Requirement 15.11). Contract: see
// .kiro/specs/revenant-hardening/design.md ("Replay and evidence").
//
// The Modernize act must show the package's ENTRY source — corpse index.js vs
// risen index.js — resolved from each side's package.json `main`, NOT whatever
// file happens to have the most changed lines. An earlier version sorted files
// by churn and so featured the risen-only `test.js` (added by the necromancer),
// which is test code, not the behaviour being modernized.
//
// This module is PURE (no I/O): the page reads the committed package.json and
// the diffable files, then this classifies them into the single primary entry
// diff and the secondary diffs, labelling any file that exists on only one side
// as "added by the necromancer" (or "removed"), never presenting it as the main
// diff.

/** The `main` entry a package.json declares, defaulting to Node's own default
 *  of `index.js` when the field is absent or not a string. Pure. Normalises a
 *  leading `./` so it matches a diff file name like `index.js`. */
export function entryFile(packageJson: unknown): string {
  const fallback = "index.js";
  if (typeof packageJson !== "object" || packageJson === null) return fallback;
  const main = (packageJson as Record<string, unknown>).main;
  if (typeof main !== "string" || main.trim() === "") return fallback;
  let file = main.trim().replace(/^\.\//, "");
  // A bare directory `main` (e.g. "./lib") resolves to its index.js in Node;
  // keep the behaviour predictable for the diff view.
  if (!/\.[cm]?js$/.test(file)) file = `${file.replace(/\/$/, "")}/index.js`;
  // Collapse to the base name used by the flat committed diff set.
  return file;
}

/** A diffable source file with its two sides and change counts, as the page
 *  computed them. `onlyOn` records a file that exists on just one side. */
export interface DiffFileInput {
  file: string;
  stat: { added: number; removed: number };
  /** Whether each side has any content. A file present on only one side is
   *  labelled rather than featured. */
  inCorpse: boolean;
  inRisen: boolean;
}

/** The provenance label a one-sided file gets, so the UI never presents it as
 *  the main behavioural diff. */
export type FileOrigin = "both" | "added-by-necromancer" | "removed";

export interface ClassifiedFile extends DiffFileInput {
  origin: FileOrigin;
}

/** The Modernize act's diff selection: the single primary entry diff and the
 *  secondary diffs below it, every one tagged with its origin. */
export interface DiffSelection {
  primary: ClassifiedFile | null;
  secondary: ClassifiedFile[];
}

function originOf(f: DiffFileInput): FileOrigin {
  if (f.inCorpse && f.inRisen) return "both";
  if (!f.inCorpse && f.inRisen) return "added-by-necromancer";
  return "removed";
}

/**
 * Select the primary (entry) diff and the secondary diffs for the Modernize
 * act. The primary is the file matching the corpse's entry (resolved from the
 * corpse package.json `main`), falling back to the risen entry, then to any
 * file present on BOTH sides, and only as a last resort to the first file. A
 * file present on only one side is never the primary — it is labelled in the
 * secondary list — unless it is genuinely the only file available.
 *
 * Pure: inputs are plain data; no I/O, no clock.
 */
export function selectDiffFiles(
  files: readonly DiffFileInput[],
  corpsePackageJson: unknown,
  risenPackageJson: unknown,
): DiffSelection {
  const classified: ClassifiedFile[] = files.map((f) => ({ ...f, origin: originOf(f) }));
  if (classified.length === 0) return { primary: null, secondary: [] };

  const corpseEntry = entryFile(corpsePackageJson);
  const risenEntry = entryFile(risenPackageJson);

  const byName = (name: string) => classified.find((f) => f.file === name);
  const bothSides = classified.filter((f) => f.origin === "both");

  const primary =
    // Prefer the corpse entry present on both sides (the true behavioural diff).
    (byName(corpseEntry)?.origin === "both" ? byName(corpseEntry) : undefined) ??
    (byName(risenEntry)?.origin === "both" ? byName(risenEntry) : undefined) ??
    // Else the corpse/risen entry even if one-sided (a renamed entry), …
    byName(corpseEntry) ??
    byName(risenEntry) ??
    // … else any file on both sides, …
    bothSides[0] ??
    // … else the first file at all (one-sided-only record).
    classified[0]!;

  const secondary = classified.filter((f) => f !== primary);
  return { primary: primary ?? null, secondary };
}
