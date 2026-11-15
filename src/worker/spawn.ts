// The real process spawner and stage-log helpers (task 10).
// Contract: see .kiro/specs/revenant-core/design.md ("Worker").
//
// `nodeSpawner` is the single concrete `Spawner` used in production; every
// stage receives a `Spawner` by injection so tests substitute a fake and never
// run kiro-cli, npm, git, or gh (.kiro/steering/tech.md). The spawner captures
// stdout/stderr, enforces a hard timeout by killing the process, and resolves
// (never rejects) with the outcome so stages own their own failure policy.

import { spawn } from "node:child_process";
import type { SpawnOptions, SpawnResult, Spawner, StageLogEntry, StageName } from "./types";

/**
 * Concrete spawner over `node:child_process`. Captures output, applies a hard
 * timeout (kills with SIGKILL and marks `timedOut`), and never rejects: a
 * non-zero exit is reported in the result, not thrown.
 */
export const nodeSpawner: Spawner = (command: string, options: SpawnOptions) =>
  new Promise<SpawnResult>((resolve) => {
    // When `inheritStdio` is set the child attaches to the parent's terminal so
    // an interactive tool (the real `npm publish`, Requirement 16.13) can show
    // and read its auth prompt; nothing is piped, so captured output is empty.
    // Otherwise the worker runs headless: never inherit a TTY, pipe so we can
    // capture stdout/stderr.
    const inherit = options.inheritStdio === true;
    const child = spawn(command, options.args, {
      cwd: options.cwd,
      env: options.env ? { ...process.env, ...options.env } : process.env,
      stdio: inherit ? "inherit" : ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutMs);

    child.stdout?.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    child.stderr?.on("data", (d: Buffer) => {
      stderr += d.toString();
    });

    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr, timedOut });
    };

    child.on("error", (err) => {
      // Spawn failure (command not found, etc.): report as a non-zero outcome
      // with the error on stderr rather than rejecting.
      stderr += `${(err as Error).message}\n`;
      finish(null, null);
    });
    child.on("close", (code, signal) => finish(code, signal));

    if (options.input !== undefined) {
      child.stdin?.end(options.input);
    } else {
      child.stdin?.end();
    }
  });

/** Append-only stage log. Each stage records its start, end, and outcome
 *  (Requirement 6.6). */
export class StageLog {
  private readonly entries: StageLogEntry[] = [];

  /** Run `body` as a timed stage, recording start/end and the outcome. On
   *  failure the entry is marked `failed` and the error is rethrown so the
   *  pipeline stops with the corpse untouched (Requirement 6.4). `now` is
   *  injectable for deterministic tests. */
  async run<T>(
    stage: StageName,
    body: () => Promise<T>,
    now: () => Date = () => new Date(),
  ): Promise<T> {
    const startedAt = now().toISOString();
    try {
      const result = await body();
      this.entries.push({ stage, startedAt, endedAt: now().toISOString(), outcome: "ok" });
      return result;
    } catch (err) {
      this.entries.push({ stage, startedAt, endedAt: now().toISOString(), outcome: "failed" });
      throw err;
    }
  }

  /** A copy of the recorded entries, in order. */
  toArray(): StageLogEntry[] {
    return [...this.entries];
  }
}
