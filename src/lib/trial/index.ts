// Trial entry: run the old-vs-new equivalence trial (task 9.6).
// Contract: see .kiro/specs/revenant-core/design.md ("Trial harness") and
// Requirement 7.3-7.9.
//
// Given a corpse and a risen package plus the coroner's surface and any
// declared exorcisms, this runs each verifiable exported function in both
// child processes on the same seeded inputs, classifies each pair, and reports
// counts, shrunk possessions, exorcisms, and unverified surface
// (Requirement 7.8). Exported functions whose arguments cannot be generated
// are reported as unverified and not counted (Requirement 7.6).

import fc from "fast-check";
import { argsArbitrary, generateAttackInputs, generateInputs } from "./arbitraries";
import { summarizeCoverage } from "./coverage";
import { classify, outcomesAgree } from "./diff";
import { PackageProcess, withPackageTrio, DEFAULT_CALL_TIMEOUT_MS } from "./runner";
import {
  parseSurface,
  partitionSurface,
  planExport,
  type Surface,
  type VerifiableExport,
} from "./surface";
import type {
  Exorcism,
  ExorcismReport,
  Outcome,
  Possession,
  SelfAgreement,
  TrialResult,
  WitnessFailure,
} from "./types";
import { witnessValid } from "../advisories";
import { corpseVulnerable, classifyDivergence } from "../oracle";
import type { AttackInput, OracleResult, UpstreamComparison } from "../oracle";
import type { RitualRecorder } from "../ritual-recorder";

/** Inputs generated per exported function (Requirement 7.2: at least 200). */
export const INPUTS_PER_FUNCTION = 200;

export interface TrialOptions {
  seed: number;
  /** Inputs per function. Defaults to `INPUTS_PER_FUNCTION` (≥ 200). */
  numRuns?: number;
  /** Per-call timeout in milliseconds. */
  callTimeoutMs?: number;
  /** The advisory ids this resurrection carries (revenant-hardening
   *  Requirement 13.1). An exorcism whose `reason` names one of these is
   *  advisory-backed and is subject to the advisory-vulnerability gate; an
   *  exorcism naming none keeps the `revenant-core` Requirement 7.5 behaviour.
   *  Defaults to empty, so a trial run without advisories behaves as before. */
  advisoryIds?: string[];
  /** Optional ritual recorder (revenant-hardening Requirement 15). When
   *  supplied the trial emits sampled `trial-input`, `possession`,
   *  `advisory-attack`, and `exorcism` events as it runs. Absent in tests and
   *  the web app, so the trial's behaviour is otherwise unchanged. */
  recorder?: RitualRecorder;
}

/** Resolved per-call options with every timing default filled in. `advisoryIds`
 *  and `recorder` are handled separately in `runTrial`, so they are omitted
 *  here and the helper functions carry only `recorder`. */
type ResolvedTrialOptions = Required<Omit<TrialOptions, "advisoryIds" | "recorder">> & {
  recorder?: RitualRecorder;
};

/** One advisory the necromancer claimed `fixed`, mapped to the affected export
 *  and the witnesses declared for it, for the upstream-oracle check
 *  (revenant-hardening Requirement 11.4). */
export interface OracleAdvisory {
  id: string;
  /** The affected export to compare across corpse, risen, and upstream. */
  fn: string;
  /** Witness inputs declared for this advisory (from its exorcisms). */
  witnesses: unknown[][];
}

/** The upstream fixed version to check `fixed` claims against (revenant-
 *  hardening Requirement 11.1, 11.4-11.6). Absent when no oracle was exhumed.
 *  `dir`/`entry` locate the exhumed upstream package for a third child
 *  process; `exports` are its ground-truth export names so the trial only
 *  compares exports the oracle actually exposes. */
export interface OracleSpec {
  version: string;
  dir: string;
  entry: string;
  exports: string[];
  advisories: OracleAdvisory[];
}

/** Outcome pair for one input, used when accumulating per-function results. */
interface PairOutcome {
  input: unknown[];
  corpse: Outcome;
  risen: Outcome;
}

/** Return the first declared exorcism for `fn` whose predicate matches `args`,
 *  evaluated inside the risen child process. `undefined` when none match. */
async function matchingExorcism(
  risen: PackageProcess,
  exorcisms: Exorcism[],
  fn: string,
  args: unknown[],
  timeoutMs: number,
): Promise<Exorcism | undefined> {
  for (const ex of exorcisms) {
    if (ex.fn !== fn) continue;
    if (await risen.evaluatePredicate(ex.when, args, timeoutMs)) return ex;
  }
  return undefined;
}

/** Whether a declared exorcism is backed by a specific applicable advisory:
 *  its `reason` names one of the advisory ids the resurrection carries
 *  (revenant-hardening Requirement 13.1). Only advisory-backed exorcisms are
 *  subject to the advisory-vulnerability gate; an exorcism naming no known
 *  advisory keeps the `revenant-core` Requirement 7.5 behaviour. Pure. */
function isAdvisoryBacked(ex: Exorcism, advisoryIds: ReadonlySet<string>): boolean {
  if (advisoryIds.size === 0) return false;
  for (const id of advisoryIds) {
    if (ex.reason.includes(id)) return true;
  }
  return false;
}

/** Run one verifiable export over its seeded inputs, accumulating counts and
 *  the detail for possessions/exorcisms. */
async function runExport(
  pair: { corpse: PackageProcess; risen: PackageProcess },
  exp: VerifiableExport,
  exorcisms: Exorcism[],
  advisoryIds: ReadonlySet<string>,
  opts: ResolvedTrialOptions,
): Promise<{
  inputsRun: number;
  possessions: Possession[];
  exorcisms: ExorcismReport[];
}> {
  const inputs = generateInputs(exp, opts.seed, opts.numRuns);
  const possessions: Possession[] = [];
  const exorcismReports: ExorcismReport[] = [];
  let firstDisagreement: PairOutcome | undefined;

  for (const args of inputs) {
    const [corpse, risen] = await Promise.all([
      pair.corpse.call(exp.name, args, opts.callTimeoutMs),
      pair.risen.call(exp.name, args, opts.callTimeoutMs),
    ]);

    const agree = outcomesAgree(corpse, risen);
    // Offer every real input to the ritual recorder; it samples internally
    // (revenant-hardening Requirement 15.3).
    opts.recorder?.trialInput(exp.name, args, corpse, risen, agree);
    if (agree) continue;

    const ex = await matchingExorcism(
      pair.risen,
      exorcisms,
      exp.name,
      args,
      opts.callTimeoutMs,
    );
    // A declared exorcism justifies a divergence ONLY where the corpse is
    // advisory-vulnerable on this input (revenant-hardening Requirement 13.1,
    // 13.3). A predicate match on a non-vulnerable input is drift — a
    // possession — whatever the necromancer declared. `corpseVulnerable` reads
    // only the corpse's own outcome, so the justification is measured from
    // behaviour, not from the exorcism's self-declared reason.
    const verdict =
      ex !== undefined
        ? classifyDivergence(
            true,
            corpseVulnerable(corpse),
            isAdvisoryBacked(ex, advisoryIds),
          )
        : classify(corpse, risen, false);
    if (verdict === "exorcised" && ex) {
      exorcismReports.push({ fn: exp.name, input: args, reason: ex.reason });
    } else if (verdict === "possession" && !firstDisagreement) {
      firstDisagreement = { input: args, corpse, risen };
    }
  }

  // Shrink the first possession to a minimal input (Requirement 7.4). Re-run
  // the same seeded arbitrary through fast-check so it reports the minimal
  // counterexample; the property fails exactly when outcomes disagree and no
  // exorcism covers them.
  if (firstDisagreement) {
    const shrunk = await shrinkPossession(pair, exp, exorcisms, advisoryIds, opts);
    const found = shrunk ?? {
      fn: exp.name,
      input: firstDisagreement.input,
      corpse: firstDisagreement.corpse,
      risen: firstDisagreement.risen,
    };
    possessions.push(found);
    opts.recorder?.possession(found.fn, found.input, found.corpse, found.risen);
  }

  // Record the exorcisms this export demonstrated for the report (left to the
  // caller; the recorder's exorcism events are emitted once per declared
  // exorcism by the worker, where advisory ids are in scope).

  return { inputsRun: inputs.length, possessions, exorcisms: exorcismReports };
}

/** Use fast-check shrinking to find the minimal possession input for `exp`. */
async function shrinkPossession(
  pair: { corpse: PackageProcess; risen: PackageProcess },
  exp: VerifiableExport,
  exorcisms: Exorcism[],
  advisoryIds: ReadonlySet<string>,
  opts: ResolvedTrialOptions,
): Promise<Possession | undefined> {
  let captured: Possession | undefined;
  const run = await fc.check(
    fc.asyncProperty(argsArbitrary(exp), async (args) => {
      const [corpse, risen] = await Promise.all([
        pair.corpse.call(exp.name, args, opts.callTimeoutMs),
        pair.risen.call(exp.name, args, opts.callTimeoutMs),
      ]);
      if (outcomesAgree(corpse, risen)) return true;
      const ex = await matchingExorcism(
        pair.risen,
        exorcisms,
        exp.name,
        args,
        opts.callTimeoutMs,
      );
      // Only a justified exorcism (predicate matched AND corpse
      // advisory-vulnerable here) excuses the divergence; drift — a predicate
      // match on a non-vulnerable input — is still a possession and must shrink
      // like any other (revenant-hardening Requirement 13.1, 13.3).
      if (ex && classifyDivergence(true, corpseVulnerable(corpse), isAdvisoryBacked(ex, advisoryIds)) === "exorcised") {
        return true; // justified exorcism: not a possession
      }
      captured = { fn: exp.name, input: args, corpse, risen };
      return false;
    }),
    { seed: opts.seed, numRuns: opts.numRuns },
  );
  // On failure fast-check leaves `captured` holding the last (minimal) input.
  if (run.failed && run.counterexample) {
    const [minArgs] = run.counterexample as [unknown[]];
    return captured
      ? { ...captured, input: minArgs }
      : undefined;
  }
  return captured;
}

/**
 * The per-input self-agreement decision for one pair of corpse-vs-corpse
 * outcomes (Requirement 5.4). It is *exactly* the trial's own `outcomesAgree`,
 * so the self-agreement check and the corpse-vs-risen trial cannot drift apart
 * (design Property 6). Pure.
 */
export function selfAgreesOnPair(a: Outcome, b: Outcome): boolean {
  return outcomesAgree(a, b);
}

/**
 * Run the corpse against itself on one export's seeded inputs and decide
 * whether it agrees with itself (Requirement 5.1, 5.2, 5.4). Each input is
 * called twice in the corpse process and the two outcomes are compared with
 * {@link selfAgreesOnPair} (the trial's own `outcomesAgree`), so the
 * self-agreement check and the corpse-vs-risen trial share one notion of
 * agreement (Requirement 5.4).
 *
 * Returns `true` only when every input agreed; a single disagreement means the
 * export is non-deterministic and must not be verified (Requirement 5.2, 5.3).
 */
async function selfAgrees(
  corpse: PackageProcess,
  exp: VerifiableExport,
  opts: ResolvedTrialOptions,
): Promise<boolean> {
  const inputs = generateInputs(exp, opts.seed, opts.numRuns);
  for (const args of inputs) {
    const [a, b] = await Promise.all([
      corpse.call(exp.name, args, opts.callTimeoutMs),
      corpse.call(exp.name, args, opts.callTimeoutMs),
    ]);
    if (!selfAgreesOnPair(a, b)) return false;
  }
  return true;
}

/**
 * Validate every declared exorcism's witnesses against the corpse/risen pair
 * (revenant-hardening Requirement 10.5). For each witness, the exorcism's
 * predicate must match it AND the corpse and risen outcomes must really differ
 * on it (decided with the trial's own `outcomesAgree`, so the witness check and
 * the trial share one notion of agreement). A witness that agrees, or whose
 * predicate does not match, is a `WitnessFailure`: a claimed fix that changes
 * nothing observable is not a real fix. Returns the list of failures (empty
 * when every witness is a genuine difference).
 */
async function checkWitnesses(
  pair: { corpse: PackageProcess; risen: PackageProcess },
  exorcisms: Exorcism[],
  opts: ResolvedTrialOptions,
): Promise<WitnessFailure[]> {
  const failures: WitnessFailure[] = [];
  for (const ex of exorcisms) {
    for (const witness of ex.witnesses) {
      const [corpse, risen, predicateMatched] = await Promise.all([
        pair.corpse.call(ex.fn, witness, opts.callTimeoutMs),
        pair.risen.call(ex.fn, witness, opts.callTimeoutMs),
        pair.risen.evaluatePredicate(ex.when, witness, opts.callTimeoutMs),
      ]);
      const agreed = outcomesAgree(corpse, risen);
      if (!witnessValid(predicateMatched, agreed)) {
        failures.push({
          fn: ex.fn,
          input: witness,
          why: !predicateMatched
            ? "exorcism predicate does not match its own witness"
            : "corpse and risen agree on the witness: the claimed fix changes nothing observable",
        });
      }
    }
  }
  return failures;
}

/**
 * Run the upstream-oracle check for every advisory the necromancer claimed
 * `fixed` (revenant-hardening Requirement 11.4-11.6). For each such advisory,
 * when the oracle exposes the affected export:
 *
 *  - every declared witness is run against corpse, risen, and upstream, and the
 *    witness is classified *risen agrees with upstream fix* or *risen diverges*
 *    (Requirement 11.4) — witness-level only, never whole-API equivalence;
 *  - attack inputs are searched for by generating security-biased inputs for
 *    the affected export and keeping those on which the corpse and the upstream
 *    fixed version differ (Requirement 11.5); for each, whether the risen
 *    package still behaves like the corpse (`risenEqualsCorpse`) is recorded
 *    (Requirement 11.6).
 *
 * An advisory whose affected export the oracle does not expose is recorded with
 * `hasOracle: false` (Requirement 11.3): the absence of a comparable export is
 * never evidence the fix is correct. The upstream child runs untrusted code
 * only in its own process, exactly as the corpse and risen do.
 */
async function checkOracle(
  trio: { corpse: PackageProcess; risen: PackageProcess; upstream: PackageProcess },
  oracle: OracleSpec,
  surface: Surface,
  opts: ResolvedTrialOptions,
): Promise<OracleResult[]> {
  const exposed = new Set(oracle.exports);
  const results: OracleResult[] = [];

  for (const adv of oracle.advisories) {
    if (!exposed.has(adv.fn)) {
      results.push({
        id: adv.id,
        hasOracle: false,
        why: `upstream ${oracle.version} does not expose the affected export ${adv.fn}`,
      });
      continue;
    }

    // Witnesses: risen vs upstream on each declared witness (Requirement 11.4).
    // Also record whether risen still behaves like the corpse there, so a
    // divergence caused by the upstream version's own unrelated change (not by
    // risen failing to fix the advisory) is not held against risen
    // (revenant-hardening Requirement 13).
    const witnesses: UpstreamComparison[] = [];
    for (const witness of adv.witnesses) {
      const [corpse, risen, upstream] = await Promise.all([
        trio.corpse.call(adv.fn, witness, opts.callTimeoutMs),
        trio.risen.call(adv.fn, witness, opts.callTimeoutMs),
        trio.upstream.call(adv.fn, witness, opts.callTimeoutMs),
      ]);
      witnesses.push({
        input: witness,
        risenAgreesWithUpstream: outcomesAgree(risen, upstream),
        risenEqualsCorpse: outcomesAgree(risen, corpse),
      });
      opts.recorder?.advisoryAttack(adv.id, witness, corpse, upstream, risen);
    }

    // Attack inputs: inputs on which corpse and upstream differ, with whether
    // risen still behaves like the corpse there (Requirement 11.5, 11.6).
    const attackInputs: AttackInput[] = [];
    const exp = surface.exports.find((e) => e.name === adv.fn);
    const verifiable: VerifiableExport | undefined = exp
      ? { name: exp.name, arity: exp.arity, params: exp.params }
      : undefined;
    if (verifiable) {
      const inputs = generateAttackInputs(verifiable, opts.seed, opts.numRuns);
      for (const input of inputs) {
        const [corpse, upstream] = await Promise.all([
          trio.corpse.call(adv.fn, input, opts.callTimeoutMs),
          trio.upstream.call(adv.fn, input, opts.callTimeoutMs),
        ]);
        if (outcomesAgree(corpse, upstream)) continue; // not an attack input
        const risen = await trio.risen.call(adv.fn, input, opts.callTimeoutMs);
        attackInputs.push({ input, risenEqualsCorpse: outcomesAgree(risen, corpse) });
        opts.recorder?.advisoryAttack(adv.id, input, corpse, upstream, risen);
      }
    }

    results.push({
      id: adv.id,
      hasOracle: true,
      upstreamVersion: oracle.version,
      export: adv.fn,
      witnesses,
      attackInputs,
    });
  }

  return results;
}

/**
 * Run the full trial against a started corpse/risen pair. Pure orchestration
 * over the two processes; does no spawning itself (callers use
 * `withPackagePair`). Returns the trial counts and detail.
 *
 * Before the corpse-vs-risen comparison, each verifiable export is run against
 * the corpse itself (Requirement 5.1). An export that disagrees with itself is
 * non-deterministic: it is moved into `unverifiedSurface` with that reason and
 * is not counted as verified (Requirement 5.2, 5.3). Per-export self-agreement
 * status is reported in `selfAgreement` (Requirement 5.5).
 */
export async function runTrial(
  pair: { corpse: PackageProcess; risen: PackageProcess },
  surface: Surface,
  exorcisms: Exorcism[],
  options: TrialOptions,
  oracle?: { spec: OracleSpec; upstream: PackageProcess },
): Promise<TrialResult> {
  const opts: ResolvedTrialOptions = {
    seed: options.seed,
    numRuns: options.numRuns ?? INPUTS_PER_FUNCTION,
    callTimeoutMs: options.callTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
    ...(options.recorder ? { recorder: options.recorder } : {}),
  };

  const { verifiable, unverified } = partitionSurface(surface);

  // Self-agreement pass (Requirement 5.1-5.5): split the planned-verifiable
  // exports into those that agree with themselves and those that do not.
  const selfAgreement: SelfAgreement[] = [];
  const deterministic: VerifiableExport[] = [];
  const nonDeterministic: { name: string; reason: string }[] = [];
  for (const exp of verifiable) {
    const agreed = await selfAgrees(pair.corpse, exp, opts);
    selfAgreement.push({ fn: exp.name, agreed });
    if (agreed) {
      deterministic.push(exp);
    } else {
      nonDeterministic.push({
        name: exp.name,
        reason: "non-deterministic: disagreed with itself",
      });
    }
  }

  const possessions: Possession[] = [];
  const exorcismReports: ExorcismReport[] = [];
  let inputsRun = 0;

  // Reset the recorder's per-function sampling counters for this trial round so
  // the first inputs of every function are kept (revenant-hardening 15.3).
  opts.recorder?.beginTrialRound();

  // Advisory ids this resurrection carries (revenant-hardening Requirement
  // 13.1). Prefer the explicit list from the options; fall back to the ids on
  // the oracle spec so a worker that wires the oracle but not the id list still
  // gates advisory-backed exorcisms. Empty ⇒ no advisory gate (legacy 7.5).
  const advisoryIds = new Set<string>(
    options.advisoryIds ?? oracle?.spec.advisories.map((a) => a.id) ?? [],
  );

  for (const exp of deterministic) {
    const r = await runExport(pair, exp, exorcisms, advisoryIds, opts);
    inputsRun += r.inputsRun;
    possessions.push(...r.possessions);
    exorcismReports.push(...r.exorcisms);
  }

  // Non-deterministic exports join the planned-unverified surface; neither is
  // counted toward functions verified (Requirement 5.3, 7.6).
  const unverifiedSurface = [...unverified, ...nonDeterministic];

  // Coverage summary (revenant-hardening Requirement 6.1, 6.2, 6.5). Built from
  // the per-export plan of every surface export together with the set of
  // exports that passed the self-agreement check (the deterministic ones), so
  // `summarizeCoverage` counts a function verified only when its plan verified
  // AND it agreed with itself. `functionsVerified + functionsUnverified` then
  // equals the number of ground-truth exports considered (Property 7).
  const selfAgreed = new Set(deterministic.map((exp) => exp.name));
  const plans = surface.exports.map(planExport);
  const coverage = summarizeCoverage(plans, selfAgreed);

  // Witness check (revenant-hardening Requirement 10.5): every declared
  // exorcism must demonstrate a genuine corpse-vs-risen difference on each of
  // its witnesses. A failure here means a claimed fix is not real.
  const witnessFailures = await checkWitnesses(pair, exorcisms, opts);

  // Upstream-oracle check (revenant-hardening Requirement 11.4-11.6): judge
  // every `fixed` claim against the upstream fixed version the advisory names.
  // Only runs when an oracle was exhumed and a third child was started.
  const oracleResults = oracle
    ? await checkOracle(
        { corpse: pair.corpse, risen: pair.risen, upstream: oracle.upstream },
        oracle.spec,
        surface,
        opts,
      )
    : undefined;

  return {
    seed: opts.seed,
    isolation: "child-process",
    functionsVerified: deterministic.length,
    functionsUnverified: unverifiedSurface.length,
    inputsRun,
    possessions,
    exorcisms: exorcismReports,
    unverifiedSurface,
    selfAgreement,
    coverage,
    witnessFailures,
    ...(oracleResults ? { oracleResults } : {}),
  };
}

/**
 * High-level trial: start the corpse and risen child processes, run the trial,
 * and always terminate the children afterwards. `surfaceJson` is the raw
 * parsed `surface.json`; `exorcisms` is the parsed `exorcisms.json` (may be
 * empty).
 *
 * When `oracle` is supplied, a third child process is started for the upstream
 * fixed version and the advisory-fix oracle check runs against it (revenant-
 * hardening Requirement 11.4-11.6). Without it only corpse and risen run, so
 * the common path is unchanged.
 */
export async function trial(
  corpseDir: string,
  risenDir: string,
  surfaceJson: unknown,
  exorcisms: Exorcism[],
  options: TrialOptions,
  oracle?: OracleSpec,
): Promise<TrialResult> {
  const surface = parseSurface(surfaceJson);
  return withPackageTrio(
    corpseDir,
    surface.entry,
    risenDir,
    surface.entry,
    oracle ? { dir: oracle.dir, entry: oracle.entry } : undefined,
    (trio) =>
      runTrial(
        { corpse: trio.corpse, risen: trio.risen },
        surface,
        exorcisms,
        options,
        oracle && trio.upstream ? { spec: oracle, upstream: trio.upstream } : undefined,
      ),
  );
}
