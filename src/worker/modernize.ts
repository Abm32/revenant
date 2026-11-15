// modernize: run the necromancer agent through Kiro CLI headless mode
// (task 10.4).
// Contract: see .kiro/specs/revenant-core/design.md ("Worker", modernize) and
// Requirement 6.3.
//
// Given the exhumed `corpse/`, `autopsy.md`, and `surface.json`, the
// necromancer writes `risen/` — a Node.js 22 modernization that keeps the
// public API surface unchanged, replaces dead dependencies, addresses known
// advisories, and declares each intended difference in `risen/exorcisms.json`.
// We then confirm `risen/` exists and read any declared exorcisms (validated
// so a malformed file fails this stage, not the trial).
//
// The necromancer needs shell (to install and run the package's own tests), so
// its trust list includes `execute_bash` in addition to file read/write — the
// minimum for this stage (design.md security note; matches the agent
// definition). The spawner is injected so tests never run the real kiro-cli.

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runKiro } from "./run-kiro";
import { StageError, type Spawner } from "./types";
import type { Exorcism, Outcome, WitnessFailure } from "../lib/trial/types";
import {
  accountingComplete,
  parseAdvisoryAccounting,
  type AdvisoryAccounting,
  type AdvisoryDisposition,
  type AdvisoryRecord,
} from "../lib/advisories";
import type { Known } from "../lib/types";

/** Default time budget for modernization (Requirement 6.4; raised to 30
 *  minutes in revenant-hardening Requirement 17.5). Larger than the autopsy:
 *  the necromancer may install deps and run the corpse's own tests. The
 *  resurrect command can override it with `--modernize-timeout-min N`. */
export const DEFAULT_MODERNIZE_TIMEOUT_MS = 30 * 60_000;

/** Bounded number of extra necromancer repair rounds when the trial reports
 *  drift — a divergence a declared exorcism matched but the corpse was not
 *  advisory-vulnerable on (revenant-hardening Requirement 13.4, 13.5). The
 *  first modernize is round 0; up to this many repair rounds follow. */
export const MAX_REPAIR_ROUNDS = 2;

/** One drift counterexample fed back to the necromancer for repair: the
 *  function, the exact input, and the corpse's correct behaviour on it. The
 *  necromancer must restore corpse behaviour on this input while keeping the
 *  security fix (revenant-hardening Requirement 13.4). */
export interface DriftCounterexample {
  fn: string;
  input: unknown[];
  corpse: unknown;
  risen: unknown;
}

/** File the worker writes with the drift counterexamples so the necromancer
 *  repairs exactly those inputs (revenant-hardening Requirement 13.4). */
export const REPAIR_INPUT_FILE = "repair-input.json";

/** The necromancer edits files and runs the package's own tests, so it needs
 *  shell in addition to file read/write — and nothing more. */
export const NECROMANCER_TRUST_TOOLS = ["fs_read", "fs_write", "execute_bash"];

const NECROMANCER_PROMPT =
  "Raise the npm package in `corpse/` using `autopsy.md` and `surface.json`. Produce `risen/` and, " +
  "when a security fix changes observable behaviour, `risen/exorcisms.json`, exactly as your agent " +
  "instructions specify. `advisories-input.json` in this directory is the ONLY source of truth about " +
  "advisories affecting this version: write `risen/advisories.json` with exactly one entry per advisory " +
  "id it lists, and never reason about any advisory not in that file. For each advisory it also names, " +
  "where available, the corpse source and the upstream fixed-version source (`upstreamSourceDir`): read " +
  "the upstream fix and port it faithfully rather than inventing your own — your claimed fix will be " +
  "checked against that upstream version. Port the MINIMAL security fix only: never import unrelated " +
  "upstream behaviour changes, features, or refactors, even when the upstream release that carries the " +
  "fix bundles them. Every exorcism must carry one or more `witnesses`; each witness is the COMPLETE " +
  "argument list of one call, applied as `fn(...witness)`, so a function that takes one array argument " +
  "needs a witness of the form `[[...]]`. Do not " +
  "modify `corpse/`. Do not publish or push.";

/** Repair-mode prompt (revenant-hardening Requirement 13.4). Run when a trial
 *  round found drift — a divergence a declared exorcism matched but on an input
 *  the advisory did not make the corpse vulnerable on. The necromancer must
 *  restore corpse behaviour on exactly those inputs while keeping the security
 *  fix, and must NOT widen any exorcism to relabel the drift. */
const REPAIR_PROMPT =
  "The trial found DRIFT in your `risen/` package: inputs on which risen diverges from the corpse but " +
  "the carried advisory does NOT make the corpse vulnerable, so the divergence is not a security fix — " +
  "it is an unrelated behaviour change that must be removed. `repair-input.json` in this directory lists " +
  "each drift input with the corpse's correct result and risen's wrong result. Edit `risen/` so that on " +
  "EACH of those inputs the risen package reproduces the corpse's result EXACTLY, while keeping the " +
  "security fix for the advisories in `advisories-input.json` intact (the attack inputs the advisory " +
  "makes the corpse vulnerable on must still be fixed). Do NOT widen or add an exorcism to relabel the " +
  "drift: an exorcism may cover only inputs on which the advisory makes the corpse vulnerable. Keep " +
  "`risen/advisories.json` and `risen/exorcisms.json` consistent with the minimal fix. Do not modify " +
  "`corpse/`. Do not publish or push.";

/** File the worker writes with the exorcism witnesses the trial rejected, so
 *  the necromancer corrects exactly those (revenant-hardening Requirement 20). */
export const WITNESS_REPAIR_INPUT_FILE = "witness-repair-input.json";

/** Witness-repair prompt (revenant-hardening Requirement 20). Run when a trial
 *  round rejected declared witnesses. The fix itself may be right; the
 *  evidence for it is not. */
const WITNESS_REPAIR_PROMPT =
  "The trial REJECTED witnesses in `risen/exorcisms.json`. `witness-repair-input.json` in this directory " +
  "lists each rejected witness with the reason. A witness is the COMPLETE argument list of one call: the " +
  "trial calls `fn(...witness)` on corpse and risen, so a function that takes one array argument needs a " +
  "witness of the form `[[...]]`, not `[...]`. The trial compares the returned value or thrown error AND " +
  "any change the call makes to `Object.prototype`, `Array.prototype`, `Function.prototype`, " +
  "`String.prototype` or `Object`; a witness is valid only when the exorcism predicate matches it and " +
  "corpse and risen differ in that comparison. For each rejected witness either correct it so that it " +
  "really demonstrates the fix, or remove it if it demonstrates nothing; if the fix is not real on that " +
  "input, fix `risen/` instead. Every exorcism must keep one or more valid witnesses. Do NOT weaken the " +
  "security fix, do NOT widen a predicate, and do NOT change behaviour on any other input. Do not modify " +
  "`corpse/`. Do not publish or push.";

/** What the next necromancer round must repair, derived from a trial result
 *  (revenant-hardening Requirement 20.1). Pure. */
export function repairPlan(trial: {
  possessions: { fn: string; input: unknown[]; corpse: Outcome; risen: Outcome }[];
  witnessFailures?: WitnessFailure[];
}): { drift: DriftCounterexample[]; witnesses: WitnessFailure[]; needed: boolean } {
  const drift = trial.possessions.map((p) => ({
    fn: p.fn,
    input: p.input,
    corpse: p.corpse.kind === "return" ? p.corpse.value : null,
    risen: p.risen.kind === "return" ? p.risen.value : null,
  }));
  const witnesses = trial.witnessFailures ?? [];
  return { drift, witnesses, needed: drift.length > 0 || witnesses.length > 0 };
}

/** The necromancer prompt for a round: the ordinary prompt when nothing is to
 *  be repaired, otherwise the drift and/or witness repair instructions
 *  (revenant-hardening Requirement 13.4, 20.2). Pure. */
export function necromancerPrompt(driftCount: number, witnessCount: number): string {
  if (driftCount === 0 && witnessCount === 0) return NECROMANCER_PROMPT;
  return [driftCount > 0 ? REPAIR_PROMPT : "", witnessCount > 0 ? WITNESS_REPAIR_PROMPT : ""]
    .filter((p) => p.length > 0)
    .join("\n\n");
}

/** File the worker writes with the advisories affecting the corpse version so
 *  the necromancer uses the real data verbatim instead of its own memory
 *  (revenant-hardening Requirement 10.1, 10.2). */
export const ADVISORIES_INPUT_FILE = "advisories-input.json";

export interface ModernizeResult {
  /** Directory of the risen package (`<scratchDir>/risen`). */
  risenDir: string;
  /** Declared, validated exorcisms (empty when none). */
  exorcisms: Exorcism[];
  /** The advisory accounting carried through the resurrection (revenant-
   *  hardening Requirement 10.7). `known: false` when OSV data was unavailable
   *  (Requirement 10.6). */
  advisoryAccounting: AdvisoryAccounting;
}

/**
 * Run the necromancer over the autopsied corpse. Throws
 * `StageError('modernize', …)` on a kiro-cli failure, a missing `risen/`
 * directory, a malformed `exorcisms.json`, or an advisory accounting that does
 * not account for exactly the supplied advisories (revenant-hardening
 * Requirement 10.4).
 *
 * @param advisories the advisories affecting the corpse version, from OSV. When
 *   unknown (OSV unavailable) the accounting is recorded as unknown and the
 *   necromancer is told the data was unavailable (Requirement 10.6).
 */
export async function modernize(
  spawn: Spawner,
  scratchDir: string,
  advisories: Known<AdvisoryRecord[]> = { known: true, value: [] },
  options: {
    timeoutMs?: number;
    model?: string;
    oracleSources?: OracleSourceRef[];
    /** Drift counterexamples from a previous trial round. When present the
     *  necromancer is run in repair mode: it must restore corpse behaviour on
     *  exactly these inputs while keeping the security fix (revenant-hardening
     *  Requirement 13.4). */
    repair?: DriftCounterexample[];
    /** Witnesses the previous trial round rejected. When present the
     *  necromancer must correct them (revenant-hardening Requirement 20). */
    witnessRepair?: WitnessFailure[];
  } = {},
): Promise<ModernizeResult> {
  // Hand the necromancer the real advisory data verbatim, together with the
  // corpse and upstream fixed-version source paths so it can port the real fix
  // (revenant-hardening Requirement 10.1, 11.2).
  writeAdvisoriesInput(scratchDir, advisories, options.oracleSources ?? []);

  // In repair mode, hand the necromancer the drift counterexamples and switch
  // to the repair prompt (revenant-hardening Requirement 13.4).
  const drift = options.repair ?? [];
  const witnessRepair = options.witnessRepair ?? [];
  // A repair file left by an earlier round would put the agent in the wrong
  // mode, so each file exists only when this round has that kind of repair.
  rmSync(join(scratchDir, REPAIR_INPUT_FILE), { force: true });
  rmSync(join(scratchDir, WITNESS_REPAIR_INPUT_FILE), { force: true });
  if (drift.length > 0) writeRepairInput(scratchDir, drift);
  if (witnessRepair.length > 0) {
    writeFileSync(
      join(scratchDir, WITNESS_REPAIR_INPUT_FILE),
      JSON.stringify({ rejectedWitnesses: witnessRepair }, null, 2) + "\n",
      "utf8",
    );
  }

  await runKiro(spawn, {
    agent: "necromancer",
    prompt: necromancerPrompt(drift.length, witnessRepair.length),
    cwd: scratchDir,
    timeoutMs: options.timeoutMs ?? DEFAULT_MODERNIZE_TIMEOUT_MS,
    trustTools: NECROMANCER_TRUST_TOOLS,
    stage: "modernize",
    model: options.model,
  });

  const risenDir = join(scratchDir, "risen");
  if (!existsSync(risenDir)) {
    throw new StageError("modernize", "", "necromancer did not produce a risen/ directory");
  }

  const exorcisms = readExorcisms(risenDir);
  const advisoryAccounting = readAndValidateAccounting(risenDir, advisories, exorcisms);
  return { risenDir, exorcisms, advisoryAccounting };
}

/** Per-advisory reference to the corpse source and the upstream fixed-version
 *  source, written into `advisories-input.json` so the necromancer can port
 *  the real fix rather than invent one (revenant-hardening Requirement 11.2).
 *  Paths are relative to the scratch directory. */
export interface OracleSourceRef {
  id: string;
  upstreamVersion: string;
  /** Directory of the upstream fixed-version source, or null when no oracle
   *  was available for this advisory (Requirement 11.3). */
  upstreamSourceDir: string | null;
  corpseSourceDir: string;
}

/** Write the supplied advisories to `advisories-input.json` so the necromancer
 *  reads the real data (Requirement 10.1), together with the corpse and
 *  upstream fixed-version source paths per advisory (Requirement 11.2). On
 *  unknown advisory data, writes a sentinel the necromancer is told means
 *  "advisory data unavailable". */
function writeAdvisoriesInput(
  scratchDir: string,
  advisories: Known<AdvisoryRecord[]>,
  oracleSources: OracleSourceRef[],
): void {
  const path = join(scratchDir, ADVISORIES_INPUT_FILE);
  const payload = advisories.known
    ? { known: true, advisories: advisories.value, oracleSources }
    : { known: false, why: advisories.why, advisories: [], oracleSources: [] };
  writeFileSync(path, JSON.stringify(payload, null, 2) + "\n", "utf8");
}

/** Write the drift counterexamples to `repair-input.json` so the necromancer
 *  restores corpse behaviour on exactly those inputs (revenant-hardening
 *  Requirement 13.4). */
function writeRepairInput(scratchDir: string, drift: DriftCounterexample[]): void {
  const path = join(scratchDir, REPAIR_INPUT_FILE);
  writeFileSync(path, JSON.stringify({ drift }, null, 2) + "\n", "utf8");
}

/**
 * Read and validate `risen/advisories.json` against the supplied advisories
 * and the declared exorcisms (Requirement 10.3, 10.4). Returns the accounting.
 *
 *  - When advisory data was unknown, the accounting is `{ known: false }`
 *    (Requirement 10.6) and no file is required.
 *  - Otherwise the file must exist, parse, account for exactly the supplied
 *    ids (each once, none extra), and every `fixed` entry that names an
 *    exorcism must match a declared exorcism. Any failure throws `StageError`.
 */
export function readAndValidateAccounting(
  risenDir: string,
  advisories: Known<AdvisoryRecord[]>,
  exorcisms: Exorcism[],
): AdvisoryAccounting {
  if (!advisories.known) {
    return { known: false, why: advisories.why };
  }
  const supplied = advisories.value.map((a) => a.id);

  // No advisories to account for: no file required, accounting is trivially
  // complete and clear.
  const path = join(risenDir, "advisories.json");
  if (supplied.length === 0 && !existsSync(path)) {
    return { known: true, supplied: [], dispositions: [] };
  }
  if (!existsSync(path)) {
    throw new StageError(
      "modernize",
      "",
      `necromancer did not write risen/advisories.json for ${supplied.length} supplied advisory id(s): ${supplied.join(", ")}`,
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new StageError("modernize", String(err), "risen/advisories.json is not valid JSON");
  }

  let dispositions: AdvisoryDisposition[];
  try {
    dispositions = parseAdvisoryAccounting(raw);
  } catch (err) {
    throw new StageError("modernize", "", (err as Error).message);
  }

  if (!accountingComplete(supplied, dispositions)) {
    const accounted = dispositions.map((d) => d.id);
    throw new StageError(
      "modernize",
      JSON.stringify({ supplied, accounted }),
      "risen/advisories.json does not account for exactly the supplied advisories " +
        "(each supplied id must appear exactly once and no other id may appear)",
    );
  }

  // Every `fixed` entry that names an exorcism must match a declared exorcism
  // covering the same advisory (Requirement 10.4): a fix cannot point at an
  // exorcism that does not exist. Exorcisms have no stable id field; the agent
  // convention (necromancer prompt rule 4b) is that an exorcism's `reason`
  // names the advisory id it addresses. So a `fixed` disposition that names an
  // exorcism is valid when some declared exorcism's `reason` mentions that
  // disposition's advisory id. This is robust to the free-form phrasing agents
  // use for the `exorcism` label while still rejecting a claimed fix with no
  // backing exorcism at all.
  for (const d of dispositions) {
    if (d.status !== "fixed" || d.exorcism === undefined) continue;
    const covered = exorcisms.some((e) => e.reason.includes(d.id));
    if (!covered) {
      throw new StageError(
        "modernize",
        JSON.stringify({ advisory: d.id, exorcism: d.exorcism, declared: exorcisms.map((e) => e.reason) }),
        `risen/advisories.json marks ${d.id} fixed by exorcism "${d.exorcism}", but no declared exorcism in risen/exorcisms.json names advisory ${d.id}`,
      );
    }
  }

  return { known: true, supplied, dispositions };
}

/**
 * Read and validate `risen/exorcisms.json`. Absent file means no exorcisms.
 * A present-but-malformed file fails the stage (so the trial never runs with a
 * bad exorcism set). Pure validation of already-read text.
 */
export function readExorcisms(risenDir: string): Exorcism[] {
  const path = join(risenDir, "exorcisms.json");
  if (!existsSync(path)) return [];

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new StageError("modernize", String(err), "risen/exorcisms.json is not valid JSON");
  }
  return parseExorcisms(raw);
}

/** Validate a parsed exorcisms value into `Exorcism[]`. Throws `StageError`
 *  with a specific message on any shape error. */
export function parseExorcisms(raw: unknown): Exorcism[] {
  if (!Array.isArray(raw)) {
    throw new StageError("modernize", "", "exorcisms.json must be an array");
  }
  return raw.map((e, i) => {
    if (typeof e !== "object" || e === null) {
      throw new StageError("modernize", "", `exorcisms[${i}] must be an object`);
    }
    const o = e as Record<string, unknown>;
    if (typeof o.fn !== "string" || o.fn.length === 0) {
      throw new StageError("modernize", "", `exorcisms[${i}].fn must be a non-empty string`);
    }
    if (typeof o.when !== "string" || o.when.length === 0) {
      throw new StageError("modernize", "", `exorcisms[${i}].when must be a non-empty string`);
    }
    if (typeof o.reason !== "string" || o.reason.length === 0) {
      throw new StageError("modernize", "", `exorcisms[${i}].reason must be a non-empty string`);
    }
    // Every exorcism must carry one or more witness inputs demonstrating the
    // intended difference (revenant-hardening Requirement 10.5). A witness is a
    // positional-argument array; the trial runs each against corpse and risen.
    if (!Array.isArray(o.witnesses) || o.witnesses.length === 0) {
      throw new StageError(
        "modernize",
        "",
        `exorcisms[${i}].witnesses must be a non-empty array of argument arrays`,
      );
    }
    const witnesses = o.witnesses.map((w, j) => {
      if (!Array.isArray(w)) {
        throw new StageError(
          "modernize",
          "",
          `exorcisms[${i}].witnesses[${j}] must be an array of positional arguments`,
        );
      }
      return w as unknown[];
    });
    return { fn: o.fn, when: o.when, reason: o.reason, witnesses };
  });
}
