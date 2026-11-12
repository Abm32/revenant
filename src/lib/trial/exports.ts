// Ground-truth export model and probe helper (revenant-hardening task 2.1, 2.2).
// Contract: see .kiro/specs/revenant-hardening/design.md
// ("Ground-truth export probe") and Requirements 2.1–2.5, 3.2.
//
// Two parts:
//   - `reconcile` plus the `GroundTruthExport`/`GroundTruth`/`Reconciliation`
//     types: a pure comparison of a coroner surface against the ground-truth
//     exports (no I/O, no clock), so it can be property-tested (Requirement
//     3.2; design Properties 1 and 2).
//   - `probeExports`: the parent side of the probe. It forks `probe-child.ts`
//     with a timeout and returns the ground-truth exports. The child loads the
//     corpse; this parent never does (Requirement 2.2).

import { type ChildProcess, fork } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import type { Surface } from "./surface";

/** One function export discovered by loading the corpse: its name and arity
 *  (`Function.prototype.length`). */
export interface GroundTruthExport {
  name: string;
  arity: number;
}

/** The authoritative set of function exports for a corpse, tied to the exact
 *  entry point the trial loads (Requirement 2.4, 2.5). */
export interface GroundTruth {
  entry: string;
  exports: GroundTruthExport[];
}

/** The result of comparing a coroner surface against ground truth. `ok` is true
 *  only when all three discrepancy lists are empty (design Property 2). */
export interface Reconciliation {
  ok: boolean;
  /** In ground truth, absent from the surface. */
  missing: string[];
  /** In the surface, absent from ground truth. */
  extra: string[];
  /** Present in both but with a different arity. */
  arityMismatch: { name: string; surface: number; truth: number }[];
}

/**
 * Pure reconciliation of a coroner `surface` against the ground-truth exports
 * (Requirement 3.2). The surface conforms when every ground-truth export is
 * present, no surface entry names an export absent from ground truth, and each
 * shared entry's arity matches. No I/O, no clock — property-testable.
 */
export function reconcile(surface: Surface, truth: GroundTruth): Reconciliation {
  const surfaceByName = new Map(surface.exports.map((e) => [e.name, e]));
  const truthByName = new Map(truth.exports.map((e) => [e.name, e]));

  const missing: string[] = [];
  const arityMismatch: { name: string; surface: number; truth: number }[] = [];
  for (const t of truth.exports) {
    const s = surfaceByName.get(t.name);
    if (!s) {
      missing.push(t.name);
    } else if (s.arity !== t.arity) {
      arityMismatch.push({ name: t.name, surface: s.arity, truth: t.arity });
    }
  }

  const extra: string[] = [];
  for (const s of surface.exports) {
    if (!truthByName.has(s.name)) extra.push(s.name);
  }

  return {
    ok: missing.length === 0 && extra.length === 0 && arityMismatch.length === 0,
    missing,
    extra,
    arityMismatch,
  };
}

/** Default time budget for the probe child before it is treated as a failure. */
export const DEFAULT_PROBE_TIMEOUT_MS = 5000;

/** Thrown when the probe child fails to load the corpse, crashes, or times out.
 *  The autopsy stage (task 3) records this as a stage failure and must not fall
 *  back to an agent-declared export list (Requirement 2.3). */
export class ProbeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProbeError";
  }
}

/** Locate the `probe-child.ts` source, mirroring `runner.locateChildSource`:
 *  resolve the sibling under source/Vitest, otherwise walk up from this module
 *  and the cwd to find it in the project tree (needed when the worker is
 *  bundled by esbuild and `import.meta.url` points at the bundle). */
export function locateProbeChildSource(): string {
  const sibling = fileURLToPath(new URL("./probe-child.ts", import.meta.url));
  if (existsSync(sibling)) return sibling;

  const rel = join("src", "lib", "trial", "probe-child.ts");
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
    `trial probe child source not found: looked for ${sibling} and ${rel} walking up from ${starts.join(", ")}`,
  );
}

/** Transpile `probe-child.ts` to a temporary `.mjs` (Node cannot fork a `.ts`
 *  directly) and return its path plus a cleanup function. */
function buildProbeModule(): { path: string; cleanup: () => void } {
  const source = readFileSync(locateProbeChildSource(), "utf8");
  const { code } = transformSync(source, { loader: "ts", format: "esm", target: "node22" });
  const dir = mkdtempSync(join(tmpdir(), "revenant-probe-"));
  const outPath = join(dir, "probe-child.mjs");
  writeFileSync(outPath, code, "utf8");
  return { path: outPath, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/**
 * Fork `probe-child.ts` against `entry` resolved inside `cwd` and return the
 * ground-truth function exports (Requirement 2.1, 2.2, 2.5). The child loads
 * the corpse and reports `{ name, arity }` per function export without invoking
 * anything. A load error, crash, or timeout rejects with a {@link ProbeError};
 * the child is always terminated and the temp module removed.
 *
 * @param cwd   working directory of the corpse package.
 * @param entry entry module path relative to `cwd` — the same entry the trial
 *              loads, so surface and trial agree on "the corpse".
 * @param timeoutMs time budget before the probe is a failure.
 */
export async function probeExports(
  cwd: string,
  entry: string,
  timeoutMs: number = DEFAULT_PROBE_TIMEOUT_MS,
): Promise<GroundTruth> {
  const built = buildProbeModule();
  let child: ChildProcess | undefined;
  try {
    const exports = await new Promise<GroundTruthExport[]>((resolve, reject) => {
      child = fork(built.path, [], {
        cwd,
        // Silence stdio; keep only the IPC channel.
        stdio: ["ignore", "ignore", "ignore", "ipc"],
      });
      const timer = setTimeout(() => {
        reject(new ProbeError(`probe timed out after ${timeoutMs}ms loading ${entry}`));
      }, timeoutMs);

      child.on("message", (msg: Record<string, unknown>) => {
        if (msg.kind === "exports") {
          clearTimeout(timer);
          resolve(msg.exports as GroundTruthExport[]);
        } else if (msg.kind === "probeError") {
          clearTimeout(timer);
          reject(new ProbeError(`probe failed to load ${entry}: ${String(msg.message)}`));
        }
      });
      child.on("error", (err) => {
        clearTimeout(timer);
        reject(new ProbeError(`probe child error: ${err.message}`));
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        reject(new ProbeError(`probe child exited before reporting exports (code ${code})`));
      });

      child.send({ kind: "probe", entry });
    });
    return { entry, exports };
  } finally {
    if (child && !child.killed) child.kill("SIGKILL");
    built.cleanup();
  }
}
