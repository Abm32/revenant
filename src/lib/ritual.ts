// The ritual log: a truthful, ordered record of one resurrection run
// (revenant-hardening Requirement 15). Contract: see
// .kiro/specs/revenant-hardening/design.md ("Record a truthful run log").
//
// A ritual log is written next to a crypt record as `ritual.json` by the
// worker, as the run happens (never reconstructed afterwards). The web app
// reads it to replay the resurrection as evidence on the deployed site, where
// a live resurrection cannot run (it needs kiro-cli locally).
//
// This module is PURE: it defines the event schema (Zod), a tolerant parser
// that returns `null` on malformed input (never throws), and a structural
// validator that checks the invariants the schema cannot express. No I/O and
// no clock — the worker supplies timestamps through an injected clock, and the
// filesystem read/write lives in `src/lib/crypt.ts`.

import { z } from "zod";

// --- sampling and size caps (Requirement 15.3) ---------------------------

/** Keep the first N real inputs per function verbatim in the log. */
export const RITUAL_SAMPLE_HEAD = 12;
/** After the head, keep every Kth input per function. */
export const RITUAL_SAMPLE_EVERY = 25;
/** Soft byte budget for the whole log; once exceeded the recorder stops
 *  appending `trial-input` events but keeps structural and possession events,
 *  and the final `run-finished` carries `sampled: true`. ~300 KB. */
export const RITUAL_MAX_BYTES = 300_000;

// --- shared leaf schemas -------------------------------------------------

/** A call outcome as it crosses the IPC boundary. Kept permissive here: the
 *  detailed `Outcome` union is validated in the trial, not in the log. */
const outcomeSchema = z
  .object({ kind: z.string() })
  .loose();

const stageSchema = z.enum(["exhume", "autopsy", "modernize", "trial", "rise"]);

const correctionSchema = z.object({
  kind: z.enum(["missing", "extra", "arityMismatch"]),
  name: z.string(),
  detail: z.string(),
});

const totalsSchema = z.object({
  functionsVerified: z.int().nonnegative(),
  functionsUnverified: z.int().nonnegative(),
  inputsRun: z.int().nonnegative(),
  possessions: z.int().nonnegative(),
  exorcisms: z.int().nonnegative(),
  advisories: z.int().nonnegative(),
});

/** Totals of the whole run, as the worker computed them (Requirement 15.3). */
export type RitualTotals = z.infer<typeof totalsSchema>;

const t = z.int().nonnegative();

// --- the event union (Requirement 15.2) ----------------------------------

const runStarted = z.object({
  type: z.literal("run-started"),
  t,
  corpse: z.object({ name: z.string(), version: z.string() }),
  seed: z.int(),
});

const stageStarted = z.object({
  type: z.literal("stage-started"),
  t,
  stage: stageSchema,
});

const stageFinished = z.object({
  type: z.literal("stage-finished"),
  t,
  stage: stageSchema,
  durationMs: z.int().nonnegative(),
  outcome: z.enum(["ok", "failed"]),
});

const coronerSurface = z.object({
  type: z.literal("coroner-surface"),
  t,
  functions: z.array(
    z.object({
      name: z.string(),
      params: z.array(z.unknown()),
    }),
  ),
});

const reconciliation = z.object({
  type: z.literal("reconciliation"),
  t,
  round: z.int().nonnegative(),
  corrected: z.array(correctionSchema),
});

const necromancerRound = z.object({
  type: z.literal("necromancer-round"),
  t,
  round: z.int().nonnegative(),
  kind: z.enum(["modernize", "repair"]),
});

const trialInput = z.object({
  type: z.literal("trial-input"),
  t,
  fn: z.string(),
  index: z.int().nonnegative(),
  input: z.array(z.unknown()),
  corpse: outcomeSchema,
  risen: outcomeSchema,
  agree: z.boolean(),
  /** When present, this input was kept because `index % sampledEvery === 0`
   *  past the head; absent for head inputs. Informational only. */
  sampledEvery: z.int().positive().optional(),
});

const possession = z.object({
  type: z.literal("possession"),
  t,
  fn: z.string(),
  input: z.array(z.unknown()),
  corpse: outcomeSchema,
  risen: outcomeSchema,
  /** The repair round that fixed this possession, or null if it survived to
   *  the end of the run (Requirement 15.2). */
  repairedInRound: z.int().nonnegative().nullable(),
});

const advisoryAttack = z.object({
  type: z.literal("advisory-attack"),
  t,
  id: z.string(),
  input: z.array(z.unknown()),
  corpse: outcomeSchema,
  upstream: outcomeSchema.nullable(),
  risen: outcomeSchema,
});

const exorcism = z.object({
  type: z.literal("exorcism"),
  t,
  fn: z.string(),
  reason: z.string(),
  advisoryId: z.string().nullable(),
});

const runFinished = z.object({
  type: z.literal("run-finished"),
  t,
  status: z.enum(["risen", "possessed", "open-advisory", "failed"]),
  seed: z.int(),
  kiroCliVersion: z.string(),
  /** True when any function had more inputs than the sample kept, so the log
   *  is a sample and not the whole run (Requirement 15.3). */
  sampled: z.boolean(),
  /** The TRUE totals of the whole run, not the counts derivable from the kept
   *  sample (Requirement 15.3, 15.4). */
  totals: totalsSchema,
});

/** A successful `--execute` publish of the risen build (revenant-hardening
 *  Requirement 16.9). Written by `publish-risen` — never a human — AFTER the
 *  run finished, so it is the only event type permitted to follow
 *  `run-finished`. It carries no stage and no totals, so the structural
 *  invariants of `validateRitualLog` are unaffected. */
const published = z.object({
  type: z.literal("published"),
  t,
  /** The scoped published name with version: `<scope>/<basename>@<version>`. */
  name: z.string(),
  /** The npm registry URL of the published package. */
  url: z.string(),
});

export const ritualEventSchema = z.discriminatedUnion("type", [
  runStarted,
  stageStarted,
  stageFinished,
  coronerSurface,
  reconciliation,
  necromancerRound,
  trialInput,
  possession,
  advisoryAttack,
  exorcism,
  runFinished,
  published,
]);

export type RitualEvent = z.infer<typeof ritualEventSchema>;
export type RitualLog = RitualEvent[];

/** One narrowed event type by its `type` tag, for callers that pick a variant. */
export type RitualEventOf<K extends RitualEvent["type"]> = Extract<
  RitualEvent,
  { type: K }
>;

const ritualLogSchema = z.array(ritualEventSchema);

// --- parse (tolerant) and validate (structural) --------------------------

/**
 * Parse an unknown value (e.g. `JSON.parse(ritual.json)`) into a ritual log.
 * Returns `null` on any malformed input and NEVER throws, so a bad or missing
 * `ritual.json` degrades to "no replay available" rather than crashing a page
 * (Requirement 15.5). Pure.
 */
export function parseRitualLog(value: unknown): RitualLog | null {
  const result = ritualLogSchema.safeParse(value);
  return result.success ? result.data : null;
}

/** The result of the structural validation that the schema cannot express. */
export type RitualValidation = { ok: true } | { ok: false; errors: string[] };

/**
 * Check the structural invariants of a ritual log beyond its per-event shape
 * (Requirement 15.4):
 *
 *   - events are in non-decreasing time order;
 *   - every `stage-finished` is preceded by a matching, still-open
 *     `stage-started` for the same stage;
 *   - there is exactly one `run-finished`, and it is the last event.
 *
 * The caller supplies `trueTotals` — the counts the worker computed for the
 * WHOLE run — so the validator can confirm the final event's totals are the
 * true totals and not the counts derivable from the kept sample
 * (Requirement 15.3, 15.4). When `trueTotals` is omitted the totals check is
 * skipped (a reader validating a log it did not produce has no independent
 * truth to compare against).
 *
 * Pure: no I/O, no clock.
 */
export function validateRitualLog(
  events: RitualLog,
  trueTotals?: RitualTotals,
): RitualValidation {
  const errors: string[] = [];

  // Non-decreasing time order.
  for (let i = 1; i < events.length; i++) {
    const cur = events[i]!;
    const prev = events[i - 1]!;
    if (cur.t < prev.t) {
      errors.push(
        `event ${i} (${cur.type}) has time ${cur.t} before event ${i - 1} time ${prev.t}`,
      );
    }
  }

  // Every stage-finished matched by an earlier still-open stage-started.
  const openStages: string[] = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    if (e.type === "stage-started") {
      openStages.push(e.stage);
    } else if (e.type === "stage-finished") {
      const idx = openStages.lastIndexOf(e.stage);
      if (idx === -1) {
        errors.push(
          `event ${i}: stage-finished '${e.stage}' has no matching earlier stage-started`,
        );
      } else {
        openStages.splice(idx, 1);
      }
    }
  }

  // Exactly one run-finished. It must be the last event, UNLESS the only
  // events after it are `published` events, which `publish-risen` appends after
  // the run finished (Requirement 16.9).
  const finalIndex = events.length - 1;
  const finishedCount = events.filter((e) => e.type === "run-finished").length;
  const finishedIndex = events.findIndex((e) => e.type === "run-finished");
  if (finishedCount === 0) {
    errors.push("log has no run-finished event");
  } else if (finishedCount > 1) {
    errors.push(`log has ${finishedCount} run-finished events; expected exactly one`);
  } else if (finishedIndex !== finalIndex) {
    const trailing = events.slice(finishedIndex + 1);
    if (!trailing.every((e) => e.type === "published")) {
      errors.push("run-finished is not the last event (only 'published' may follow it)");
    }
  }

  // Totals in the final event equal the true run totals (Requirement 15.4).
  const final = finishedIndex >= 0 ? events[finishedIndex] : undefined;
  if (trueTotals && final && final.type === "run-finished") {
    for (const key of Object.keys(trueTotals) as (keyof RitualTotals)[]) {
      if (final.totals[key] !== trueTotals[key]) {
        errors.push(
          `run-finished totals.${key} is ${final.totals[key]}, true run total is ${trueTotals[key]}`,
        );
      }
    }
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
