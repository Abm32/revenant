// Tests for the ritual recorder (revenant-hardening task 16.3).
// The recorder builds a ritual log as a run happens; here we drive it with a
// fake clock and check sampling, possession repair tracking, true totals, and
// that the log it produces parses and validates.

import { describe, expect, it } from "vitest";
import { RitualRecorder } from "./ritual-recorder";
import {
  parseRitualLog,
  validateRitualLog,
  RITUAL_SAMPLE_HEAD,
  RITUAL_SAMPLE_EVERY,
  type RitualEventOf,
  type RitualTotals,
} from "./ritual";
import type { Outcome } from "./trial/types";

const ret = (v: unknown): Outcome => ({ kind: "return", value: v });

/** A monotonically increasing fake clock, one ms per read. */
function fakeClock(): () => number {
  let t = 1000;
  return () => t++;
}

const totals: RitualTotals = {
  functionsVerified: 1,
  functionsUnverified: 0,
  inputsRun: 200,
  possessions: 0,
  exorcisms: 0,
  advisories: 0,
};

describe("RitualRecorder", () => {
  it("stamps t as ms since the run started", () => {
    const r = new RitualRecorder(fakeClock());
    r.runStarted({ name: "q", version: "1" }, 42);
    const log = r.toLog();
    expect(log[0]!.t).toBeGreaterThanOrEqual(0);
    expect(log[0]!.t).toBeLessThan(10); // close to the time origin
  });

  it("keeps the first HEAD inputs then every EVERYth, flagging sampled", () => {
    const r = new RitualRecorder(fakeClock());
    r.runStarted({ name: "q", version: "1" }, 42);
    r.beginTrialRound();
    const total = 200;
    for (let i = 0; i < total; i++) {
      r.trialInput("parse", [`in${i}`], ret(i), ret(i), true);
    }
    r.runFinished("risen", 42, "kiro-cli 2.0.1", { ...totals, inputsRun: total });

    const kept = r.toLog().filter((e) => e.type === "trial-input") as RitualEventOf<"trial-input">[];
    // Expected kept indices: 0..HEAD-1 plus every EVERYth at/after HEAD.
    const expected: number[] = [];
    for (let i = 0; i < total; i++) {
      if (i < RITUAL_SAMPLE_HEAD || i % RITUAL_SAMPLE_EVERY === 0) expected.push(i);
    }
    expect(kept.map((e) => e.index)).toEqual(expected);
    // The run was sampled (more inputs than kept).
    const finished = r.toLog().at(-1) as RitualEventOf<"run-finished">;
    expect(finished.sampled).toBe(true);
    // The totals are the TRUE run totals, not the kept count.
    expect(finished.totals.inputsRun).toBe(total);
    expect(kept.length).toBeLessThan(total);
  });

  it("marks a possession repaired in the round it disappears", () => {
    const r = new RitualRecorder(fakeClock());
    r.runStarted({ name: "q", version: "1" }, 42);
    // Round 0: a possession appears.
    r.possession("parse", ["bad"], ret("x"), ret("y"));
    // Round 1 repaired it: survivors no longer include it.
    r.markRepairedExcept(1, []);
    r.runFinished("risen", 42, "kiro-cli 2.0.1", { ...totals, possessions: 1 });

    const poss = r.toLog().find((e) => e.type === "possession") as RitualEventOf<"possession">;
    expect(poss.repairedInRound).toBe(1);
  });

  it("leaves a surviving possession unrepaired (null)", () => {
    const r = new RitualRecorder(fakeClock());
    r.runStarted({ name: "q", version: "1" }, 42);
    r.possession("parse", ["bad"], ret("x"), ret("y"));
    // It still survives in round 1.
    r.markRepairedExcept(1, [{ fn: "parse", input: ["bad"] }]);
    r.runFinished("possessed", 42, "kiro-cli 2.0.1", { ...totals, possessions: 1 });

    const poss = r.toLog().find((e) => e.type === "possession") as RitualEventOf<"possession">;
    expect(poss.repairedInRound).toBeNull();
  });

  it("produces a log that parses and validates against its true totals", () => {
    const r = new RitualRecorder(fakeClock());
    r.runStarted({ name: "q", version: "1" }, 42);
    r.stageStarted("exhume");
    r.stageFinished("exhume", 5, "ok");
    r.beginTrialRound();
    r.trialInput("parse", ["a=b"], ret({ a: "b" }), ret({ a: "b" }), true);
    r.runFinished("risen", 42, "kiro-cli 2.0.1", { ...totals, inputsRun: 1 });

    const log = parseRitualLog(r.toLog());
    expect(log).not.toBeNull();
    expect(validateRitualLog(log!, { ...totals, inputsRun: 1 })).toEqual({ ok: true });
  });
});

describe("RitualRecorder.carryForward (retrial mode)", () => {
  it("keeps the carried events and times later events after them", () => {
    let clock = 1000;
    const rec = new RitualRecorder(() => clock);
    rec.carryForward([
      { type: "run-started", t: 0, corpse: { name: "p", version: "1.0.0" }, seed: 1 },
      { type: "necromancer-round", t: 500, round: 0, kind: "modernize" },
    ]);
    clock = 1040;
    rec.stageStarted("trial");
    const log = rec.toLog();
    expect(log.map((e) => e.type)).toEqual(["run-started", "necromancer-round", "stage-started"]);
    expect(log[2]!.t).toBe(540);
  });
});
