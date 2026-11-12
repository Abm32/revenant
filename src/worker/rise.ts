// rise: write the crypt record and decide publish/PR actions (task 10.5).
// Contract: see .kiro/specs/revenant-core/design.md ("Worker", rise; "Crypt
// record") and Requirement 8.1, 8.2, 8.3, 8.4, 8.5, 6.6.
//
// `rise` turns a finished trial into a committed crypt record
// (`crypt/<name>@<version>/record.json`) and performs publish/PR only when the
// operator passed the explicit opt-in flags AND the resurrection is allowed.
// The decision of whether a publish/PR may happen is a pure function
// (`publishDecision`, `pullRequestDecision`) so it can be property-tested
// (Property 13: possessed is never publishable). The actions themselves
// (npm publish, gh pr create) go through the injected `Spawner`; tests pass a
// fake and no real publish/PR is attempted.

import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { TrialResult } from "../lib/trial/types";
import type { Spawner, StageLogEntry } from "./types";

/** Status of a finished resurrection (design.md "Crypt record"). */
export type ResurrectionStatus = "risen" | "possessed" | "failed";

/** The committed crypt record shape (design.md). */
export interface CryptRecord {
  corpse: { name: string; version: string };
  risen: { source: string; publishedAs: string | null };
  status: ResurrectionStatus;
  stages: StageLogEntry[];
  trial: TrialResult;
  kiroCliVersion: string;
}

/** Operator opt-ins. Both default to off; neither opt-in means no publish,
 *  push, or PR (Requirement 8.5). */
export interface RiseFlags {
  /** `--publish`: publish the risen package under the configured npm scope. */
  publish?: boolean;
  /** `--open-pr <owner/repo>`: open a PR replacing the dependency. */
  openPr?: string | null;
  /** npm scope to publish under, from the environment/config. */
  npmScope?: string;
}

/** The status of a resurrection derived purely from its trial result: a trial
 *  with one or more possessions is `possessed` (Requirement 8.2). */
export function resurrectionStatus(trial: TrialResult): "risen" | "possessed" {
  return trial.possessions.length > 0 ? "possessed" : "risen";
}

/**
 * Decide whether the risen package may be published. Pure (Property 13).
 *
 * Publication is allowed only when the operator passed the explicit publish
 * opt-in AND the resurrection is not possessed (Requirement 8.2, 8.3). A
 * possessed resurrection is never publishable whatever flags are passed
 * (Requirement 8.2); `status === 'failed'` is likewise never publishable.
 */
export function publishDecision(status: ResurrectionStatus, flags: RiseFlags): boolean {
  return flags.publish === true && status === "risen";
}

/**
 * Decide whether a pull request may be opened. Pure. A PR is opened only when
 * the operator passed `--open-pr <owner/repo>` and the resurrection is not
 * possessed or failed (Requirement 8.4): a PR carries the trial report, and we
 * never propose swapping in a possessed package.
 */
export function pullRequestDecision(status: ResurrectionStatus, flags: RiseFlags): boolean {
  return typeof flags.openPr === "string" && flags.openPr.length > 0 && status === "risen";
}

export interface RiseInput {
  corpse: { name: string; version: string };
  /** Source location of the risen package in the scratch directory (e.g. the
   *  `.morgue/<name>@<version>/risen` dir). This is copied into the crypt so
   *  the committed record is portable; it is never stored as an absolute path
   *  in the record (see the `risen.source` field, which is repo-relative). */
  risenSource: string;
  /** Path to the autopsy markdown in the scratch directory
   *  (`.morgue/<name>@<version>/autopsy.md`). Copied into the crypt when it
   *  exists so the record carries the reverse-written spec. Optional: a failed
   *  resurrection may have none. */
  autopsyPath?: string;
  trial: TrialResult;
  stages: StageLogEntry[];
  kiroCliVersion: string;
  flags: RiseFlags;
  /** Repository root under which `crypt/` lives. */
  repoRoot: string;
}

export interface RiseResult {
  record: CryptRecord;
  recordPath: string;
  published: boolean;
  pullRequestOpened: boolean;
}

/**
 * Write the crypt record and perform any opted-in publish/PR. The publish and
 * PR gates are the pure decisions above; the actions themselves use the
 * injected spawner (npm publish, gh pr create). Returns the record and what was
 * done.
 */
export async function rise(spawn: Spawner, input: RiseInput): Promise<RiseResult> {
  const status = resurrectionStatus(input.trial);

  const mayPublish = publishDecision(status, input.flags);
  const mayOpenPr = pullRequestDecision(status, input.flags);

  let publishedAs: string | null = null;
  if (mayPublish) {
    publishedAs = await publishRisen(spawn, input);
  }
  if (mayOpenPr) {
    await openPullRequest(spawn, input);
  }

  // Copy the risen source (and the autopsy) into the crypt so the committed
  // record is portable: `risen.source` is a repository-relative path, never an
  // absolute path on the machine that ran the resurrection (task 12 extra).
  const cryptDir = cryptDirFor(input.repoRoot, input.corpse);
  const risenCryptDir = copyRisenIntoCrypt(input.risenSource, cryptDir);
  if (input.autopsyPath && existsSync(input.autopsyPath)) {
    cpSync(input.autopsyPath, join(cryptDir, "autopsy.md"));
  }
  // Store the path relative to the repository root with forward slashes so the
  // record reads the same on every machine and OS.
  const relativeSource = toPosix(relative(input.repoRoot, risenCryptDir));

  const record: CryptRecord = {
    corpse: input.corpse,
    risen: { source: relativeSource, publishedAs },
    status,
    stages: input.stages,
    trial: input.trial,
    kiroCliVersion: input.kiroCliVersion,
  };

  const recordPath = writeCryptRecord(input.repoRoot, input.corpse, record);
  return { record, recordPath, published: mayPublish, pullRequestOpened: mayOpenPr };
}

/** The crypt directory for a corpse: `<repoRoot>/crypt/<name>@<version>`. */
function cryptDirFor(repoRoot: string, corpse: { name: string; version: string }): string {
  return join(repoRoot, "crypt", `${corpse.name}@${corpse.version}`);
}

/**
 * Copy the risen package source into `<cryptDir>/risen`, excluding
 * `node_modules` (build output and installed deps must never be committed — see
 * .kiro/steering/structure.md and git-conventions.md). Returns the destination
 * directory. Pure filesystem copy; no process spawn.
 */
function copyRisenIntoCrypt(risenSource: string, cryptDir: string): string {
  const dest = join(cryptDir, "risen");
  mkdirSync(cryptDir, { recursive: true });
  cpSync(risenSource, dest, {
    recursive: true,
    filter: (src) => !isInNodeModules(src),
  });
  return dest;
}

/** True when a path contains a `node_modules` segment. */
function isInNodeModules(path: string): boolean {
  return path.split(sep).includes("node_modules");
}

/** Normalize a path to forward slashes so records are identical across OSes. */
function toPosix(path: string): string {
  return path.split(sep).join("/");
}

/** Write `crypt/<name>@<version>/record.json` and return its path. */
export function writeCryptRecord(
  repoRoot: string,
  corpse: { name: string; version: string },
  record: CryptRecord,
): string {
  const dir = join(repoRoot, "crypt", `${corpse.name}@${corpse.version}`);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "record.json");
  writeFileSync(path, JSON.stringify(record, null, 2) + "\n", "utf8");
  return path;
}

/** Publish the risen package via the injected spawner. Returns the published
 *  name (`<scope>/<name>`) or `null` on a non-zero exit. */
async function publishRisen(spawn: Spawner, input: RiseInput): Promise<string | null> {
  const result = await spawn("npm", {
    args: ["publish", "--access", "public"],
    cwd: input.risenSource,
    timeoutMs: 120_000,
  });
  if (result.code !== 0) return null;
  const scope = input.flags.npmScope;
  const base = input.corpse.name.replace(/^@[^/]+\//, "");
  return scope ? `${scope}/${base}` : base;
}

/** Open a PR on the target repo via the injected spawner (gh). */
async function openPullRequest(spawn: Spawner, input: RiseInput): Promise<void> {
  const repo = input.flags.openPr!;
  await spawn("gh", {
    args: [
      "pr",
      "create",
      "--repo",
      repo,
      "--title",
      `revenant: replace ${input.corpse.name} with risen fork`,
      "--body",
      `Resurrected ${input.corpse.name}@${input.corpse.version}. Trial: ` +
        `${input.trial.inputsRun} inputs, ${input.trial.possessions.length} possessions, ` +
        `${input.trial.exorcisms.length} exorcisms.`,
    ],
    cwd: input.risenSource,
    timeoutMs: 120_000,
  });
}
