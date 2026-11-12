// runKiro: the single place that drives Kiro CLI headless mode (task 10.1).
// Contract: see .kiro/specs/revenant-core/design.md ("Worker", `runKiro`) and
// Requirement 6.2, 6.3, 6.4.
//
// Every autopsy/modernize stage goes through here. It spawns
//   kiro-cli chat --no-interactive --agent <agent> --trust-tools=<csv> <prompt>
// with the scratch directory as the working directory, a hard timeout, and
// captured output. Tool trust is limited to what a stage needs (design.md
// security note). The spawner is injected so tests use a fake and never run
// the real kiro-cli (.kiro/steering/tech.md: the worker shells out to
// `kiro-cli chat --no-interactive`; tests must not).
//
// Flags verified against `kiro-cli chat --help` (kiro-cli 2.0.1):
//   --no-interactive         run without expecting user input
//   --agent <AGENT>          context profile / custom agent to use
//   --trust-tools <NAMES>    trust only this comma-separated set of tools
//   [INPUT]                  the first (and here only) question/prompt
// `kiro-cli --version` prints "kiro-cli <semver>" and is recorded in the crypt
// record (Requirement 8.1).

import type { Spawner } from "./types";
import { StageError, type StageName } from "./types";

/** The kiro-cli executable name. Overridable via env for odd installs. */
export const KIRO_CLI = process.env.KIRO_CLI_BIN ?? "kiro-cli";

export interface RunKiroOptions {
  /** Custom agent to load (`coroner` or `necromancer`). */
  agent: string;
  /** The prompt passed as the chat INPUT argument. */
  prompt: string;
  /** Working directory; always a scratch directory under `.morgue/`. */
  cwd: string;
  /** Hard time budget for the whole invocation (Requirement 6.4). */
  timeoutMs: number;
  /** Tools the agent may use without prompting. Limited per stage
   *  (design.md). Passed as `--trust-tools=a,b,c`. */
  trustTools: string[];
  /** The stage name this call belongs to, for `StageError`. */
  stage: StageName;
  /** Optional model override. */
  model?: string;
}

export interface RunKiroResult {
  stdout: string;
  stderr: string;
}

/**
 * Run one headless Kiro CLI invocation for a stage. Builds the argv exactly as
 * verified against `kiro-cli chat --help`, spawns it through the injected
 * `spawn`, and fails the stage (throws `StageError` carrying the captured
 * output) on a timeout or a non-zero exit (Requirement 6.4). On success returns
 * the captured stdout/stderr.
 */
export async function runKiro(
  spawn: Spawner,
  options: RunKiroOptions,
): Promise<RunKiroResult> {
  const args = ["chat", "--no-interactive", "--agent", options.agent];

  // `--trust-tools=` (empty) trusts no tools; a non-empty list trusts exactly
  // those. Always pass the flag so the agent cannot silently use everything.
  args.push(`--trust-tools=${options.trustTools.join(",")}`);

  if (options.model) {
    args.push("--model", options.model);
  }

  // The prompt is the positional INPUT argument, passed last.
  args.push(options.prompt);

  const result = await spawn(KIRO_CLI, {
    args,
    cwd: options.cwd,
    timeoutMs: options.timeoutMs,
  });

  if (result.timedOut) {
    throw new StageError(
      options.stage,
      joinOutput(result.stdout, result.stderr),
      `kiro-cli timed out after ${options.timeoutMs}ms`,
    );
  }
  if (result.code !== 0) {
    throw new StageError(
      options.stage,
      joinOutput(result.stdout, result.stderr),
      `kiro-cli exited with code ${result.code ?? "null"}`,
    );
  }

  return { stdout: result.stdout, stderr: result.stderr };
}

/**
 * Query the installed Kiro CLI version string, recorded in the crypt record
 * (Requirement 8.1). Returns a trimmed version like "kiro-cli 2.0.1", or
 * `"unknown"` when the CLI cannot be run, so recording never fails.
 */
export async function kiroCliVersion(spawn: Spawner, cwd: string): Promise<string> {
  const result = await spawn(KIRO_CLI, {
    args: ["--version"],
    cwd,
    timeoutMs: 10_000,
  });
  if (result.code !== 0) return "unknown";
  const out = result.stdout.trim();
  return out.length > 0 ? out : "unknown";
}

function joinOutput(stdout: string, stderr: string): string {
  return [stdout.trim(), stderr.trim()].filter((s) => s.length > 0).join("\n");
}
