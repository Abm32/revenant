// Ground-truth export probe child process (revenant-hardening task 2.1).
// Contract: see .kiro/specs/revenant-hardening/design.md
// ("Ground-truth export probe") and Requirement 2.1, 2.2, 2.3, 2.5.
//
// This script runs as a child process forked by `probeExports` in
// `exports.ts`. It loads the corpse's resolved entry point with the *same*
// CommonJS/ESM interop unwrap that `child.ts` uses, so the ground truth and the
// trial agree on what "the corpse" is (Requirement 2.5). It reports
// `{ name, arity }` for every own enumerable export whose value is a function
// and invokes nothing (Requirement 2.1). Loading untrusted corpse code happens
// only here, in a child process with a parent-imposed timeout, never in the
// web server or worker parent process (Requirement 2.2).
//
// Protocol over the IPC channel:
//   { kind: "probe", entry }
//     -> { kind: "exports", exports: { name, arity }[] }
//     -> { kind: "probeError", message }

import { resolve as resolvePath } from "node:path";
import { pathToFileURL } from "node:url";

function send(message: unknown): void {
  // `process.send` exists because the parent forks with an IPC channel.
  process.send?.(message);
}

/** Load the resolved entry and return its module namespace, applying the same
 *  CommonJS default-interop unwrap as `child.ts` so the probe sees exactly the
 *  module the trial loads. Invokes nothing. */
async function loadModule(entry: string): Promise<Record<string, unknown>> {
  const resolved = resolvePath(process.cwd(), entry);
  let mod = (await import(pathToFileURL(resolved).href)) as Record<string, unknown>;
  // Unwrap a CommonJS default interop wrapper when present (identical to
  // child.ts): a lone `default` export standing in for `module.exports`.
  if (
    mod &&
    typeof mod.default === "object" &&
    mod.default !== null &&
    Object.keys(mod).length === 1
  ) {
    mod = mod.default as Record<string, unknown>;
  }
  return mod;
}

process.on("message", async (msg: Record<string, unknown>) => {
  if (msg.kind !== "probe") return;
  try {
    const mod = await loadModule(String(msg.entry));
    const exports: { name: string; arity: number }[] = [];
    for (const [name, value] of Object.entries(mod)) {
      if (typeof value === "function") {
        // `Function.prototype.length` is the arity (count of parameters before
        // the first default/rest). The function is never called here.
        exports.push({ name, arity: (value as (...a: unknown[]) => unknown).length });
      }
    }
    send({ kind: "exports", exports });
  } catch (err) {
    send({ kind: "probeError", message: err instanceof Error ? err.message : String(err) });
  }
});
