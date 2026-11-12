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

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runKiro } from "./run-kiro";
import { StageError, type Spawner } from "./types";
import type { Exorcism } from "../lib/trial/types";

/** Default time budget for modernization (Requirement 6.4). Larger than the
 *  autopsy: the necromancer may install deps and run tests. */
export const DEFAULT_MODERNIZE_TIMEOUT_MS = 20 * 60_000;

/** The necromancer edits files and runs the package's own tests, so it needs
 *  shell in addition to file read/write — and nothing more. */
export const NECROMANCER_TRUST_TOOLS = ["fs_read", "fs_write", "execute_bash"];

const NECROMANCER_PROMPT =
  "Raise the npm package in `corpse/` using `autopsy.md` and `surface.json`. Produce `risen/` and, " +
  "when a security fix changes observable behaviour, `risen/exorcisms.json`, exactly as your agent " +
  "instructions specify. Do not modify `corpse/`. Do not publish or push.";

export interface ModernizeResult {
  /** Directory of the risen package (`<scratchDir>/risen`). */
  risenDir: string;
  /** Declared, validated exorcisms (empty when none). */
  exorcisms: Exorcism[];
}

/**
 * Run the necromancer over the autopsied corpse. Throws
 * `StageError('modernize', …)` on a kiro-cli failure, a missing `risen/`
 * directory, or a malformed `exorcisms.json`.
 */
export async function modernize(
  spawn: Spawner,
  scratchDir: string,
  options: { timeoutMs?: number; model?: string } = {},
): Promise<ModernizeResult> {
  await runKiro(spawn, {
    agent: "necromancer",
    prompt: NECROMANCER_PROMPT,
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

  return { risenDir, exorcisms: readExorcisms(risenDir) };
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
    return { fn: o.fn, when: o.when, reason: o.reason };
  });
}
