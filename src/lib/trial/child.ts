// Trial package child process (task 9.5).
// Contract: see .kiro/specs/revenant-core/design.md ("Trial harness",
// `runner.ts`) and Requirement 7.1, 7.7.
//
// This script runs as a child process launched by `runner.ts`, one for the
// corpse and one for the risen package. It loads the package under test and
// answers messages over the IPC channel:
//
//   { kind: "load", entry }                -> { kind: "loaded" } | { kind: "loadError", message }
//   { id, kind: "call", fn, args }         -> { id, outcome }
//   { kind: "predicate", pid, src, args }  -> { kind: "predicateResult", pid, value }
//
// Untrusted code (the loaded package and exorcism predicate source) executes
// only here, in a child process with a timeout imposed by the parent, never in
// the web server process (Requirement 7.7, security note in design.md).

import { pathToFileURL } from "node:url";
import { resolve as resolvePath } from "node:path";

/** Loaded module namespace, keyed by export name. */
let mod: Record<string, unknown> | null = null;

/** Serialize a thrown value as a `throw` outcome: class name and message. */
function throwOutcome(err: unknown) {
  if (err instanceof Error) {
    return { kind: "throw", errorClass: err.constructor.name, message: err.message };
  }
  return { kind: "throw", errorClass: typeof err, message: String(err) };
}

function send(message: unknown): void {
  // `process.send` exists because the parent forks with an IPC channel.
  process.send?.(message);
}

process.on("message", async (msg: Record<string, unknown>) => {
  try {
    if (msg.kind === "load") {
      const entry = resolvePath(process.cwd(), String(msg.entry));
      mod = (await import(pathToFileURL(entry).href)) as Record<string, unknown>;
      // Unwrap a CommonJS default interop wrapper when present.
      if (
        mod &&
        typeof mod.default === "object" &&
        mod.default !== null &&
        Object.keys(mod).length === 1
      ) {
        mod = mod.default as Record<string, unknown>;
      }
      send({ kind: "loaded" });
      return;
    }

    if (msg.kind === "call") {
      const id = msg.id as number;
      const fnName = String(msg.fn);
      const args = (msg.args as unknown[]) ?? [];
      if (!mod) {
        send({ id, outcome: { kind: "crash", message: "package not loaded" } });
        return;
      }
      const fn = mod[fnName];
      if (typeof fn !== "function") {
        send({
          id,
          outcome: { kind: "throw", errorClass: "TypeError", message: `${fnName} is not a function` },
        });
        return;
      }
      try {
        const value = await (fn as (...a: unknown[]) => unknown)(...args);
        send({ id, outcome: { kind: "return", value } });
      } catch (err) {
        send({ id, outcome: throwOutcome(err) });
      }
      return;
    }

    if (msg.kind === "predicate") {
      // Evaluate a declared exorcism predicate against the arguments. The
      // source is evaluated only here, inside the child (security note).
      const pid = msg.pid as number;
      const src = String(msg.src);
      const args = (msg.args as unknown[]) ?? [];
      let value = false;
      try {
        // eslint-disable-next-line no-new-func
        const predicate = new Function("args", `return (${src});`) as (a: unknown[]) => unknown;
        value = Boolean(predicate(args));
      } catch {
        value = false;
      }
      send({ kind: "predicateResult", pid, value });
      return;
    }
  } catch (err) {
    send({ kind: "fatal", message: err instanceof Error ? err.message : String(err) });
  }
});
