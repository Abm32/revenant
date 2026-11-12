// autopsy: run the coroner agent through Kiro CLI headless mode (task 10.3).
// Contract: see .kiro/specs/revenant-core/design.md ("Worker", autopsy) and
// Requirement 6.2.
//
// The coroner examines `corpse/` in the scratch directory and writes
// `autopsy.md` (identity, public API, EARS behaviour, cause of death,
// uncertainties) and `surface.json` (one entry per exported function). We then
// read and validate `surface.json` with the pure `parseSurface` so a malformed
// surface fails the stage here rather than deep inside the trial.
//
// Tool trust is limited to file read/write: the coroner examines and writes
// two files, nothing else (design.md security note; the coroner agent itself
// also declares `fs_read`/`fs_write`). The spawner is injected so tests never
// run the real kiro-cli.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSurface, type Surface } from "../lib/trial/surface";
import { runKiro } from "./run-kiro";
import { StageError, type Spawner } from "./types";

/** Default time budget for the autopsy (Requirement 6.4). */
export const DEFAULT_AUTOPSY_TIMEOUT_MS = 10 * 60_000;

/** The coroner is read/write only: it examines the corpse and writes two
 *  files. It must not run shell or the network (agent definition + design.md). */
export const CORONER_TRUST_TOOLS = ["fs_read", "fs_write"];

const CORONER_PROMPT =
  "Perform the autopsy of the npm package in `corpse/`. Produce `autopsy.md` and `surface.json` " +
  "in this working directory exactly as your agent instructions specify. Do not modify `corpse/`.";

export interface AutopsyResult {
  /** Parsed, validated `surface.json` (used by modernize and the trial). */
  surface: Surface;
  /** Raw surface JSON as written, carried into later stages/records. */
  surfaceJson: unknown;
  /** Path to the autopsy markdown. */
  autopsyPath: string;
}

/**
 * Run the coroner over the exhumed corpse. Throws `StageError('autopsy', …)` on
 * a kiro-cli failure (surfaced by `runKiro`) or when the produced
 * `surface.json` is missing or malformed.
 */
export async function autopsy(
  spawn: Spawner,
  scratchDir: string,
  options: { timeoutMs?: number; model?: string } = {},
): Promise<AutopsyResult> {
  await runKiro(spawn, {
    agent: "coroner",
    prompt: CORONER_PROMPT,
    cwd: scratchDir,
    timeoutMs: options.timeoutMs ?? DEFAULT_AUTOPSY_TIMEOUT_MS,
    trustTools: CORONER_TRUST_TOOLS,
    stage: "autopsy",
    model: options.model,
  });

  const surfacePath = join(scratchDir, "surface.json");
  let surfaceJson: unknown;
  try {
    surfaceJson = JSON.parse(readFileSync(surfacePath, "utf8"));
  } catch (err) {
    throw new StageError(
      "autopsy",
      String(err),
      "coroner did not produce a readable surface.json",
    );
  }

  let surface: Surface;
  try {
    surface = parseSurface(surfaceJson);
  } catch (err) {
    throw new StageError("autopsy", String(err), "coroner produced an invalid surface.json");
  }

  return { surface, surfaceJson, autopsyPath: join(scratchDir, "autopsy.md") };
}
