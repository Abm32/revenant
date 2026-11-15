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

import { existsSync, mkdirSync, readFileSync } from "node:fs";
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
import { modernize, repairPlan, ADVISORIES_INPUT_FILE, MAX_REPAIR_ROUNDS, readExorcisms, readAndValidateAccounting, type DriftCounterexample, type OracleSourceRef } from "./modernize";
import { probeExports } from "../lib/trial/exports";
import { parseSurface } from "../lib/trial/surface";
import { rise, writeCryptRecord, writeRitualLog, type CryptRecord, type RiseFlags } from "./rise";
import { kiroCliVersion } from "./run-kiro";
import { nodeSpawner, StageLog } from "./spawn";
import { StageError, type Spawner, type StageName } from "./types";
import { RitualRecorder } from "../lib/ritual-recorder";
import type { RitualEvent } from "../lib/ritual";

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
  /** Retrial mode (revenant-hardening Requirement 19): re-run only trial,
   *  oracle, and accounting on an existing corpse/risen pair in `fromDir`,
   *  skipping fetch and the necromancer. Requires `fromDir`. */
  retrial?: boolean;
  /** The existing run directory for a retrial (`--from <dir>`), holding
   *  `corpse/`, `risen/`, `autopsy.md`, and `record.json`. */
  fromDir?: string;
}

/** One-line usage, shared by the help flag and error messages. */
export const USAGE =
  "usage: resurrect <name>@<version> [--seed N] [--open-pr owner/repo] [--record-failures] [--modernize-timeout-min N] [--retrial --from <dir>]";

/** Parse `<name>@<version> [--seed N] [--open-pr owner/repo]
 *  [--record-failures] [--modernize-timeout-min N] [--retrial --from <dir>]`.
 *  Scoped names (`@scope/pkg@1.2.3`) are handled by splitting on the last `@`.
 *  Throws on a missing spec or an invalid option value. Pure. */
export function parseArgs(argv: string[]): ResurrectArgs {
  const positional: string[] = [];
  const flags: RiseFlags = {};
  let seed = 0;
  let recordFailures = false;
  let modernizeTimeoutMs: number | undefined;
  let retrial = false;
  let fromDir: string | undefined;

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
    } else if (a === "--retrial") {
      retrial = true;
    } else if (a === "--from") {
      const dir = argv[++i];
      if (dir === undefined || dir.startsWith("--")) {
        throw new Error("--from requires a directory path");
      }
      fromDir = dir;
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

  // Retrial requires a run directory; `--from` without `--retrial` is a
  // mistake, not a silent no-op (revenant-hardening Requirement 19.1, 19.2).
  if (retrial && fromDir === undefined) {
    throw new Error("--retrial requires --from <dir>");
  }
  if (!retrial && fromDir !== undefined) {
    throw new Error("--from is only valid with --retrial");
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

  return {
    name,
    range,
    seed,
    flags,
    recordFailures,
    modernizeTimeoutMs,
    ...(retrial ? { retrial: true, fromDir } : {}),
  };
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
  // Retrial mode (revenant-hardening Requirement 19): re-run only trial,
  // oracle, and accounting on an existing corpse/risen pair, skipping fetch and
  // the necromancer. The default pipeline is untouched (Requirement 19.6).
  if (args.retrial) {
    return runRetrial(args, deps);
  }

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
      // What the previous trial round asks the necromancer to repair: drift
      // (Requirement 13.4) and rejected witnesses (Requirement 20).
      const plan =
        round === 0 || !trialResult
          ? { drift: [], witnesses: [] }
          : repairPlan(trialResult);
      const repair: DriftCounterexample[] = plan.drift;

      recorder.necromancerRound(round, round === 0 ? "modernize" : "repair");

      const modernizeResult = await stage("modernize", async () =>
        modernize(spawn, scratchDir, advisories, {
          oracleSources: oracle.sources,
          ...(args.modernizeTimeoutMs !== undefined
            ? { timeoutMs: args.modernizeTimeoutMs }
            : {}),
          ...(repair.length > 0 ? { repair } : {}),
          ...(plan.witnesses.length > 0 ? { witnessRepair: plan.witnesses } : {}),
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

      // Clean trial (no possessions, no rejected witness): nothing to repair.
      if (!repairPlan(trialResult).needed) break;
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

// --- retrial mode (revenant-hardening Requirement 19) ----------------------

/** A missing artefact a retrial needs, refused with a clear message before any
 *  network call, agent run, or record write (Requirement 19.5). */
export class RetrialRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetrialRefusal";
  }
}

/**
 * Re-run only the trial, the upstream-oracle check, and the advisory accounting
 * on an existing corpse/risen pair in `args.fromDir`, writing the crypt record
 * and ritual log through the same worker path a normal run uses (revenant-
 * hardening Requirement 19.4, 19.7). Fetch and the necromancer are skipped
 * entirely (Requirement 19.3); autopsy agent work runs only when no usable
 * surface already exists in the run directory.
 *
 * Refuses with a `RetrialRefusal` naming the missing artefact — and makes no
 * network call, runs no agent, and writes no record — when `<dir>` lacks any
 * artefact the retrial needs (Requirement 19.5).
 */
export async function runRetrial(
  args: ResurrectArgs,
  deps: ResurrectDeps = {},
): Promise<ResurrectOutcome> {
  const spawn = deps.spawn ?? nodeSpawner;
  const repoRoot = deps.repoRoot ?? process.cwd();
  const now = deps.now ?? (() => new Date());

  const dir = args.fromDir!; // parseArgs guarantees this when retrial is set.
  if (!existsSync(dir)) throw new RetrialRefusal(`run directory does not exist: ${dir}`);

  const corpseDir = join(dir, "corpse");
  const risenDir = join(dir, "risen");
  const recordPath = join(dir, "record.json");
  if (!existsSync(corpseDir)) throw new RetrialRefusal(`missing corpse/ in ${dir}`);
  if (!existsSync(risenDir)) throw new RetrialRefusal(`missing risen/ in ${dir}`);
  if (!existsSync(recordPath)) throw new RetrialRefusal(`missing record.json in ${dir}`);

  // Corpse identity comes from the existing record, never the registry
  // (Requirement 19.2): no `collectFacts`, so no network.
  let prior: CryptRecord;
  try {
    prior = JSON.parse(readFileSync(recordPath, "utf8")) as CryptRecord;
  } catch (err) {
    throw new RetrialRefusal(`record.json in ${dir} is not valid JSON: ${(err as Error).message}`);
  }
  const corpse = prior.corpse;
  if (!corpse || !corpse.name || !corpse.version) {
    throw new RetrialRefusal(`record.json in ${dir} has no corpse name/version`);
  }

  // Obtain the surface: prefer an existing surface.json, else reconstruct from
  // a ground-truth probe of the corpse, else run the coroner — autopsy agent
  // work runs only when the needed artefact does not already exist
  // (Requirement 19.3).
  const surfacePath = join(dir, "surface.json");
  let surfaceJson: unknown;
  let autopsyPath: string | undefined = existsSync(join(dir, "autopsy.md"))
    ? join(dir, "autopsy.md")
    : undefined;
  let coronerAttempts: number | undefined;

  if (existsSync(surfacePath)) {
    try {
      const raw = JSON.parse(readFileSync(surfacePath, "utf8"));
      parseSurface(raw); // validate; throws if the file is unusable
      surfaceJson = raw; // the trial re-parses the raw JSON itself
    } catch {
      surfaceJson = undefined;
    }
  }
  if (surfaceJson === undefined) {
    // Reconstruct from the live corpse exports (no agent): entry defaults to
    // the corpse package's main, falling back to index.js.
    try {
      const entry = corpseEntry(corpseDir);
      const truth = await probeExports(corpseDir, entry);
      surfaceJson = {
        entry,
        exports: truth.exports.map((e) => ({
          name: e.name,
          arity: e.arity,
          // Without the coroner we cannot annotate parameter kinds; mark them
          // unknown so each export is honestly reported unverified rather than
          // exercised with a wrong shape. A run directory that wants verified
          // exports should keep its surface.json.
          params: Array.from({ length: e.arity }, () => "unknown"),
        })),
      };
    } catch (probeErr) {
      // Only now, when neither a surface file nor a probe can produce a usable
      // surface, run the coroner (Requirement 19.3). Prepare agents first.
      try {
        prepareScratchAgents(repoRoot, dir);
        const result = await autopsy(spawn, dir);
        surfaceJson = result.surfaceJson;
        coronerAttempts = result.attempts;
        autopsyPath = result.autopsyPath;
      } catch (autopsyErr) {
        throw new RetrialRefusal(
          `cannot obtain a trial surface for ${dir}: no surface.json, probe failed (${(probeErr as Error).message}), coroner failed (${(autopsyErr as Error).message})`,
        );
      }
    }
  }

  // The necromancer's committed outputs (exorcisms, advisory dispositions) are
  // read, never regenerated (Requirement 19.3). Supplied advisory ids come from
  // the committed risen/advisories.json so the oracle and accounting re-run
  // over the same advisories.
  const exorcisms: Exorcism[] = readExorcisms(risenDir);
  const suppliedIds = readSuppliedAdvisoryIds(risenDir);
  const advisories: Known<AdvisoryRecord[]> = readSuppliedAdvisories(dir) ?? {
    known: true,
    value: suppliedIds.map((id) => ({ id, summary: "", details: "", fixedVersions: [] })),
  };
  const advisoryAccounting: AdvisoryAccounting = readAndValidateAccounting(
    risenDir,
    advisories,
    exorcisms,
  );

  // Reuse an existing oracle source if the previous run exhumed one; otherwise
  // the oracle is absent (never fabricated), which only ever downgrades a
  // `fixed` claim to fix-claimed-unverified (Requirement 19.4, step 4).
  const oracleCorpse = join(dir, "oracle", "corpse");
  let oracleSpec: OracleSpec | undefined;
  if (existsSync(oracleCorpse)) {
    const oracle: PreparedOracle = {
      version: packageVersion(oracleCorpse),
      dir: oracleCorpse,
      entry: surfaceEntry(surfaceJson),
      exports: [],
      sources: [],
    };
    try {
      const truth = await probeExports(oracleCorpse, oracle.entry);
      oracle.exports = truth.exports.map((e) => e.name);
      oracleSpec = buildOracleSpec(oracle, advisoryAccounting, exorcisms);
    } catch {
      oracleSpec = undefined;
    }
  }

  // Run trial + rise through the normal worker path (Requirement 19.4, 19.7).
  const log = new StageLog();
  const recorder = new RitualRecorder(() => now().getTime());
  // The exhume, autopsy and necromancer events of the run that produced this
  // corpse/risen pair are real and are not re-run here, so they are carried
  // forward from that run's ritual log when it is present; otherwise the log
  // starts at the trial.
  const carried = priorPreTrialEvents(join(dir, "ritual.json"));
  if (carried.length > 0) recorder.carryForward(carried);
  else recorder.runStarted(corpse, args.seed);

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

  const advisoryIds = suppliedIds;
  const trialResult = await stage("trial", () =>
    runTrialHarness(
      corpseDir,
      risenDir,
      surfaceJson,
      exorcisms,
      { seed: args.seed, numRuns: deps.numRuns, advisoryIds, recorder },
      oracleSpec,
    ),
  );

  const checkedAccounting = reviseAccounting(advisoryAccounting, trialResult.oracleResults);
  const trialWithProvenance: TrialResult = {
    ...trialResult,
    ...(coronerAttempts !== undefined
      ? { coronerAttempts }
      : prior.trial?.coronerAttempts !== undefined
        ? { coronerAttempts: prior.trial.coronerAttempts }
        : {}),
    ...(prior.trial?.groundTruthExports ? { groundTruthExports: prior.trial.groundTruthExports } : {}),
    advisoryAccounting: checkedAccounting,
  };

  const version_ = await kiroCliVersion(spawn, dir);
  for (const ex of exorcisms) {
    const advisoryId = suppliedIds.find((id) => ex.reason.includes(id)) ?? null;
    recorder.exorcism(ex.fn, ex.reason, advisoryId);
  }

  const riseResult = await stage("rise", () =>
    rise(spawn, {
      corpse,
      risenSource: risenDir,
      corpseSource: corpseDir,
      corpseLicense: corpseLicense(corpseDir),
      ...(autopsyPath ? { autopsyPath } : {}),
      trial: trialWithProvenance,
      stages: log.toArray(),
      kiroCliVersion: version_,
      flags: args.flags,
      repoRoot,
    }),
  );

  const advisoryCount = checkedAccounting.known ? checkedAccounting.dispositions.length : 0;
  recorder.runFinished(riseResult.record.status, args.seed, version_, {
    functionsVerified: trialWithProvenance.functionsVerified,
    functionsUnverified: trialWithProvenance.functionsUnverified,
    inputsRun: trialWithProvenance.inputsRun,
    possessions: trialWithProvenance.possessions.length,
    exorcisms: trialWithProvenance.exorcisms.length,
    advisories: advisoryCount,
  });
  writeRitualLog(repoRoot, corpse, recorder.toLog());

  return {
    status: riseResult.record.status,
    recordPath: riseResult.recordPath,
    trial: trialWithProvenance,
    ...(coronerAttempts !== undefined ? { coronerAttempts } : {}),
  };
}

/** The corpse package's `main`, resolved from its `package.json` when present,
 *  defaulting to `index.js`. No agent, no network. */
function corpseEntry(corpseDir: string): string {
  const pkgPath = join(corpseDir, "package.json");
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { main?: string };
      if (typeof pkg.main === "string" && pkg.main.length > 0) return pkg.main;
    } catch {
      /* fall through to the default */
    }
  }
  return "index.js";
}

/** The supplied advisory ids for a retrial: the ids in the committed
 *  `risen/advisories.json`. Empty when the file is absent or empty. */
function readSuppliedAdvisoryIds(risenDir: string): string[] {
  const path = join(risenDir, "advisories.json");
  if (!existsSync(path)) return [];
  try {
    const raw = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(raw)) return [];
    return raw
      .map((e) => (e && typeof e === "object" ? (e as { id?: unknown }).id : undefined))
      .filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

/** The license the corpse's own `package.json` declares, or null. `rise`
 *  applies the normal license gate to it before committing corpse source. */
function corpseLicense(corpseDir: string): string | null {
  try {
    const pkg = JSON.parse(readFileSync(join(corpseDir, "package.json"), "utf8")) as { license?: unknown };
    return typeof pkg.license === "string" ? pkg.license : null;
  } catch {
    return null;
  }
}

/** The `version` in a package directory's `package.json`, or null. */
function packageVersion(pkgDir: string): string | null {
  try {
    const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")) as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : null;
  } catch {
    return null;
  }
}

/** The advisory records the worker supplied to the original run
 *  (`advisories-input.json`), or undefined when the file is absent or not in
 *  the worker's shape. */
function readSuppliedAdvisories(dir: string): Known<AdvisoryRecord[]> | undefined {
  const path = join(dir, ADVISORIES_INPUT_FILE);
  if (!existsSync(path)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as { known?: unknown; advisories?: unknown };
    if (raw.known !== true || !Array.isArray(raw.advisories)) return undefined;
    return { known: true, value: raw.advisories as AdvisoryRecord[] };
  } catch {
    return undefined;
  }
}

/** The events of a prior ritual log that precede its first trial stage, or an
 *  empty list when the log is absent, invalid, or does not begin with
 *  `run-started`. */
function priorPreTrialEvents(path: string): RitualEvent[] {
  if (!existsSync(path)) return [];
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as RitualEvent[];
    if (!Array.isArray(raw) || raw[0]?.type !== "run-started") return [];
    const cut = raw.findIndex((e) => e.type === "stage-started" && e.stage === "trial");
    return cut > 0 ? raw.slice(0, cut) : [];
  } catch {
    return [];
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
    if (err instanceof RetrialRefusal) {
      // A retrial that cannot proceed: name the missing artefact, write nothing
      // (revenant-hardening Requirement 19.5).
      process.stderr.write(`retrial refused: ${err.message}\n`);
      return 2;
    }
    process.stderr.write(`resurrection failed: ${(err as Error).message}\n`);
    return 1;
  }
}
