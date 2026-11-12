// resurrect CLI: wire every worker stage with the stage log (task 10.7).
// Contract: see .kiro/specs/revenant-core/design.md ("Worker", CLI entry) and
// Requirement 6.4, 6.6.
//
// Usage:
//   npm run resurrect -- <name>@<version-or-range> [--seed N] [--publish]
//                        [--open-pr <owner/repo>] [--record-failures]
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
import { trial as runTrialHarness } from "../lib/trial/index";
import type { TrialResult } from "../lib/trial/types";
import type { AdvisoryAccounting, AdvisoryRecord } from "../lib/advisories";
import type { Known } from "../lib/types";
import { prepareScratchAgents } from "./agents";
import { autopsy } from "./autopsy";
import { exhume, type FetchLike } from "./exhume";
import { modernize } from "./modernize";
import { rise, writeCryptRecord, type CryptRecord, type RiseFlags } from "./rise";
import { kiroCliVersion } from "./run-kiro";
import { nodeSpawner, StageLog } from "./spawn";
import { StageError, type Spawner } from "./types";

export interface ResurrectArgs {
  name: string;
  range: string;
  seed: number;
  flags: RiseFlags;
  recordFailures: boolean;
}

/** One-line usage, shared by the help flag and error messages. */
export const USAGE =
  "usage: resurrect <name>@<version> [--seed N] [--publish] [--open-pr owner/repo] [--record-failures]";

/** Parse `<name>@<version> [--seed N] [--publish] [--open-pr owner/repo]
 *  [--record-failures]`. Scoped names (`@scope/pkg@1.2.3`) are handled by
 *  splitting on the last `@`. Throws on a missing spec. Pure. */
export function parseArgs(argv: string[]): ResurrectArgs {
  const positional: string[] = [];
  const flags: RiseFlags = {};
  let seed = 0;
  let recordFailures = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--publish") {
      flags.publish = true;
    } else if (a === "--open-pr") {
      flags.openPr = argv[++i] ?? null;
    } else if (a === "--seed") {
      const n = Number(argv[++i]);
      if (!Number.isFinite(n)) throw new Error("--seed requires a number");
      seed = n;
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

  flags.npmScope = process.env.NPM_SCOPE;
  return { name, range, seed, flags, recordFailures };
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

  try {
    await log.run(
      "exhume",
      () =>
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
      now,
    );

    // The autopsy now reconciles the coroner surface against the ground-truth
    // exports and reports how many coroner attempts it took and the final
    // reconciliation (revenant-hardening Requirement 3.5). These are carried
    // out of the stage so they can be recorded with the resurrection; the trial
    // result and crypt record gain the fields in a later task.
    const { surfaceJson, autopsyPath, attempts: coronerAttempts, groundTruth } =
      await log.run("autopsy", () => autopsy(spawn, scratchDir), now);

    const { risenDir, exorcisms, advisoryAccounting } = await log.run(
      "modernize",
      async () => {
        // Fetch the advisories affecting the resolved corpse version from OSV
        // and carry them into the necromancer verbatim (revenant-hardening
        // Requirement 10.1). A fetch failure degrades to unknown advisories,
        // never to "none" (Requirement 10.6).
        const advisories: Known<AdvisoryRecord[]> = await fetchAdvisoryRecords(
          args.name,
          version,
        );
        return modernize(spawn, scratchDir, advisories);
      },
      now,
    );

    const trialResult = await log.run(
      "trial",
      () =>
        runTrialHarness(
          join(scratchDir, "corpse"),
          risenDir,
          surfaceJson,
          exorcisms,
          { seed: args.seed, numRuns: deps.numRuns },
        ),
      now,
    );

    // Carry the autopsy's reconciliation evidence into the trial result so the
    // crypt record records how the surface was established (revenant-hardening
    // Requirement 3.5, 2.4). The trial itself does not run the coroner, so
    // these fields are attached here where both sources are in scope.
    const trialWithProvenance: TrialResult = {
      ...trialResult,
      coronerAttempts,
      groundTruthExports: groundTruth.exports,
      advisoryAccounting,
    };

    const version_ = await kiroCliVersion(spawn, scratchDir);

    const riseResult = await log.run(
      "rise",
      () =>
        rise(spawn, {
          corpse,
          risenSource: risenDir,
          autopsyPath,
          trial: trialWithProvenance,
          stages: log.toArray(),
          kiroCliVersion: version_,
          flags: args.flags,
          repoRoot,
        }),
      now,
    );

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
