// The ritual recorder: builds a ritual log AS a resurrection runs
// (revenant-hardening Requirement 15.1, 15.2, 15.3). Contract: see
// .kiro/specs/revenant-hardening/design.md ("Ritual event model").
//
// The worker owns one recorder for a whole run and passes it into the trial so
// sampled trial inputs, possessions, advisory attacks, and exorcisms are
// emitted while they happen — never reconstructed from the finished record.
// Timestamps are milliseconds since the run started, taken from an injected
// clock so tests are deterministic.
//
// The recorder enforces the sampling rule and the byte budget from
// `src/lib/ritual.ts`: the first `RITUAL_SAMPLE_HEAD` inputs per function are
// kept verbatim, then every `RITUAL_SAMPLE_EVERY`th; once the serialized log
// would exceed `RITUAL_MAX_BYTES` no further `trial-input` events are appended
// (structural and possession/advisory events always are), and `sampled` is set
// on the final event. The true totals are supplied by the worker at the end
// and are never derived from the kept sample.

import {
  RITUAL_MAX_BYTES,
  RITUAL_SAMPLE_EVERY,
  RITUAL_SAMPLE_HEAD,
  type RitualEvent,
  type RitualLog,
  type RitualTotals,
} from "./ritual";
import type { Outcome } from "./trial/types";

/** A clock returning milliseconds. Injected so tests are deterministic. */
export type RitualClock = () => number;

/** A possession key used to decide which repair round fixed a possession. */
function possessionKey(fn: string, input: unknown[]): string {
  return `${fn}\u0000${JSON.stringify(input)}`;
}

export class RitualRecorder {
  private readonly events: RitualEvent[] = [];
  private readonly started: number;
  /** Per-function count of inputs seen this round, for the sampling rule. */
  private perFnSeen = new Map<string, number>();
  /** Running serialized byte estimate, so we stop sampling near the cap. */
  private bytes = 0;
  /** Set once any input beyond the kept sample is skipped. */
  private wasSampled = false;
  /** Possessions emitted but not yet marked repaired: key -> event index. */
  private offset = 0;
  private openPossessions = new Map<string, number>();

  /** @param clock returns an absolute ms timestamp; the first reading is the
   *  run's time origin, so every event's `t` is ms since the run started. */
  constructor(private readonly clock: RitualClock = () => Date.now()) {
    this.started = clock();
  }

  /** Milliseconds since the run started. */
  elapsed(): number {
    return this.offset + Math.max(0, this.clock() - this.started);
  }

  private push(event: RitualEvent): void {
    this.events.push(event);
    this.bytes += JSON.stringify(event).length + 1;
  }

  /** Seed the log with the pre-trial events of the earlier run that produced
   *  the corpse/risen pair being re-judged (retrial mode). Later events are
   *  timed after the last carried event, so `t` stays non-decreasing. */
  carryForward(events: RitualEvent[]): void {
    for (const e of events) this.push(e);
    this.offset = events.length > 0 ? events[events.length - 1]!.t : 0;
  }

  runStarted(corpse: { name: string; version: string }, seed: number): void {
    this.push({ type: "run-started", t: this.elapsed(), corpse, seed });
  }

  stageStarted(stage: "exhume" | "autopsy" | "modernize" | "trial" | "rise"): void {
    this.push({ type: "stage-started", t: this.elapsed(), stage });
  }

  stageFinished(
    stage: "exhume" | "autopsy" | "modernize" | "trial" | "rise",
    durationMs: number,
    outcome: "ok" | "failed",
  ): void {
    this.push({ type: "stage-finished", t: this.elapsed(), stage, durationMs, outcome });
  }

  coronerSurface(functions: { name: string; params: unknown[] }[]): void {
    this.push({ type: "coroner-surface", t: this.elapsed(), functions });
  }

  reconciliation(
    round: number,
    corrected: { kind: "missing" | "extra" | "arityMismatch"; name: string; detail: string }[],
  ): void {
    this.push({ type: "reconciliation", t: this.elapsed(), round, corrected });
  }

  necromancerRound(round: number, kind: "modernize" | "repair"): void {
    this.push({ type: "necromancer-round", t: this.elapsed(), round, kind });
  }

  /** Reset the per-function sample counters at the start of each trial round so
   *  the first inputs of every round's functions are kept. */
  beginTrialRound(): void {
    this.perFnSeen = new Map();
  }

  /**
   * Offer one real trial input to the log. The recorder decides whether to keep
   * it (head of the function's inputs, or every Kth, and within the byte
   * budget). Returns nothing; sampling is internal. Requirement 15.3.
   */
  trialInput(
    fn: string,
    input: unknown[],
    corpse: Outcome,
    risen: Outcome,
    agree: boolean,
  ): void {
    const seen = this.perFnSeen.get(fn) ?? 0;
    const index = seen;
    this.perFnSeen.set(fn, seen + 1);

    const isHead = index < RITUAL_SAMPLE_HEAD;
    const isEvery = index % RITUAL_SAMPLE_EVERY === 0;
    const keep = isHead || isEvery;
    if (!keep) {
      this.wasSampled = true;
      return;
    }
    if (this.bytes > RITUAL_MAX_BYTES) {
      this.wasSampled = true;
      return;
    }
    this.push({
      type: "trial-input",
      t: this.elapsed(),
      fn,
      index,
      input,
      corpse,
      risen,
      agree,
      ...(isHead ? {} : { sampledEvery: RITUAL_SAMPLE_EVERY }),
    });
  }

  /** Record a possession found in `round`. Possessions are always kept (never
   *  dropped by the byte budget) so every difference ever found is in the log
   *  (Requirement 15.2). */
  possession(fn: string, input: unknown[], corpse: Outcome, risen: Outcome): void {
    const key = possessionKey(fn, input);
    this.push({
      type: "possession",
      t: this.elapsed(),
      fn,
      input,
      corpse,
      risen,
      repairedInRound: null,
    });
    this.openPossessions.set(key, this.events.length - 1);
  }

  /**
   * Mark every possession still open as repaired in `round` when it no longer
   * appears among `survivors` (the possessions a later round's trial still
   * found). Called by the worker after a repair round, so "which repair round
   * fixed it" is recorded as the run progresses, not reconstructed from the
   * final record (Requirement 15.2).
   */
  markRepairedExcept(round: number, survivors: { fn: string; input: unknown[] }[]): void {
    const surviving = new Set(survivors.map((p) => possessionKey(p.fn, p.input)));
    for (const [key, idx] of this.openPossessions) {
      if (surviving.has(key)) continue;
      const ev = this.events[idx];
      if (ev && ev.type === "possession") ev.repairedInRound = round;
      this.openPossessions.delete(key);
    }
  }

  advisoryAttack(
    id: string,
    input: unknown[],
    corpse: Outcome,
    upstream: Outcome | null,
    risen: Outcome,
  ): void {
    this.push({ type: "advisory-attack", t: this.elapsed(), id, input, corpse, upstream, risen });
  }

  exorcism(fn: string, reason: string, advisoryId: string | null): void {
    this.push({ type: "exorcism", t: this.elapsed(), fn, reason, advisoryId });
  }

  /** Append the final event with the TRUE totals of the whole run. The totals
   *  are supplied by the worker, not derived from the kept sample
   *  (Requirement 15.3, 15.4). */
  runFinished(
    status: "risen" | "possessed" | "open-advisory" | "failed",
    seed: number,
    kiroCliVersion: string,
    totals: RitualTotals,
  ): void {
    this.push({
      type: "run-finished",
      t: this.elapsed(),
      status,
      seed,
      kiroCliVersion,
      sampled: this.wasSampled,
      totals,
    });
  }

  /** The events recorded so far, in order. */
  toLog(): RitualLog {
    return [...this.events];
  }
}
