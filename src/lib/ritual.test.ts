// Example tests for the ritual event model (revenant-hardening task 16.1).
// See .kiro/specs/revenant-hardening/requirements.md Requirement 15.

import { describe, expect, it } from "vitest";
import {
  parseRitualLog,
  validateRitualLog,
  type RitualLog,
  type RitualTotals,
} from "./ritual";

const totals: RitualTotals = {
  functionsVerified: 2,
  functionsUnverified: 0,
  inputsRun: 400,
  possessions: 0,
  exorcisms: 0,
  advisories: 1,
};

/** A minimal well-formed log: run-started, one stage pair, run-finished. */
function wellFormed(): RitualLog {
  return [
    { type: "run-started", t: 0, corpse: { name: "q", version: "1.0.0" }, seed: 42 },
    { type: "stage-started", t: 1, stage: "exhume" },
    { type: "stage-finished", t: 5, stage: "exhume", durationMs: 4, outcome: "ok" },
    {
      type: "run-finished",
      t: 10,
      status: "risen",
      seed: 42,
      kiroCliVersion: "kiro-cli 2.0.1",
      sampled: false,
      totals,
    },
  ];
}

describe("parseRitualLog", () => {
  it("parses a well-formed log", () => {
    const log = parseRitualLog(wellFormed());
    expect(log).not.toBeNull();
    expect(log).toHaveLength(4);
  });

  it("returns null for a non-array", () => {
    expect(parseRitualLog({})).toBeNull();
    expect(parseRitualLog(null)).toBeNull();
    expect(parseRitualLog("ritual")).toBeNull();
  });

  it("returns null for an unknown event type", () => {
    expect(parseRitualLog([{ type: "seance", t: 0 }])).toBeNull();
  });

  it("returns null for a negative timestamp", () => {
    expect(
      parseRitualLog([{ type: "stage-started", t: -1, stage: "exhume" }]),
    ).toBeNull();
  });

  it("returns null when a required field is missing", () => {
    expect(parseRitualLog([{ type: "run-started", t: 0, seed: 1 }])).toBeNull();
  });

  it("never throws on deeply malformed input", () => {
    expect(() => parseRitualLog(Symbol("x") as unknown)).not.toThrow();
    expect(parseRitualLog(Symbol("x") as unknown)).toBeNull();
  });

  it("parses a trial-input event with sampled outcomes", () => {
    const log = parseRitualLog([
      {
        type: "trial-input",
        t: 7,
        fn: "parse",
        index: 0,
        input: ["a=b"],
        corpse: { kind: "return", value: { a: "b" } },
        risen: { kind: "return", value: { a: "b" } },
        agree: true,
      },
    ]);
    expect(log).not.toBeNull();
  });
});

describe("validateRitualLog", () => {
  it("accepts a well-formed log whose totals match the true run", () => {
    expect(validateRitualLog(wellFormed(), totals)).toEqual({ ok: true });
  });

  it("rejects events out of time order", () => {
    const log = wellFormed();
    log[2] = { ...log[2], t: 0 } as RitualLog[number]; // finished before started
    const r = validateRitualLog(log);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toMatch(/before/);
  });

  it("rejects a stage-finished with no matching stage-started", () => {
    const log: RitualLog = [
      { type: "run-started", t: 0, corpse: { name: "q", version: "1" }, seed: 1 },
      { type: "stage-finished", t: 1, stage: "autopsy", durationMs: 1, outcome: "ok" },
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
    const r = validateRitualLog(log);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toMatch(/no matching earlier stage-started/);
  });

  it("rejects a log with no run-finished", () => {
    const log = wellFormed().slice(0, 3);
    const r = validateRitualLog(log);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toMatch(/no run-finished/);
  });

  it("rejects a run-finished that is not last", () => {
    const log = wellFormed();
    log.push({ type: "stage-started", t: 11, stage: "rise" });
    const r = validateRitualLog(log);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toMatch(/not the last event/);
  });

  it("accepts a published event appended after run-finished", () => {
    // publish-risen appends this after the run finished (Requirement 16.9).
    const log = wellFormed();
    log.push({
      type: "published",
      t: 12,
      name: "@scope/q@1.0.0",
      url: "https://www.npmjs.com/package/@scope/q",
    });
    const parsed = parseRitualLog(log);
    expect(parsed).not.toBeNull();
    const r = validateRitualLog(log, totals);
    expect(r.ok).toBe(true);
  });

  it("rejects totals taken from a sample instead of the true run", () => {
    const log = wellFormed();
    // The log claims inputsRun 400, but the true run did 500: a sample must
    // never be allowed to understate the totals.
    const r = validateRitualLog(log, { ...totals, inputsRun: 500 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toMatch(/totals\.inputsRun/);
  });
});
