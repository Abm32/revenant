// Build-time loader for committed crypt records (task 12.1).
// Contract: see .kiro/specs/revenant-core/design.md ("Crypt record") and
// Requirements 4.6, 10.2 in .kiro/specs/revenant-core/requirements.md.
//
// Finished resurrections are committed as JSON under
// `crypt/<name>@<version>/record.json` (there is no database — see
// .kiro/steering/tech.md). The web app reads them at build time: the graveyard
// marks a tombstone risen when a record exists for it (Requirement 4.6), and
// the trial-report page renders a single record (Requirement 7.8). A visitor
// who asks to resurrect a package that already has a record sees the recorded
// result without a new run (Requirement 10.2).
//
// Reading the filesystem is I/O, so it is confined here, at the edge. The two
// pure helpers — `cryptKey` and `risenKeySet` — carry no I/O and are tested
// directly; the directory scan is tested against a temp fixture tree.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { TrialResult } from "./trial/types";
import { advisoryState, type AdvisoryState } from "./advisories";
import { parseRitualLog, type RitualLog } from "./ritual";

/** One stage of a resurrection as stored in the record (mirror of the worker's
 *  stage-log entry; duplicated here so the web app never imports the worker). */
export interface CryptStage {
  stage: "exhume" | "autopsy" | "modernize" | "trial" | "rise";
  startedAt: string;
  endedAt: string;
  outcome: "ok" | "failed";
}

/** The committed crypt record (design.md "Crypt record"). `risen.source` is a
 *  repository-relative path (see the rise stage), so a record is portable. */
export interface CryptRecord {
  corpse: { name: string; version: string };
  risen: { source: string; publishedAs: string | null };
  status: "risen" | "possessed" | "open-advisory" | "failed";
  stages: CryptStage[];
  trial: TrialResult;
  kiroCliVersion: string;
}

/**
 * The equivalence claim a crypt record is permitted to make, derived purely
 * from its trial coverage (revenant-hardening Requirement 6.6, 7.2).
 *
 *   - `"full"`    every function verified with every parameter exercised
 *                 (`coverage.fullyCovered`);
 *   - `"partial"` coverage is present but some function is unverified or some
 *                 parameter was omitted;
 *   - `"unknown"` the record predates this spec and carries no coverage — it is
 *                 treated as unknown, NEVER as full equivalence.
 *
 * A record written before revenant-hardening has no `coverage`, so the only
 * safe default is `"unknown"` (Requirement 7.2: never overstate coverage).
 * Pure: no I/O, no clock.
 */
export function recordEquivalence(record: CryptRecord): "full" | "partial" | "unknown" {
  const coverage = record.trial.coverage;
  if (!coverage) return "unknown";
  return coverage.fullyCovered ? "full" : "partial";
}

/**
 * The advisory state a crypt record reports, derived purely from its advisory
 * accounting (revenant-hardening Requirement 10.8, 10.9):
 *
 *   - `"clear"`   advisories known and every one fixed;
 *   - `"open"`    advisories known but at least one not-fixed;
 *   - `"unknown"` the record carries no accounting (written before this spec,
 *                 or advisory data could not be fetched) — treated as unknown,
 *                 NEVER as clear.
 *
 * A record written before revenant-hardening has no `advisoryAccounting`, so
 * the only safe default is `"unknown"` (Requirement 10.9). Pure.
 */
export function recordAdvisoryState(record: CryptRecord): AdvisoryState {
  const accounting = record.trial.advisoryAccounting;
  if (!accounting) return "unknown";
  return advisoryState(accounting);
}

/**
 * Whether a record is eligible to be published/PR'd, derived purely from its
 * status (revenant-hardening Requirement 10.7, Property 12). Only a `risen`
 * record — every function agreed and every carried advisory fixed — is
 * publishable; `possessed`, `open-advisory`, and `failed` never are.
 */
export function recordPublishable(record: CryptRecord): boolean {
  return record.status === "risen";
}

/** The directory key for a corpse: `<name>@<version>`. Pure. Used both to find
 *  a record on disk and to match a scanned dependency to its record. */
export function cryptKey(name: string, version: string): string {
  return `${name}@${version}`;
}

/**
 * The set of `name@version` keys that have a crypt record. Pure over the given
 * records. The graveyard uses it to mark tombstones risen (Requirement 4.6)
 * without re-reading the disk per tombstone.
 */
export function risenKeySet(records: readonly CryptRecord[]): Set<string> {
  return new Set(records.map((r) => cryptKey(r.corpse.name, r.corpse.version)));
}

/** Validate the minimum shape of a parsed record. Keeps a malformed or partial
 *  file from being surfaced as a real resurrection. */
function isCryptRecord(value: unknown): value is CryptRecord {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  const corpse = r.corpse as Record<string, unknown> | undefined;
  const risen = r.risen as Record<string, unknown> | undefined;
  return (
    typeof corpse?.name === "string" &&
    typeof corpse?.version === "string" &&
    typeof risen?.source === "string" &&
    typeof r.status === "string" &&
    typeof r.trial === "object" &&
    r.trial !== null
  );
}

/** Default crypt directory: `<repoRoot>/crypt`. The repo root is the process
 *  working directory at build time. */
export function defaultCryptDir(): string {
  return join(process.cwd(), "crypt");
}

/**
 * Read every committed crypt record under `cryptDir`. Returns an empty list
 * when the directory is absent (fresh checkout with no resurrections yet).
 * Subdirectories without a readable, valid `record.json` are skipped rather
 * than throwing, so one bad record never breaks the whole build.
 */
export function loadCryptRecords(cryptDir: string = defaultCryptDir()): CryptRecord[] {
  if (!existsSync(cryptDir)) return [];

  const records: CryptRecord[] = [];
  for (const entry of readdirSync(cryptDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const recordPath = join(cryptDir, entry.name, "record.json");
    if (!existsSync(recordPath)) continue;
    try {
      const parsed: unknown = JSON.parse(readFileSync(recordPath, "utf8"));
      if (isCryptRecord(parsed)) records.push(parsed);
    } catch {
      // Unreadable or invalid JSON: skip this plot rather than fail the build.
    }
  }
  // Stable order: dead/possessed interest first is not meaningful here, so sort
  // by key for deterministic output across machines.
  records.sort((a, b) =>
    cryptKey(a.corpse.name, a.corpse.version).localeCompare(
      cryptKey(b.corpse.name, b.corpse.version),
    ),
  );
  return records;
}

/**
 * Find one crypt record by corpse name and version, or `null` when none is
 * committed. Used by the trial-report page and by the resurrect-request path
 * (Requirement 10.2, 10.3).
 */
export function findCryptRecord(
  name: string,
  version: string,
  cryptDir: string = defaultCryptDir(),
): CryptRecord | null {
  const recordPath = join(cryptDir, cryptKey(name, version), "record.json");
  if (!existsSync(recordPath)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(recordPath, "utf8"));
    return isCryptRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Read and parse `crypt/<name>@<version>/ritual.json`, or return `null` when it
 * is absent, unreadable, or malformed (revenant-hardening Requirement 15.5).
 * NEVER throws: a bad or missing ritual log degrades to "no replay available"
 * rather than crashing the page that would show it. The parse is the pure,
 * tolerant `parseRitualLog`; the filesystem read is confined here at the edge.
 */
export function loadRitualLog(
  name: string,
  version: string,
  cryptDir: string = defaultCryptDir(),
): RitualLog | null {
  const path = join(cryptDir, cryptKey(name, version), "ritual.json");
  if (!existsSync(path)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return parseRitualLog(parsed);
  } catch {
    return null;
  }
}

/** Whether a committed corpse source directory exists for the record, so the
 *  UI can offer a real corpse-vs-risen diff (Requirement 15.6). Pure read. */
export function hasCorpseSource(
  name: string,
  version: string,
  cryptDir: string = defaultCryptDir(),
): boolean {
  return existsSync(join(cryptDir, cryptKey(name, version), "corpse"));
}

/** One file available for a corpse-vs-risen diff: the committed corpse text and
 *  the risen text for the same relative path. Either side may be empty when the
 *  file exists on only one side. */
export interface SourceDiffFile {
  file: string;
  corpse: string;
  risen: string;
}

/** The source files to diff, by extension — the corpse's own code, not docs or
 *  type declarations (those add noise to a behavioural diff). */
const DIFFABLE = /\.(js|cjs|mjs)$/;

/**
 * Read the corpse-vs-risen source files for a record so the trial report can
 * draw a real diff (Requirement 15.11). Reads the committed `corpse/` and
 * `risen/` directories (top level only, skipping metadata the necromancer adds
 * like `advisories.json`/`exorcisms.json`/`RESURRECTION.md`). Returns an empty
 * list when no corpse source was committed (license did not permit it) or the
 * directories are absent — never throws. The filesystem read is confined here.
 */
export function loadSourceDiff(
  name: string,
  version: string,
  cryptDir: string = defaultCryptDir(),
): SourceDiffFile[] {
  const base = join(cryptDir, cryptKey(name, version));
  const corpseDir = join(base, "corpse");
  const risenDir = join(base, "risen");
  if (!existsSync(corpseDir)) return [];

  const names = new Set<string>();
  const collect = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && DIFFABLE.test(entry.name)) names.add(entry.name);
    }
  };
  collect(corpseDir);
  collect(risenDir);

  const files: SourceDiffFile[] = [];
  for (const file of [...names].sort()) {
    const corpse = readTextOrEmpty(join(corpseDir, file));
    const risen = readTextOrEmpty(join(risenDir, file));
    // Only show files that actually appear on at least one side with content.
    if (corpse === "" && risen === "") continue;
    files.push({ file, corpse, risen });
  }
  return files;
}

function readTextOrEmpty(path: string): string {
  try {
    return existsSync(path) ? readFileSync(path, "utf8") : "";
  } catch {
    return "";
  }
}
