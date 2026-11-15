// Trial runner: two isolated package processes (task 9.5).
// Contract: see .kiro/specs/revenant-core/design.md ("Trial harness",
// `runner.ts`) and Requirement 7.1, 7.7.
//
// Spawns two child processes — one for the corpse, one for the risen package —
// each loading its package via `child.ts` and answering `{ fn, args }` calls
// with an `Outcome`. A per-call timeout turns a hung call into a `timeout`
// outcome; a child that exits unexpectedly turns the in-flight call into a
// `crash` outcome (Requirement 7.7: crashes are outcomes, not harness
// failures). Both children are always terminated, including on error
// (`dispose`), so tests never leak processes.
//
// The child is authored in TypeScript (`child.ts`). Node cannot fork a `.ts`
// file directly, so it is transpiled once to a temporary `.mjs` with esbuild
// (already present as a Vitest dependency) and that file is forked.

import { type ChildProcess, fork } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import type { CallReply, Outcome } from "./types";

/** Default time budget for a single function call before it is a `timeout`. */
export const DEFAULT_CALL_TIMEOUT_MS = 2000;

/** Locate the `child.ts` source. Under Vitest / ts transpilation this module
 *  runs from its own source directory, so the sibling `./child.ts` resolves
 *  directly. When the worker is bundled by esbuild (the `npm run resurrect`
 *  bootstrap collapses `src/worker` and `src/lib` into one file), `import.meta`
 *  points at the bundle, which has no sibling `child.ts`; in that case we walk
 *  up from this module and from the current working directory to find the
 *  original `src/lib/trial/child.ts` in the project tree. */
export function locateChildSource(): string {
  const sibling = fileURLToPath(new URL("./child.ts", import.meta.url));
  if (existsSync(sibling)) return sibling;

  const rel = join("src", "lib", "trial", "child.ts");
  const starts = [dirname(fileURLToPath(import.meta.url)), process.cwd()];
  for (const start of starts) {
    let dir = start;
    for (;;) {
      const candidate = join(dir, rel);
      if (existsSync(candidate)) return candidate;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  throw new Error(
    `trial child source not found: looked for ${sibling} and ${rel} walking up from ${starts.join(", ")}`,
  );
}

/** Bundle `child.ts` (and the modules it imports, for example
 *  `side-effects.ts`) to a single temporary `.mjs` and return its path plus a
 *  cleanup function. Done once per process pair. Bundling (rather than a
 *  single-file transform) is required because `child.ts` now imports sibling
 *  modules, which a standalone transform would leave as unresolved `import`
 *  statements in the written temp file. */
function buildChildModule(): { path: string; cleanup: () => void } {
  const childTs = locateChildSource();
  const dir = mkdtempSync(join(tmpdir(), "revenant-trial-"));
  const outPath = join(dir, "child.mjs");
  buildSync({
    entryPoints: [childTs],
    outfile: outPath,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
  });
  return {
    path: outPath,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/** One running package process the runner talks to. */
export class PackageProcess {
  private child: ChildProcess;
  private nextId = 1;
  private pending = new Map<number, (outcome: Outcome) => void>();
  private pendingPredicates = new Map<number, (value: boolean) => void>();
  private crashed = false;

  private constructor(child: ChildProcess) {
    this.child = child;
    child.on("message", (msg: Record<string, unknown>) => {
      if (msg.kind === "predicateResult") {
        const resolve = this.pendingPredicates.get(msg.pid as number);
        if (resolve) {
          this.pendingPredicates.delete(msg.pid as number);
          resolve(Boolean(msg.value));
        }
        return;
      }
      if (typeof msg.id === "number") {
        const reply = msg as unknown as CallReply;
        const resolve = this.pending.get(reply.id);
        if (resolve) {
          this.pending.delete(reply.id);
          resolve(reply.outcome);
        }
      }
    });
    child.on("exit", () => {
      this.crashed = true;
      // Any in-flight calls become crash outcomes.
      for (const [, resolve] of this.pending) {
        resolve({ kind: "crash", message: "child process exited" });
      }
      this.pending.clear();
      for (const [, resolve] of this.pendingPredicates) resolve(false);
      this.pendingPredicates.clear();
    });
  }

  /** Fork a child process for `entry` resolved inside `cwd`, and load it. */
  static async start(
    childModulePath: string,
    cwd: string,
    entry: string,
  ): Promise<PackageProcess> {
    const child = fork(childModulePath, [], {
      cwd,
      // No network/env leakage beyond what the package needs; silence stdio.
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    const pp = new PackageProcess(child);
    await pp.load(entry);
    return pp;
  }

  private load(entry: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const onMessage = (msg: Record<string, unknown>) => {
        if (msg.kind === "loaded") {
          this.child.off("message", onMessage);
          resolve();
        } else if (msg.kind === "loadError" || msg.kind === "fatal") {
          this.child.off("message", onMessage);
          reject(new Error(String(msg.message ?? "load failed")));
        }
      };
      this.child.on("message", onMessage);
      this.child.on("exit", () => reject(new Error("child exited during load")));
      this.child.send({ kind: "load", entry });
    });
  }

  /** Call one exported function with `args`, resolving to an `Outcome`. A call
   *  that does not reply within `timeoutMs` resolves as a `timeout` outcome. */
  call(fn: string, args: unknown[], timeoutMs: number): Promise<Outcome> {
    if (this.crashed) {
      return Promise.resolve({ kind: "crash", message: "child process is not running" });
    }
    const id = this.nextId++;
    return new Promise<Outcome>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          resolve({ kind: "timeout" });
        }
      }, timeoutMs);
      this.pending.set(id, (outcome) => {
        clearTimeout(timer);
        resolve(outcome);
      });
      this.child.send({ id, kind: "call", fn, args });
    });
  }

  /** Evaluate an exorcism predicate `src` against `args` inside the child.
   *  Predicate source is never evaluated in this (parent) process. */
  evaluatePredicate(src: string, args: unknown[], timeoutMs: number): Promise<boolean> {
    if (this.crashed) return Promise.resolve(false);
    const pid = this.nextId++;
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pendingPredicates.has(pid)) {
          this.pendingPredicates.delete(pid);
          resolve(false);
        }
      }, timeoutMs);
      this.pendingPredicates.set(pid, (value) => {
        clearTimeout(timer);
        resolve(value);
      });
      this.child.send({ kind: "predicate", pid, src, args });
    });
  }

  /** Terminate the child. Safe to call more than once. */
  dispose(): void {
    if (!this.child.killed) this.child.kill("SIGKILL");
  }
}

/** A corpse/risen process pair plus the temp-module cleanup, always disposed
 *  together (even on failure) by `withPackagePair`. */
export interface PackagePair {
  corpse: PackageProcess;
  risen: PackageProcess;
}

/**
 * Start a corpse, a risen, and (optionally) an upstream fixed-version process,
 * run `body`, then always terminate every child and remove the temporary child
 * module — even when `body` throws. The upstream process is used only by the
 * advisory-fix oracle check (revenant-hardening Requirement 11.4-11.6); when no
 * oracle is supplied only corpse and risen are started, so the common path is
 * unchanged.
 */
export async function withPackageTrio<T>(
  corpseDir: string,
  corpseEntry: string,
  risenDir: string,
  risenEntry: string,
  upstream: { dir: string; entry: string } | undefined,
  body: (trio: { corpse: PackageProcess; risen: PackageProcess; upstream?: PackageProcess }) => Promise<T>,
): Promise<T> {
  const built = buildChildModule();
  let corpse: PackageProcess | undefined;
  let risen: PackageProcess | undefined;
  let up: PackageProcess | undefined;
  try {
    [corpse, risen] = await Promise.all([
      PackageProcess.start(built.path, corpseDir, corpseEntry),
      PackageProcess.start(built.path, risenDir, risenEntry),
    ]);
    if (upstream) {
      up = await PackageProcess.start(built.path, upstream.dir, upstream.entry);
    }
    return await body({ corpse, risen, upstream: up });
  } finally {
    corpse?.dispose();
    risen?.dispose();
    up?.dispose();
    built.cleanup();
  }
}

/**
 * Start a corpse and a risen process, run `body`, then always terminate both
 * children and remove the temporary child module — even when `body` throws.
 *
 * @param corpseDir  working directory of the corpse package.
 * @param corpseEntry entry module path relative to `corpseDir`.
 * @param risenDir   working directory of the risen package.
 * @param risenEntry entry module path relative to `risenDir`.
 */
export async function withPackagePair<T>(
  corpseDir: string,
  corpseEntry: string,
  risenDir: string,
  risenEntry: string,
  body: (pair: PackagePair) => Promise<T>,
): Promise<T> {
  const built = buildChildModule();
  let corpse: PackageProcess | undefined;
  let risen: PackageProcess | undefined;
  try {
    [corpse, risen] = await Promise.all([
      PackageProcess.start(built.path, corpseDir, corpseEntry),
      PackageProcess.start(built.path, risenDir, risenEntry),
    ]);
    return await body({ corpse, risen });
  } finally {
    corpse?.dispose();
    risen?.dispose();
    built.cleanup();
  }
}
