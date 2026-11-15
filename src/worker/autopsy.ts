// autopsy: run the coroner agent through Kiro CLI headless mode (task 10.3),
// then validate and reconcile its surface against ground truth
// (revenant-hardening task 3.1, 3.2).
// Contract: see .kiro/specs/revenant-core/design.md ("Worker", autopsy) and
// Requirement 6.2; .kiro/specs/revenant-hardening/design.md ("Autopsy with
// reconciliation") and Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6.
//
// The coroner examines `corpse/` in the scratch directory and writes
// `autopsy.md` (identity, public API, EARS behaviour, cause of death,
// uncertainties) and `surface.json` (one entry per exported function). We then
//   1. read and schema-validate `surface.json` with the pure `parseSurface`;
//   2. load the corpse in a child process to obtain the ground-truth exports
//      (`probeExports`) — the authoritative set of functions, not the agent's
//      reading (Requirement 2.4);
//   3. reconcile the surface against ground truth with the pure `reconcile`.
// On a schema or reconciliation failure we re-run the coroner with the specific
// errors, up to `MAX_CORONER_ATTEMPTS`. When the attempts are exhausted the
// stage fails recording the checks that still failed (Requirement 3.4). The
// number of attempts and the final reconciliation are returned for the crypt
// record (Requirement 3.5).
//
// Tool trust is limited to file read/write: the coroner examines and writes
// two files, nothing else (design.md security note; the coroner agent itself
// also declares `fs_read`/`fs_write`). The spawner is injected so tests never
// run the real kiro-cli. The ground-truth probe loads the corpse only in a
// child process with a timeout (Requirement 2.2); the probe function is
// injected too so tests supply ground truth without forking.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_PROBE_TIMEOUT_MS,
  probeExports,
  reconcile,
  type GroundTruth,
  type Reconciliation,
} from "../lib/trial/exports";
import { parseSurface, type Surface } from "../lib/trial/surface";
import { runKiro } from "./run-kiro";
import { StageError, type Spawner } from "./types";

/** Default time budget for the autopsy (Requirement 6.4). */
export const DEFAULT_AUTOPSY_TIMEOUT_MS = 10 * 60_000;

/** The coroner is read/write only: it examines the corpse and writes two
 *  files. It must not run shell or the network (agent definition + design.md). */
export const CORONER_TRUST_TOOLS = ["fs_read", "fs_write"];

/** Bounded number of coroner attempts before the autopsy stage fails
 *  (Requirement 3.3, 3.4; design "Autopsy with reconciliation"). */
export const MAX_CORONER_ATTEMPTS = 3;

const CORONER_PROMPT =
  "Perform the autopsy of the npm package in `corpse/`. Produce `autopsy.md` and `surface.json` " +
  "in this working directory exactly as your agent instructions specify. Do not modify `corpse/`.";

/** The signature of the ground-truth probe, injected so tests can supply the
 *  ground truth directly instead of forking a child process. */
export type ProbeFn = (cwd: string, entry: string, timeoutMs?: number) => Promise<GroundTruth>;

export interface AutopsyResult {
  /** Parsed, validated and reconciled `surface.json`. */
  surface: Surface;
  /** Raw surface JSON as written, carried into later stages/records. */
  surfaceJson: unknown;
  /** Path to the autopsy markdown. */
  autopsyPath: string;
  /** Ground-truth exports obtained by loading the corpse (Requirement 2.1). */
  groundTruth: GroundTruth;
  /** How many coroner attempts were used (Requirement 3.5). */
  attempts: number;
  /** The final reconciliation of surface against ground truth (Requirement
   *  3.5): `ok` on an accepted surface. */
  reconciliation: Reconciliation;
}

export interface AutopsyOptions {
  timeoutMs?: number;
  model?: string;
  /** Per-attempt time budget for the ground-truth probe. */
  probeTimeoutMs?: number;
  /** Probe seam; defaults to the real child-process probe. Tests inject a
   *  fake so the suite never loads a corpse (.kiro/steering/testing.md). */
  probe?: ProbeFn;
  /** Max coroner attempts; defaults to {@link MAX_CORONER_ATTEMPTS}. */
  maxAttempts?: number;
  /** Optional per-attempt observer (revenant-hardening Requirement 15.2).
   *  Fired once per coroner attempt with the surface the coroner produced (null
   *  when it did not parse) and the reconciliation against ground truth (null
   *  before the probe ran). Lets the worker record the coroner surface and each
   *  reconciliation round in the ritual log AS the autopsy happens. */
  onAttempt?: (info: {
    round: number;
    surface: Surface | null;
    reconciliation: Reconciliation | null;
  }) => void;
}

/**
 * Render the schema/reconciliation problems of one attempt as the specific
 * feedback the coroner is given on the next attempt (Requirement 3.3). Pure.
 */
export function describeReconciliation(r: Reconciliation): string {
  const parts: string[] = [];
  if (r.missing.length > 0) {
    parts.push(
      `These exports exist in the loaded module but are missing from surface.json; add them: ${r.missing.join(", ")}.`,
    );
  }
  if (r.extra.length > 0) {
    parts.push(
      `These surface.json entries name exports that do not exist in the loaded module; remove them: ${r.extra.join(", ")}.`,
    );
  }
  if (r.arityMismatch.length > 0) {
    parts.push(
      "These entries declare the wrong arity (fix `arity` and `params` length to match the loaded module): " +
        r.arityMismatch
          .map((m) => `${m.name} (declared ${m.surface}, actual ${m.truth})`)
          .join(", ") +
        ".",
    );
  }
  return parts.join(" ");
}

/** Prompt addendum naming the authoritative export list so the coroner
 *  annotates only exports that exist in ground truth (Requirement 3.6). Pure. */
export function groundTruthInstruction(truth: GroundTruth): string {
  const list = truth.exports.map((e) => `${e.name}/${e.arity}`).join(", ");
  return (
    "The corpse's resolved entry point was loaded in a child process. Its function exports " +
    `(name/arity) are exactly: ${list || "(none)"}. ` +
    "Describe a parameter spec for every one of these exports and for no others: do not add an " +
    "export absent from this list, do not omit one present in it, and make each entry's arity match."
  );
}

/**
 * Run the coroner over the exhumed corpse, then validate and reconcile its
 * surface against the ground-truth exports, re-running the coroner with the
 * specific errors up to a bounded number of attempts.
 *
 * Throws `StageError('autopsy', …)` on a kiro-cli failure (surfaced by
 * `runKiro`), when the coroner never produces a readable/valid `surface.json`,
 * when the ground-truth probe fails (Requirement 2.3: never fall back to an
 * agent-declared list), or when the attempts are exhausted without a conforming
 * surface (Requirement 3.4).
 */
export async function autopsy(
  spawn: Spawner,
  scratchDir: string,
  options: AutopsyOptions = {},
): Promise<AutopsyResult> {
  const probe: ProbeFn = options.probe ?? probeExports;
  const probeTimeoutMs = options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const maxAttempts = options.maxAttempts ?? MAX_CORONER_ATTEMPTS;
  const corpseDir = join(scratchDir, "corpse");
  const surfacePath = join(scratchDir, "surface.json");
  const autopsyPath = join(scratchDir, "autopsy.md");

  // Feedback appended to the prompt on a retry: ground-truth list and/or the
  // specific reconciliation errors from the previous attempt.
  let feedback = "";
  let lastReconciliation: Reconciliation | undefined;
  let lastFailure = "";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await runKiro(spawn, {
      agent: "coroner",
      prompt: feedback ? `${CORONER_PROMPT}\n\n${feedback}` : CORONER_PROMPT,
      cwd: scratchDir,
      timeoutMs: options.timeoutMs ?? DEFAULT_AUTOPSY_TIMEOUT_MS,
      trustTools: CORONER_TRUST_TOOLS,
      stage: "autopsy",
      model: options.model,
    });

    // Schema validation (Requirement 3.1). A missing or malformed file is a
    // retriable failure: tell the coroner and try again.
    let surfaceJson: unknown;
    let surface: Surface;
    try {
      surfaceJson = JSON.parse(readFileSync(surfacePath, "utf8"));
      surface = parseSurface(surfaceJson);
    } catch (err) {
      lastFailure = `surface.json invalid: ${String(err)}`;
      feedback =
        "Your previous surface.json could not be used. " +
        `${lastFailure} Produce a surface.json that conforms to the schema in your instructions.`;
      lastReconciliation = undefined;
      options.onAttempt?.({ round: attempt, surface: null, reconciliation: null });
      continue;
    }

    // Ground truth: load the corpse in a child process against the same entry
    // the trial loads (Requirement 2.5). A probe failure is a stage failure;
    // we never fall back to the agent's export list (Requirement 2.3).
    let truth: GroundTruth;
    try {
      truth = await probe(corpseDir, surface.entry, probeTimeoutMs);
    } catch (err) {
      throw new StageError(
        "autopsy",
        String(err),
        "ground-truth probe failed to load the corpse entry point",
      );
    }

    // Reconcile (Requirement 3.2).
    const reconciliation = reconcile(surface, truth);
    lastReconciliation = reconciliation;
    options.onAttempt?.({ round: attempt, surface, reconciliation });
    if (reconciliation.ok) {
      return {
        surface,
        surfaceJson,
        autopsyPath,
        groundTruth: truth,
        attempts: attempt,
        reconciliation,
      };
    }

    // Retry with the specific errors and the authoritative export list
    // (Requirement 3.3, 3.6).
    lastFailure = describeReconciliation(reconciliation);
    feedback = `${groundTruthInstruction(truth)} ${lastFailure}`;
  }

  // Attempts exhausted without a conforming surface (Requirement 3.4): record
  // which checks still failed on the final attempt.
  throw new StageError(
    "autopsy",
    lastReconciliation ? JSON.stringify(lastReconciliation) : lastFailure,
    `coroner did not produce a conforming surface.json in ${maxAttempts} attempts: ${lastFailure}`,
  );
}
