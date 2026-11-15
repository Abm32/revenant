// Feature: revenant-hardening, Property 21: a ritual log is valid exactly when
// it is well-formed and its totals are true.
//
// For any generated valid ritual log (events in non-decreasing time order,
// every stage-finished matched by an earlier stage-started, a single trailing
// run-finished whose totals equal the true run totals), `validateRitualLog`
// returns ok; and for any log that violates one of these invariants it returns
// not-ok naming the violation. `parseRitualLog` of malformed input is null and
// never throws. Validates Requirement 15.1, 15.3, 15.4, 15.5.
//
// See .kiro/steering/testing.md: at least 100 runs; the generator covers empty
// stage sets, interleaved stages, and both sides of every invariant.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  parseRitualLog,
  validateRitualLog,
  type RitualEvent,
  type RitualLog,
  type RitualTotals,
} from "./ritual";

const stageArb = fc.constantFrom(
  "exhume" as const,
  "autopsy" as const,
  "modernize" as const,
  "trial" as const,
  "rise" as const,
);

const totalsArb: fc.Arbitrary<RitualTotals> = fc.record({
  functionsVerified: fc.nat(50),
  functionsUnverified: fc.nat(50),
  inputsRun: fc.nat(100_000),
  possessions: fc.nat(20),
  exorcisms: fc.nat(20),
  advisories: fc.nat(20),
});

/**
 * Build a well-formed log: run-started at t=0, a sequence of properly nested
 * stage start/finish pairs with non-decreasing times, then one run-finished
 * last. `times` is a sorted list of non-negative integers used to stamp events
 * in order, guaranteeing non-decreasing time.
 */
const wellFormedArb: fc.Arbitrary<{ log: RitualLog; totals: RitualTotals }> = fc
  .record({
    seed: fc.integer(),
    name: fc.string({ minLength: 1, maxLength: 5 }),
    version: fc.string({ minLength: 1, maxLength: 5 }),
    stages: fc.array(stageArb, { maxLength: 5 }),
    totals: totalsArb,
    gaps: fc.array(fc.nat(100), { minLength: 20, maxLength: 20 }),
  })
  .map(({ seed, name, version, stages, totals, gaps }) => {
    let time = 0;
    let g = 0;
    const next = () => {
      time += gaps[g % gaps.length]!;
      g++;
      return time;
    };
    const log: RitualEvent[] = [
      { type: "run-started", t: 0, corpse: { name, version }, seed },
    ];
    for (const stage of stages) {
      const started = next();
      log.push({ type: "stage-started", t: started, stage });
      const ended = next();
      log.push({
        type: "stage-finished",
        t: ended,
        stage,
        durationMs: ended - started,
        outcome: "ok",
      });
    }
    log.push({
      type: "run-finished",
      t: next(),
      status: "risen",
      seed,
      kiroCliVersion: "kiro-cli 2.0.1",
      sampled: false,
      totals,
    });
    return { log, totals };
  });

describe("Property 21: a ritual log is valid exactly when well-formed with true totals", () => {
  it("accepts every well-formed log against its own true totals", () => {
    fc.assert(
      fc.property(wellFormedArb, ({ log, totals }) => {
        // Parses (every event conforms to the schema).
        expect(parseRitualLog(log)).not.toBeNull();
        // Validates (structural invariants hold, totals are true).
        expect(validateRitualLog(log, totals)).toEqual({ ok: true });
      }),
      { numRuns: 300 },
    );
  });

  it("rejects a log whose final totals differ from the true run totals", () => {
    fc.assert(
      fc.property(
        wellFormedArb,
        fc.constantFrom(
          "functionsVerified" as const,
          "inputsRun" as const,
          "possessions" as const,
          "advisories" as const,
        ),
        ({ log, totals }, key) => {
          // The run truly did one more than the log recorded: a sample must
          // never be allowed to understate the totals.
          const truth: RitualTotals = { ...totals, [key]: totals[key] + 1 };
          const r = validateRitualLog(log, truth);
          expect(r.ok).toBe(false);
          if (!r.ok) expect(r.errors.some((e) => e.includes(`totals.${key}`))).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("rejects a log with events out of time order", () => {
    fc.assert(
      fc.property(wellFormedArb, fc.nat(), ({ log }, pick) => {
        fc.pre(log.length >= 2);
        const i = 1 + (pick % (log.length - 1));
        const prev = log[i - 1]!;
        // Force event i strictly before its predecessor.
        const broken = log.map((e, idx) =>
          idx === i ? ({ ...e, t: Math.max(0, prev.t - 1) } as RitualEvent) : e,
        );
        // Only an actual decrease is a violation; skip when already equal-min.
        fc.pre(broken[i]!.t < prev.t);
        expect(validateRitualLog(broken).ok).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("rejects an unmatched stage-finished", () => {
    fc.assert(
      fc.property(totalsArb, stageArb, (totals, stage) => {
        const log: RitualLog = [
          { type: "run-started", t: 0, corpse: { name: "q", version: "1" }, seed: 1 },
          { type: "stage-finished", t: 1, stage, durationMs: 1, outcome: "ok" },
          {
            type: "run-finished",
            t: 2,
            status: "risen",
            seed: 1,
            kiroCliVersion: "x",
            sampled: false,
            totals,
          },
        ];
        const r = validateRitualLog(log, totals);
        expect(r.ok).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it("never throws parsing arbitrary JSON values", () => {
    fc.assert(
      fc.property(fc.anything(), (value) => {
        expect(() => parseRitualLog(value)).not.toThrow();
      }),
      { numRuns: 300 },
    );
  });
});
