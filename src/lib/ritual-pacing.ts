// Content-based pacing for the ritual replay (revenant-hardening Requirement
// 15.10). Contract: see .kiro/specs/revenant-hardening/design.md ("Replay and
// evidence").
//
// The replay must NOT be paced by the real run's wall-clock: the real
// durations are wildly uneven (modernize ~4 minutes, trial ~142 ms), so a
// time-proportional replay crushes the Trial — the centrepiece — into a flash
// while Modernize drags. Instead each act gets a fixed BEAT BUDGET sized by its
// CONTENT: how many function cards, sampled inputs, attacks, and diff lines it
// has to show. The real duration is still shown as text on every act
// (Requirement 15.10); it just no longer drives the animation.
//
// This module is PURE (no I/O, no clock): it turns the content counts of a
// replay into an ordered, monotonic schedule of beats with start times and
// durations in milliseconds at 1x speed. The client component reads an elapsed
// clock, divides by the chosen speed, and looks the current beat up here, so
// every frame of the animation traces to this deterministic schedule.

import { ACT_ORDER, type ActId, type Replay } from "./ritual-replay";

/** Fixed per-content beat budgets at 1x, in milliseconds. These are the single
 *  source of truth for replay pacing; tests assert the total lands in bounds
 *  and that speed scales them linearly. */
export const BEAT = {
  /** Title card that opens every act. */
  titleCard: 1_200,
  /** Exhume: the coffin rises and the engraved facts settle. */
  exhume: 5_000,
  /** Autopsy: per function-card reveal, plus the ground-truth probe stamp. */
  autopsyPerFunction: 2_000,
  autopsyProbe: 2_000,
  /** Modernize: diff lines lighting in sequence (one budget for the whole
   *  sequence, distributed across the changed lines). */
  modernize: 8_000,
  /** Trial equivalence: per sampled input shown side by side. */
  trialPerInput: 500,
  /** Trial attack: the first few attacks are shown large, one at a time… */
  trialAttackLargeCount: 6,
  trialAttackLarge: 2_500,
  /** …then the remaining attacks are counted quickly to the true total. */
  trialAttackRest: 4_000,
  /** Rise: the verdict rises and the plaques settle, then the replay stops. */
  rise: 6_000,
} as const;

/** The kind of beat, so the component knows what to render and how far. */
export type BeatKind =
  | "title"
  | "exhume"
  | "autopsy-function"
  | "autopsy-probe"
  | "modernize"
  | "trial-input"
  | "trial-attack-large"
  | "trial-attack-rest"
  | "rise";

/** One scheduled beat: which act it belongs to, what it shows, its index
 *  within its kind (0-based), and its [start, start+duration) window in ms at
 *  1x. `count` is how many items this beat's kind has in total (for the
 *  component to render progress), and `total` is the true run total this beat
 *  should ease a counter toward when one applies (null otherwise). */
export interface Beat {
  act: ActId;
  kind: BeatKind;
  index: number;
  startMs: number;
  durationMs: number;
}

/** The full content-paced schedule for a replay at 1x. */
export interface PacingSchedule {
  beats: Beat[];
  /** Total replay length at 1x in ms (end of the last beat). */
  totalMs: number;
}

/** Count the content items that drive each act's budget, read purely from the
 *  replay model (never invented). Exposed for tests. */
export interface ContentCounts {
  autopsyFunctions: number;
  modernizeChangedLines: number;
  trialInputs: number;
  trialAttacks: number;
}

export function contentCounts(replay: Replay): ContentCounts {
  const act = (id: ActId) => replay.acts.find((a) => a.id === id);
  const autopsy = act("autopsy");
  const surface = autopsy?.events.find((e) => e.type === "coroner-surface");
  const autopsyFunctions =
    surface && "functions" in surface ? surface.functions.length : 0;

  const trial = act("trial");
  const trialInputs = trial?.events.filter((e) => e.type === "trial-input").length ?? 0;
  const trialAttacks = trial?.events.filter((e) => e.type === "advisory-attack").length ?? 0;

  return {
    autopsyFunctions,
    // Changed diff lines are supplied by the page (not the log); the schedule
    // only needs how many beats to run, so the caller passes the count in.
    modernizeChangedLines: 0,
    trialInputs,
    trialAttacks,
  };
}

/**
 * Build the content-paced schedule for a replay at 1x speed. `changedLines` is
 * the number of changed rows in the featured modernize diff (the page computes
 * it from the committed source; it is not in the log), so the Modernize act can
 * light its lines in sequence; pass 0 when no diff is shown.
 *
 * Guarantees (asserted by tests):
 *   - beats are in non-decreasing start order and tile the timeline with no gap
 *     or overlap (each beat starts where the previous ended);
 *   - every act appears, led by exactly one title beat;
 *   - the total lands within the documented bounds;
 *   - `scaleSchedule(build(...), s)` divides every time by `s` exactly.
 */
export function buildSchedule(replay: Replay, changedLines = 0): PacingSchedule {
  const counts = contentCounts(replay);
  const beats: Beat[] = [];
  let cursor = 0;

  const push = (act: ActId, kind: BeatKind, index: number, durationMs: number) => {
    beats.push({ act, kind, index, startMs: cursor, durationMs });
    cursor += durationMs;
  };

  for (const act of ACT_ORDER) {
    // Every act opens with a title card.
    push(act, "title", 0, BEAT.titleCard);

    switch (act) {
      case "exhume":
        push(act, "exhume", 0, BEAT.exhume);
        break;

      case "autopsy": {
        const fns = Math.max(1, counts.autopsyFunctions);
        for (let i = 0; i < fns; i++) {
          push(act, "autopsy-function", i, BEAT.autopsyPerFunction);
        }
        push(act, "autopsy-probe", 0, BEAT.autopsyProbe);
        break;
      }

      case "modernize":
        // One budget distributed across the changed lines so they light in
        // sequence; a single beat carries the whole act (the component maps
        // progress-within-beat to how many lines are lit).
        push(act, "modernize", 0, BEAT.modernize);
        break;

      case "trial": {
        for (let i = 0; i < counts.trialInputs; i++) {
          push(act, "trial-input", i, BEAT.trialPerInput);
        }
        const large = Math.min(BEAT.trialAttackLargeCount, counts.trialAttacks);
        for (let i = 0; i < large; i++) {
          push(act, "trial-attack-large", i, BEAT.trialAttackLarge);
        }
        if (counts.trialAttacks > large) {
          push(act, "trial-attack-rest", 0, BEAT.trialAttackRest);
        }
        break;
      }

      case "rise":
        push(act, "rise", 0, BEAT.rise);
        break;
    }
  }

  // `changedLines` is accepted for the contract and future-proofing; the
  // modernize beat already carries a fixed budget regardless of line count, so
  // a reference keeps lint happy without changing timing.
  void changedLines;

  return { beats, totalMs: cursor };
}

/** Scale a schedule by playback speed: 2x halves every time, 4x quarters it.
 *  Pure; linear in every field. */
export function scaleSchedule(schedule: PacingSchedule, speed: number): PacingSchedule {
  if (speed <= 0) throw new Error("speed must be positive");
  return {
    beats: schedule.beats.map((b) => ({
      ...b,
      startMs: b.startMs / speed,
      durationMs: b.durationMs / speed,
    })),
    totalMs: schedule.totalMs / speed,
  };
}

/** How many beats of a given kind an act has, for the component to render
 *  per-kind progress. Pure. */
export function beatCountOf(schedule: PacingSchedule, act: ActId, kind: BeatKind): number {
  return schedule.beats.filter((b) => b.act === act && b.kind === kind).length;
}

/** The index of the first beat of each act, so jumping to an act (rail click,
 *  Step/Back) lands on its title beat's start. Pure. */
export function actStartMs(schedule: PacingSchedule, act: ActId): number {
  const first = schedule.beats.find((b) => b.act === act);
  return first ? first.startMs : 0;
}

/** The start time of the first CONTENT beat of an act (the beat after its title
 *  card), so a paused jump can show content immediately at its first beat
 *  rather than sitting on the title card. Pure. */
export function actFirstContentMs(schedule: PacingSchedule, act: ActId): number {
  const content = schedule.beats.find((b) => b.act === act && b.kind !== "title");
  return content ? content.startMs : actStartMs(schedule, act);
}

/** Resolve an elapsed time (ms, already divided by speed) to the beat playing
 *  then and how far through it (0..1). Clamps to the last beat at/after the
 *  end. Pure; the component's only read of the schedule per frame. */
export function beatAt(
  schedule: PacingSchedule,
  elapsedMs: number,
): { beat: Beat; beatIndex: number; within: number } {
  const { beats } = schedule;
  if (beats.length === 0) {
    throw new Error("schedule has no beats");
  }
  const clamped = Math.max(0, Math.min(elapsedMs, schedule.totalMs));
  let lo = 0;
  let hi = beats.length - 1;
  // Binary search for the last beat whose start is <= clamped.
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (beats[mid]!.startMs <= clamped) lo = mid;
    else hi = mid - 1;
  }
  const beat = beats[lo]!;
  const within = beat.durationMs > 0 ? Math.min(1, (clamped - beat.startMs) / beat.durationMs) : 1;
  return { beat, beatIndex: lo, within };
}
