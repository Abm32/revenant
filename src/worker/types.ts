// Shared types for the resurrection worker (task 10).
// Contract: see .kiro/specs/revenant-core/design.md ("Worker") and
// Requirement 6.1-6.6, 8.1-8.5 in requirements.md.
//
// The worker is the only part of Revenant that spawns external processes
// (kiro-cli, npm publish, git, gh) and touches the filesystem outside tests.
// Every process spawn goes through a single injectable `Spawner` abstraction
// so tests can supply a fake and never invoke the real tools
// (.kiro/steering/tech.md: "Untrusted code executes only in a child process";
// git-conventions.md forbids publish/push without explicit approval).

/** A completed spawned process result. Captured, not streamed, so stages can
 *  record the full output of a failing step (Requirement 6.4, 6.6). */
export interface SpawnResult {
  /** Process exit code; `null` when the process was killed by a signal. */
  code: number | null;
  /** Signal that killed the process, if any (e.g. "SIGKILL" on timeout). */
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  /** True when the process was killed because it exceeded `timeoutMs`. */
  timedOut: boolean;
}

/** Options for one spawn. */
export interface SpawnOptions {
  /** Command-line arguments (argv, without the command itself). */
  args: string[];
  /** Working directory. The worker always confines this to the scratch
   *  directory for untrusted work (.kiro/steering/structure.md: nothing
   *  outside `.morgue/` except `crypt/`). */
  cwd: string;
  /** Hard time budget; the process is killed and `timedOut` set when exceeded
   *  (Requirement 6.4). */
  timeoutMs: number;
  /** Extra environment variables merged over the current environment. */
  env?: Record<string, string>;
  /** Fed to the child's stdin and then closed. Used for large prompts. */
  input?: string;
  /** When true, the child attaches to the parent's terminal: stdin, stdout,
   *  and stderr are inherited instead of piped, so an interactive tool can
   *  prompt the user (for example `npm publish`'s two-factor web auth, which
   *  fails with `EOTP` without a TTY). The captured `stdout`/`stderr` on the
   *  result are then empty, since nothing is piped. Used only for the real
   *  `npm publish` call (Requirement 16.13); every other spawn stays piped so
   *  its output can be captured and judged. */
  inheritStdio?: boolean;
}

/**
 * Spawns one process and resolves with its captured output. Never rejects for
 * a non-zero exit or a timeout — those are reported in `SpawnResult` so callers
 * decide how a stage fails. Injected everywhere so tests pass a fake and the
 * real tools (kiro-cli, npm, git, gh) are never run in tests.
 */
export type Spawner = (command: string, options: SpawnOptions) => Promise<SpawnResult>;

/** One entry in a resurrection's stage log (Requirement 6.6). */
export interface StageLogEntry {
  stage: StageName;
  startedAt: string; // ISO date
  endedAt: string; // ISO date
  outcome: "ok" | "failed";
}

export type StageName = "exhume" | "autopsy" | "modernize" | "trial" | "rise";

/** Thrown by a stage that fails or exceeds its budget. Carries the captured
 *  output so the CLI can record/print it and leave the corpse untouched
 *  (Requirement 6.4). */
export class StageError extends Error {
  constructor(
    readonly stage: StageName,
    readonly output: string,
    message?: string,
  ) {
    super(message ?? `stage ${stage} failed`);
    this.name = "StageError";
  }
}
