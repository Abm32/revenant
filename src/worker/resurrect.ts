// resurrect CLI: wire every worker stage with the stage log (task 10.7).
// Contract: see .kiro/specs/revenant-core/design.md ("Worker", CLI entry) and
// Requirement 6.4, 6.6.
//
// Usage:
//   npm run resurrect -- <name>@<version-or-range> [--seed N]
//                        [--open-pr <owner/repo>] [--record-failures]
//
// Publishing is NOT done here; use `npm run publish-risen` (Requirement 16).
//
// Pipeline order (design.md): exhume -> autopsy -> modernize -> trial -> rise.
// Each stage runs inside `StageLog.run`, which records start/end/outcome
// (Requirement 6.6) and rethrows on failure so the pipeline stops and leaves
// the corpse untouched (Requirement 6.4). On a `StageError` the CLI prints the
// failing stage and its captured output and exits non-zero; it writes a
// `failed` crypt record only when `--record-failures` is passed (design.md
// "Error handling").
//
// Every process spawn goes through an injected `Spawner`; the default is the
// real `nodeSpawner`, but `runResurrection` takes it as an argument so tests
// pass a fake and never run kiro-cli, npm, git, or gh.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Dep, DependencyFacts } from "../lib/types";
import { collectFacts as defaultCollectFacts } from "../lib/sources/index";
import { fetchAdvisoryRecords as defaultFetchAdvisoryRecords } from "../lib/sources/index";
import { trial as runTrialHarness, type OracleSpec } from "../lib/trial/index";
import type { TrialResult } from "../lib/trial/types";
import type { Exorcism } from "../lib/trial/types";
import {
  applyOracleResults,
  type AdvisoryAccounting,
  type AdvisoryRecord,
} from "../lib/advisories";
import { firstFixedVersion } from "../lib/oracle";
import type { Known } from "../lib/types";
import { prepareScratchAgents } from "./agents";
import { autopsy } from "./autopsy";
import { exhume, type FetchLike } from "./exhume";
import { modernize, MAX_REPAIR_ROUNDS, type DriftCounterexample, type OracleSourceRef } from "./modernize";
import { probeExports } from "../lib/trial/exports";
import { parseSurface } from "../lib/trial/surface";
import { rise, writeCryptRecord, writeRitualLog, type CryptRecord, type RiseFlags } from "./rise";
import { kiroCliVersion } from "./run-kiro";
import { nodeSpawner, StageLog } from "./spawn";
import { StageError, type Spawner, type StageName } from "./types";
import { RitualRecorder } from "../lib/ritual-recorder";

type StageNameT = StageName;

export interface ResurrectArgs {
  name: string;
  range: string;
  seed: number;
  flags: RiseFlags;
  recordFailures: boolean;
  /** Modernize time budget in milliseconds, from `--modernize-timeout-min N`
   *  (revenant-hardening Requirement 17.5). Absent means the modernize stage
   *  uses `DEFAULT_MODERNIZE_TIMEOUT_MS`. */
  modernizeTimeoutMs?: number;
}

/** One-line usage, shared by the help flag and error messages. */
export const USAGE =
  "usage: resurrect <name>@<version> [--seed N] [--open-pr owner/repo] [--record-failures] [--modernize-timeout-min N]";

/** Parse `<name>@<version> [--seed N] [--open-pr owner/repo]
 *  [--record-failures] [--modernize-timeout-min N]`. Scoped names
 *  (`@scope/pkg@1.2.3`) are handled by splitting on the last `@`. Throws on a
 *  missing spec or an invalid option value. Pure. */
export function parseArgs(argv: string[]): ResurrectArgs {
  const positional: string[] = [];
  const flags: RiseFlags = {};
  let seed = 0;
  let recordFailures = false;
  let modernizeTimeoutMs: number | undefined;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--publish") {
      // Publishing was removed from the resurrection run (Requirement 16.10):
      // it has one home, `npm run publish-risen`, which publishes the
      // already-verified build from the crypt via a staged, scoped copy.
      throw new Error(
        "--publish was removed: run `npm run publish-risen -- <name>@<version> --scope @you` instead",
      );
    } else if (a === "--open-pr") {
      flags.openPr = argv[++i] ?? null;
    } else if (a === "--seed") {
      const n = Number(argv[++i]);
      if (!Number.isFinite(n)) throw new Error("--seed requires a number");
      seed = n;
    } else if (a === "--modernize-timeout-min") {
      // Minutes, validated as a positive finite number before any stage runs
      // (revenant-hardening Requirement 17.5): a missing, non-numeric, zero, or
      // negative value is rejected here, so a bad budget never reaches spawn.
      const raw = argv[++i];
      const minutes = Number(raw);
      if (raw === undefined || !Number.isFinite(minutes) || minutes <= 0) {
        throw new Error("--modernize-timeout-min requires a positive number of minutes");
      }
      modernizeTimeoutMs = minutes * 60_000;
    } else if (a === "--record-failures") {
      recordFailures = true;
    } else if (a.startsWith("--")) {
      throw new Error(`unknown flag: ${a}`);
    } else {
      positional.push(a);
    }
  }

  const spec = positional[0];
  if (!spec) {
    throw new Error(USAGE);
  }
  const at = spec.lastIndexOf("@");
  if (at <= 0) {
    throw new Error(`expected <name>@<version>, got: ${spec}`);
  }
  const name = spec.slice(0, at);
  const range = spec.slice(at + 1);

  return { name, range, seed, flags, recordFailures, modernizeTimeoutMs };
}

export interface ResurrectDeps {
  spawn?: Spawner;
  fetchImpl?: FetchLike;
  /** Repository root (where `crypt/` and `.morgue/` live). */
  repoRoot?: string;
  /** Inputs per function for the trial (defaults to the harness default). */
  numRuns?: number;
  /** Clock, injectable for deterministic stage-log timestamps in tests. */
  now?: () => Date;
  /** Fact collection seam. Defaults to the real `collectFacts`; tests inject a
   *  fake so the pipeline runs without the network. */
  collectFacts?: (dep: Dep, now: Date) => Promise<DependencyFacts>;
  /** Advisory-record collection seam (revenant-hardening Requirement 10.1).
   *  Defaults to the real OSV `fetchAdvisoryRecords`; tests inject a fake so
   *  the pipeline carries advisories without hitting the network. */
  fetchAdvisoryRecords?: (name: string, version: string) => Promise<Known<AdvisoryRecord[]>>;
  /** Scratch-agent preparation seam. Defaults to the real
   *  `prepareScratchAgents`; tests inject a no-op because their fake spawner
   *  does not run kiro-cli and their repoRoot has no `.kiro/agents`. */
  prepareAgents?: (repoRoot: string, scratchDir: string) => void;
}

export interface ResurrectOutcome {
  status: CryptRecord["status"];
  recordPath: string;
  trial?: TrialResult;
  /** Coroner attempts used by the autopsy reconciliation loop (Requirement
   *  3.5). Absent on a failure before the autopsy stage completed. */
  coronerAttempts?: number;
  /** Ground-truth function exports the autopsy reconciled against. */
  groundTruthExports?: { name: string; arity: number }[];
}

/**
 * Run the full resurrection pipeline for one package. Collects the corpse facts
 * (tarball, integrity, license), then runs each stage through the stage log,
 * and finally writes the crypt record. Returns the outcome. Throws `StageError`
 * when a stage fails and `--record-failures` was not requested; the caller
 * (main) turns that into a non-zero exit.
 */
export async function runResurrection(
  args: ResurrectArgs,
  deps: ResurrectDeps = {},
): Promise<ResurrectOutcome> {
  const spawn = deps.spawn ?? nodeSpawner;
  const repoRoot = deps.repoRoot ?? process.cwd();
  const now = deps.now ?? (() => new Date());
  const collectFacts = deps.collectFacts ?? defaultCollectFacts;
  const fetchAdvisoryRecords = deps.fetchAdvisoryRecords ?? defaultFetchAdvisoryRecords;
  const prepareAgents = deps.prepareAgents ?? prepareScratchAgents;

  const dep: Dep = { name: args.name, range: args.range };
  const facts = await collectFacts(dep, now());

  const version = facts.resolvedVersion;
  const scratchDir = join(repoRoot, ".morgue", `${args.name}@${version}`);
  mkdirSync(scratchDir, { recursive: true });

  // Make the coroner/necromancer agents discoverable from the scratch dir,
  // which is the working directory for the kiro-cli stages (see agents.ts).
  prepareAgents(repoRoot, scratchDir);

  const license = facts.license.known ? facts.license.value : null;

  const log = new StageLog();
  const corpse = { name: args.name, version };

  // The ritual recorder builds a truthful run log AS the run happens
  // (revenant-hardening Requirement 15). Its clock is the injected `now`, so
  // ritual timestamps and stage-log timestamps share one clock and tests stay
  // deterministic. A thin `stage` wrapper records stage-started/finished around
  // each `log.run`, recording the real duration even when a stage fails.
  const recorder = new RitualRecorder(() => now().getTime());
  recorder.runStarted(corpse, args.seed);

  const stage = async <T>(name: StageNameT, body: () => Promise<T>): Promise<T> => {
    const t0 = now().getTime();
    recorder.stageStarted(name);
    try {
      const result = await log.run(name, body, now);
      recorder.stageFinished(name, now().getTime() - t0, "ok");
      return result;
    } catch (err) {
      recorder.stageFinished(name, now().getTime() - t0, "failed");
      throw err;
    }
  };

  try {
    await stage("exhume", () =>
      exhume(
        {
          name: args.name,
          resolvedVersion: version,
          tarballUrl: facts.tarballUrl,
          integrity: facts.integrity,
          license,
          scratchDir,
        },
        deps.fetchImpl,
      ),
    );

    // The autopsy now reconciles the coroner surface against the ground-truth
    // exports and reports how many coroner attempts it took and the final
    // reconciliation (revenant-hardening Requirement 3.5). The `onAttempt`
    // observer records the coroner surface and each reconciliation round into
    // the ritual log as the autopsy happens (Requirement 15.2).
    const { surfaceJson, autopsyPath, attempts: coronerAttempts, groundTruth } =
      await stage("autopsy", () =>
        autopsy(spawn, scratchDir, {
          onAttempt: ({ round, surface, reconciliation }) => {
            if (surface) {
              recorder.coronerSurface(
                surface.exports.map((e) => ({ name: e.name, params: e.params })),
              );
            }
            if (reconciliation && !reconciliation.ok) {
              recorder.reconciliation(round, [
                ...reconciliation.missing.map((name) => ({
                  kind: "missing" as const,
                  name,
                  detail: "export present in the corpse but absent from the coroner surface",
                })),
                ...reconciliation.extra.map((name) => ({
                  kind: "extra" as const,
                  name,
                  detail: "surface entry names an export the corpse does not expose",
                })),
                ...reconciliation.arityMismatch.map((m) => ({
                  kind: "arityMismatch" as const,
                  name: m.name,
                  detail: `declared arity ${m.surface}, corpse arity ${m.truth}`,
                })),
              ]);
            }
          },
        }),
      );

    const advisories: Known<AdvisoryRecord[]> = await fetchAdvisoryRecords(
      args.name,
      version,
    );

    // Resolve and exhume the upstream fixed version the advisories name, so the
    // necromancer can port the real fix and the trial can check the claim
    // against it (revenant-hardening Requirement 11.1, 11.2). Any failure here
    // degrades to "no oracle" and is recorded; it is never treated as evidence
    // the fix is correct (Requirement 11.3).
    const oracle = await prepareOracle({
      name: args.name,
      corpseVersion: version,
      advisories,
      scratchDir,
      corpseDir: join(scratchDir, "corpse"),
      surfaceJson,
      collectFacts,
      fetchImpl: deps.fetchImpl,
      now,
    });

    // Modernize, then trial — in a bounded repair loop (revenant-hardening
    // Requirement 13.4, 13.5). The first round is an ordinary modernize. When
    // the trial reports possessions (which, after the justification check,
    // include drift — a divergence a declared exorcism matched on an input the
    // advisory did not make the corpse vulnerable on), the drift
    // counterexamples are fed back to the necromancer, which must restore
    // corpse behaviour on exactly those inputs while keeping the security fix,
    // and the trial re-runs. At most MAX_REPAIR_ROUNDS extra rounds run; if
    // possessions remain the resurrection is recorded truthfully as possessed,
    // never relabelled (Requirement 13.5). Each round reuses the existing
    // `modernize`/trial stage functions and the same stage log.
    let risenDir = "";
    let exorcisms: Exorcism[] = [];
    let advisoryAccounting: AdvisoryAccounting = { known: false, why: "modernize not run" };
    let trialResult: TrialResult | undefined;

    for (let round = 0; round <= MAX_REPAIR_ROUNDS; round++) {
      const repair: DriftCounterexample[] =
        round === 0 || !trialResult
          ? []
          : trialResult.possessions.map((p) => ({
              fn: p.fn,
              input: p.input,
              corpse: p.corpse.kind === "return" ? p.corpse.value : null,
              risen: p.risen.kind === "return" ? p.risen.value : null,
            }));

      recorder.necromancerRound(round, round === 0 ? "modernize" : "repair");

      const modernizeResult = await stage("modernize", async () =>
        modernize(spawn, scratchDir, advisories, {
          oracleSources: oracle.sources,
          ...(args.modernizeTimeoutMs !== undefined
            ? { timeoutMs: args.modernizeTimeoutMs }
            : {}),
          ...(repair.length > 0 ? { repair } : {}),
        }),
      );
      risenDir = modernizeResult.risenDir;
      exorcisms = modernizeResult.exorcisms;
      advisoryAccounting = modernizeResult.advisoryAccounting;

      // Build the oracle spec for the trial: map each advisory the necromancer
      // claimed `fixed` to its affected export and witnesses (from the
      // exorcisms that name the advisory id), so the trial can compare risen
      // against the upstream fixed version on exactly those exports
      // (Requirement 11.4-11.6).
      const oracleSpec = buildOracleSpec(oracle, advisoryAccounting, exorcisms);

      // Advisory ids this resurrection carries, so the trial can tell an
      // advisory-backed exorcism (subject to the vulnerability gate) from a
      // non-advisory one (revenant-hardening Requirement 13.1).
      const advisoryIds = advisories.known ? advisories.value.map((a) => a.id) : [];

      trialResult = await stage("trial", () =>
        runTrialHarness(
          join(scratchDir, "corpse"),
          risenDir,
          surfaceJson,
          exorcisms,
          { seed: args.seed, numRuns: deps.numRuns, advisoryIds, recorder },
          oracleSpec,
        ),
      );

      // Record which possessions this round's trial still found, so the
      // recorder can mark earlier possessions repaired in this round
      // (revenant-hardening Requirement 15.2) — the "which round fixed it" fact
      // is captured as the loop advances, not reconstructed afterwards.
      recorder.markRepairedExcept(
        round,
        trialResult.possessions.map((p) => ({ fn: p.fn, input: p.input })),
      );

      // Clean trial (no possessions): nothing to repair, stop here.
      if (trialResult.possessions.length === 0) break;
      // Possessions remain and the repair budget is exhausted: leave the
      // result as-is; `resurrectionStatus` records it possessed.
    }

    // trialResult is always set: the loop runs at least once.
    const finalTrial = trialResult!;

    // The pipeline — not the necromancer — decides every `fixed` disposition
    // from the upstream-oracle evidence (Requirement 11.7, 11.8). A `fixed`
    // claim with a surviving attack input becomes `not-fixed`; a `fixed` claim
    // with no oracle becomes `fix-claimed-unverified`. Either way the
    // resurrection is no longer advisory-clear, so it is never publishable.
    const checkedAccounting = reviseAccounting(advisoryAccounting, finalTrial.oracleResults);

    // Carry the autopsy's reconciliation evidence into the trial result so the
    // crypt record records how the surface was established (revenant-hardening
    // Requirement 3.5, 2.4). The trial itself does not run the coroner, so
    // these fields are attached here where both sources are in scope.
    const trialWithProvenance: TrialResult = {
      ...finalTrial,
      coronerAttempts,
      groundTruthExports: groundTruth.exports,
      advisoryAccounting: checkedAccounting,
    };

    // Record one exorcism event per declared exorcism, resolving its advisory
    // id from the ids this resurrection carries (revenant-hardening 15.2).
    const version_ = await kiroCliVersion(spawn, scratchDir);
    const carriedIds = advisories.known ? advisories.value.map((a) => a.id) : [];
    for (const ex of exorcisms) {
      const advisoryId = carriedIds.find((id) => ex.reason.includes(id)) ?? null;
      recorder.exorcism(ex.fn, ex.reason, advisoryId);
    }

    const riseResult = await stage("rise", () =>
      rise(spawn, {
        corpse,
        risenSource: risenDir,
        corpseSource: join(scratchDir, "corpse"),
        corpseLicense: license,
        autopsyPath,
        trial: trialWithProvenance,
        stages: log.toArray(),
        kiroCliVersion: version_,
        flags: args.flags,
        repoRoot,
      }),
    );

    // Emit the run-finished event AFTER the rise stage so it is the last event
    // in the log (the validator requires this — Requirement 15.4). Its totals
    // are the TRUE totals of the whole run (Requirement 15.3), taken from the
    // trial result and the advisory accounting, never from the kept sample.
    const advisoryCount = checkedAccounting.known ? checkedAccounting.dispositions.length : 0;
    recorder.runFinished(riseResult.record.status, args.seed, version_, {
      functionsVerified: trialWithProvenance.functionsVerified,
      functionsUnverified: trialWithProvenance.functionsUnverified,
      inputsRun: trialWithProvenance.inputsRun,
      possessions: trialWithProvenance.possessions.length,
      exorcisms: trialWithProvenance.exorcisms.length,
      advisories: advisoryCount,
    });
    // The ritual log is written next to the record, once the whole run (through
    // rise) is captured (Requirement 15.1).
    writeRitualLog(repoRoot, corpse, recorder.toLog());

    return {
      status: riseResult.record.status,
      recordPath: riseResult.recordPath,
      trial: trialWithProvenance,
      coronerAttempts,
      groundTruthExports: groundTruth.exports,
    };
  } catch (err) {
    if (err instanceof StageError && args.recordFailures) {
      const record: CryptRecord = {
        corpse,
        risen: { source: join("crypt", `${corpse.name}@${corpse.version}`, "risen"), publishedAs: null },
        status: "failed",
        stages: log.toArray(),
        trial: emptyTrial(args.seed),
        kiroCliVersion: "unknown",
      };
      const recordPath = writeCryptRecord(repoRoot, corpse, record);
      // Record the truthful failure in the ritual log too, so a failed run
      // still has a replayable record of how far it got (Requirement 15.1).
      recorder.runFinished("failed", args.seed, "unknown", {
        functionsVerified: 0,
        functionsUnverified: 0,
        inputsRun: 0,
        possessions: 0,
        exorcisms: 0,
        advisories: 0,
      });
      writeRitualLog(repoRoot, corpse, recorder.toLog());
      return { status: "failed", recordPath };
    }
    throw err;
  }
}

/** A placeholder trial block for a failed resurrection's crypt record. */
function emptyTrial(seed: number): TrialResult {
  return {
    seed,
    isolation: "child-process",
    functionsVerified: 0,
    functionsUnverified: 0,
    inputsRun: 0,
    possessions: [],
    exorcisms: [],
    unverifiedSurface: [],
    witnessFailures: [],
    advisoryAccounting: { known: false, why: "resurrection failed before advisories were accounted for" },
  };
}

// --- upstream-oracle preparation (revenant-hardening Requirement 11) -------

/** The exhumed upstream oracle, if any: the common fixed version, its source
 *  directory and entry, and the per-advisory source references for the
 *  necromancer. `version` is null when no oracle could be prepared. */
interface PreparedOracle {
  version: string | null;
  dir: string;
  entry: string;
  exports: string[];
  sources: OracleSourceRef[];
}

/**
 * Resolve and exhume the upstream fixed version the advisories name
 * (Requirement 11.1), using the same `collectFacts` + `exhume` path — hence the
 * same integrity check and the same safe extraction — as the corpse. The
 * oracle source lands in `<scratchDir>/oracle/corpse` and is never executed
 * outside the trial child processes. Any failure (no fixed version named, a
 * resolve/fetch/extract error, a refused license) degrades to "no oracle" and
 * is recorded per advisory (Requirement 11.3); it is never treated as evidence
 * the fix is correct.
 */
async function prepareOracle(input: {
  name: string;
  corpseVersion: string;
  advisories: Known<AdvisoryRecord[]>;
  scratchDir: string;
  corpseDir: string;
  surfaceJson: unknown;
  collectFacts: (dep: Dep, now: Date) => Promise<DependencyFacts>;
  fetchImpl?: FetchLike;
  now: () => Date;
}): Promise<PreparedOracle> {
  const noOracle = (why: string): PreparedOracle => ({
    version: null,
    dir: "",
    entry: "",
    exports: [],
    sources: input.advisories.known
      ? input.advisories.value.map((a) => ({
          id: a.id,
          upstreamVersion: firstFixedVersion(a.fixedVersions) ?? "",
          upstreamSourceDir: null,
          corpseSourceDir: "corpse",
        }))
      : [],
  });

  if (!input.advisories.known || input.advisories.value.length === 0) {
    return noOracle("no advisories with a named fixed version");
  }

  // The common oracle fixes every advisory: the highest of each advisory's
  // first-fixed version. A `null` for any advisory means that advisory names no
  // fixed version; the others can still be checked against the common oracle.
  const target = commonOracleVersion(input.advisories.value);
  if (target === null) {
    return noOracle("no advisory names a parseable fixed version");
  }

  const oracleScratch = join(input.scratchDir, "oracle");
  try {
    const facts = await input.collectFacts({ name: input.name, range: target }, input.now());
    mkdirSync(oracleScratch, { recursive: true });
    await exhume(
      {
        name: input.name,
        resolvedVersion: facts.resolvedVersion,
        tarballUrl: facts.tarballUrl,
        integrity: facts.integrity,
        license: facts.license.known ? facts.license.value : null,
        scratchDir: oracleScratch,
      },
      input.fetchImpl,
    );
  } catch (err) {
    return noOracle(`could not exhume upstream ${target}: ${(err as Error).message}`);
  }

  const dir = join(oracleScratch, "corpse");
  // The oracle shares the corpse's entry: it is the same package, a later
  // version. If that entry does not load, the trial records "no comparable
  // export" per advisory (Requirement 11.3).
  const entry = surfaceEntry(input.surfaceJson);

  // Probe the oracle's ground-truth exports so the trial only compares exports
  // the upstream fixed version actually exposes (Requirement 11.4). A probe
  // failure means no comparable export, recorded honestly as "no oracle".
  let exports: string[] = [];
  try {
    const truth = await probeExports(dir, entry);
    exports = truth.exports.map((e) => e.name);
  } catch (err) {
    return noOracle(`could not load upstream ${target}: ${(err as Error).message}`);
  }

  return {
    version: target,
    dir,
    entry,
    exports,
    sources: input.advisories.value.map((a) => ({
      id: a.id,
      upstreamVersion: target,
      // The necromancer reads the oracle source from the scratch-relative path.
      upstreamSourceDir: "oracle/corpse",
      corpseSourceDir: "corpse",
    })),
  };
}

/** The highest of each advisory's first-fixed version (a version that fixes
 *  every advisory), or null when none name a parseable fixed version. */
function commonOracleVersion(advisories: readonly AdvisoryRecord[]): string | null {
  const firsts = advisories
    .map((a) => firstFixedVersion(a.fixedVersions))
    .filter((v): v is string => v !== null);
  if (firsts.length === 0) return null;
  // `firstFixedVersion` already sorts ascending per advisory; pick the max of
  // the firsts by reusing it on the reversed comparison via sort.
  return firsts.sort(compareVersionDesc)[0]!;
}

/** Descending semver comparison for picking the highest common fixed version. */
function compareVersionDesc(a: string, b: string): number {
  const pa = a.split(".").map((n) => Number(n) || 0);
  const pb = b.split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) {
    const d = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** The trial entry from the parsed surface, defaulting to `index.js`. */
function surfaceEntry(surfaceJson: unknown): string {
  try {
    return parseSurface(surfaceJson).entry;
  } catch {
    return "index.js";
  }
}

/**
 * Build the trial's `OracleSpec` from the prepared oracle, the necromancer's
 * accounting, and the declared exorcisms. For every advisory the necromancer
 * marked `fixed`, the affected export and witnesses come from the exorcisms
 * whose `reason` names that advisory id (the same convention `modernize` uses
 * to validate a `fixed`+exorcism pairing). Returns `undefined` when there is no
 * oracle to check against, so the trial runs its ordinary corpse-vs-risen path.
 */
function buildOracleSpec(
  oracle: PreparedOracle,
  accounting: AdvisoryAccounting,
  exorcisms: Exorcism[],
): OracleSpec | undefined {
  if (oracle.version === null || !accounting.known) return undefined;

  const advisories: OracleSpec["advisories"] = [];
  for (const d of accounting.dispositions) {
    if (d.status !== "fixed") continue;
    const covering = exorcisms.filter((e) => e.reason.includes(d.id));
    // Affected export: the exorcism's `fn`. When several cover one advisory we
    // check each; when none do (a `fixed` entry justified by a rationale, not
    // an exorcism) there is no witness and no attack export to compare, so the
    // oracle cannot confirm it — it will be recorded fix-claimed-unverified by
    // `checkedStatus` only if no oracle exists, otherwise the attack search on
    // its declared export is skipped. We still include every covering export.
    for (const ex of covering) {
      advisories.push({ id: d.id, fn: ex.fn, witnesses: ex.witnesses });
    }
    if (covering.length === 0) {
      // No exorcism names this advisory: we have no export to compare, so the
      // trial cannot find attack inputs. Record it with an empty fn so the
      // oracle reports "no comparable export" (hasOracle: false) for honesty.
      advisories.push({ id: d.id, fn: "", witnesses: [] });
    }
  }

  if (advisories.length === 0) return undefined;
  return {
    version: oracle.version,
    dir: oracle.dir,
    entry: oracle.entry,
    exports: oracle.exports,
    advisories,
  };
}

/**
 * Apply the trial's oracle evidence to the necromancer's accounting, letting
 * the pipeline decide every `fixed` disposition (Requirement 11.7, 11.8). When
 * advisories are unknown or there was no oracle evidence, the accounting is
 * returned unchanged.
 */
function reviseAccounting(
  accounting: AdvisoryAccounting,
  oracleResults: TrialResult["oracleResults"],
): AdvisoryAccounting {
  if (!accounting.known) return accounting;
  if (!oracleResults || oracleResults.length === 0) {
    // No oracle evidence at all: any `fixed` claim is unverified (Requirement
    // 11.8). `applyOracleResults` with an empty result list downgrades every
    // `fixed` to `fix-claimed-unverified`.
    const dispositions = applyOracleResults(accounting.dispositions, []);
    return { known: true, supplied: accounting.supplied, dispositions };
  }
  const dispositions = applyOracleResults(accounting.dispositions, oracleResults);
  return { known: true, supplied: accounting.supplied, dispositions };
}

/** CLI main: parse argv, run the pipeline, print the outcome, set exit code. */
export async function main(argv: string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }

  let args: ResurrectArgs;
  try {
    args = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    return 2;
  }

  try {
    const outcome = await runResurrection(args);
    process.stdout.write(
      `${outcome.status}: ${args.name}@${args.range} -> ${outcome.recordPath}\n`,
    );
    // A clean success exits 0; a possessed or open-advisory resurrection is a
    // real result but not publishable, so it exits non-zero to flag it.
    return outcome.status === "risen" ? 0 : 1;
  } catch (err) {
    if (err instanceof StageError) {
      process.stderr.write(`stage ${err.stage} failed: ${err.message}\n`);
      if (err.output) process.stderr.write(`${err.output}\n`);
      return 1;
    }
    process.stderr.write(`resurrection failed: ${(err as Error).message}\n`);
    return 1;
  }
}
