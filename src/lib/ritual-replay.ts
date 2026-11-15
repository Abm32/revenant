// Pure replay model for the ritual page (revenant-hardening Requirement 15.7,
// 15.8, 15.10). Contract: see .kiro/specs/revenant-hardening/design.md
// ("Replay and evidence").
//
// This turns a validated ritual log into the five acts the `/ritual` page
// renders — Exhume, Autopsy, Modernize, Trial, Rise — each with the real events
// it contains and its real duration. It is PURE (no I/O, no clock): the page
// reads the log at build time and the client component drives the animation
// from this plain data, so every figure on screen traces to a log event.

import type {
  RitualEvent,
  RitualEventOf,
  RitualLog,
} from "./ritual";

export type ActId = "exhume" | "autopsy" | "modernize" | "trial" | "rise";

export const ACT_ORDER: ActId[] = ["exhume", "autopsy", "modernize", "trial", "rise"];

export const ACT_LABEL: Record<ActId, string> = {
  exhume: "Exhume",
  autopsy: "Autopsy",
  modernize: "Modernize",
  trial: "Trial",
  rise: "Rise",
};

/** The act each detail event type belongs to. The worker sometimes emits a
 *  detail event just outside its stage bracket (a `necromancer-round` before
 *  `stage-started modernize`, the `exorcism` after `stage-finished trial`), so
 *  the owning act cannot be inferred from the currently open stage alone. This
 *  maps every non-boundary event type to its true act so `buildReplay` files it
 *  correctly instead of dropping it. */
const DETAIL_EVENT_ACT: Record<
  Exclude<
    RitualEvent["type"],
    "run-started" | "run-finished" | "stage-started" | "stage-finished" | "published"
  >,
  ActId
> = {
  "coroner-surface": "autopsy",
  reconciliation: "autopsy",
  "necromancer-round": "modernize",
  "trial-input": "trial",
  possession: "trial",
  "advisory-attack": "trial",
  exorcism: "trial",
};

/** One act of the replay: its stage boundary times (real ms since run start),
 *  its duration, and the events that belong to it in order. */
export interface ReplayAct {
  id: ActId;
  label: string;
  /** Real start/end in ms since the run started; null when the stage never
   *  started/finished (e.g. a run that failed earlier). */
  startedAt: number | null;
  endedAt: number | null;
  durationMs: number | null;
  outcome: "ok" | "failed" | "unknown";
  /** Events recorded between this stage's start and end, in order. */
  events: RitualEvent[];
}

/** The full replay built from a ritual log: the acts, the run header facts, and
 *  the true totals from the final event. */
export interface Replay {
  corpse: { name: string; version: string } | null;
  seed: number | null;
  kiroCliVersion: string | null;
  status: RitualEventOf<"run-finished">["status"] | null;
  sampled: boolean;
  totals: RitualEventOf<"run-finished">["totals"] | null;
  /** Total real run duration in ms (last event time). */
  totalMs: number;
  acts: ReplayAct[];
}

/**
 * Build the replay model from a validated ritual log. Events that fall between
 * a `stage-started` and its matching `stage-finished` are assigned to that
 * act; the stage boundary events themselves set the act's timing. An event
 * outside any open stage (there should be none in a well-formed log besides
 * run-started/run-finished) is dropped from the acts but never invented.
 */
export function buildReplay(log: RitualLog): Replay {
  const runStarted = log.find((e) => e.type === "run-started") as
    | RitualEventOf<"run-started">
    | undefined;
  const runFinished = log.find((e) => e.type === "run-finished") as
    | RitualEventOf<"run-finished">
    | undefined;

  const acts: ReplayAct[] = ACT_ORDER.map((id) => ({
    id,
    label: ACT_LABEL[id],
    startedAt: null,
    endedAt: null,
    durationMs: null,
    outcome: "unknown" as const,
    events: [],
  }));
  const actById = new Map(acts.map((a) => [a.id, a]));

  let open: ReplayAct | null = null;
  for (const e of log) {
    if (e.type === "stage-started") {
      const act = actById.get(e.stage);
      if (act) {
        act.startedAt = e.t;
        open = act;
      }
      continue;
    }
    if (e.type === "stage-finished") {
      const act = actById.get(e.stage);
      if (act) {
        act.endedAt = e.t;
        act.durationMs = e.durationMs;
        act.outcome = e.outcome;
      }
      if (open && open.id === e.stage) open = null;
      continue;
    }
    if (e.type === "run-started" || e.type === "run-finished") continue;
    // A `published` event is appended after the run finished by `publish-risen`
    // (Requirement 16.9); it belongs to the Rise act's provenance, not the
    // streamed detail. File it under Rise so the replay can show the published
    // name without inventing anything.
    if (e.type === "published") {
      actById.get("rise")?.events.push(e);
      continue;
    }
    // Assign each detail event to the act it belongs to. The worker emits some
    // detail events just outside their stage bracket — for example a
    // `necromancer-round` fired before `stage-started modernize`, or the
    // `exorcism` recorded after `stage-finished trial` — so an open stage is
    // not always current. Every detail event type has exactly one owning act
    // (DETAIL_EVENT_ACT); attach it there. This never invents an event, only
    // files a real one under its true act so the modernize round and the
    // exorcism are not silently dropped. If the event's natural act is the
    // currently open one we still use that act, so order is preserved.
    const target = actById.get(DETAIL_EVENT_ACT[e.type]) ?? open;
    if (target) target.events.push(e);
  }

  // A stage's detail events can arrive before its `stage-started` (the orphan
  // case above), so re-sort each act's events by their recorded time to keep
  // the replay in true chronological order. Non-decreasing time is a validated
  // invariant of the log (validateRitualLog), so this is a stable tidy, never a
  // reordering of real history.
  for (const act of acts) {
    act.events.sort((a, b) => a.t - b.t);
  }

  const totalMs = log.length > 0 ? log[log.length - 1]!.t : 0;

  return {
    corpse: runStarted?.corpse ?? null,
    seed: runStarted?.seed ?? runFinished?.seed ?? null,
    kiroCliVersion: runFinished?.kiroCliVersion ?? null,
    status: runFinished?.status ?? null,
    sampled: runFinished?.sampled ?? false,
    totals: runFinished?.totals ?? null,
    totalMs,
    acts,
  };
}

/** Format a duration in ms as a short human string (e.g. "1.4s", "2m 3s").
 *  Pure; used for the "real duration of each act" text (Requirement 15.10). */
export function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s - m * 60);
  return `${m}m ${rem}s`;
}

/** The trial-input events of an act, grouped per function in log order, for the
 *  streaming CORPSE/RISEN columns. Pure. */
export function trialInputsByFunction(
  act: ReplayAct,
): { fn: string; inputs: RitualEventOf<"trial-input">[] }[] {
  const order: string[] = [];
  const byFn = new Map<string, RitualEventOf<"trial-input">[]>();
  for (const e of act.events) {
    if (e.type !== "trial-input") continue;
    if (!byFn.has(e.fn)) {
      byFn.set(e.fn, []);
      order.push(e.fn);
    }
    byFn.get(e.fn)!.push(e);
  }
  return order.map((fn) => ({ fn, inputs: byFn.get(fn)! }));
}
