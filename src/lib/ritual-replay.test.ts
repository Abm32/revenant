// Tests for the pure replay model (revenant-hardening task 16.6).

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildReplay, formatDuration, trialInputsByFunction } from "./ritual-replay";
import { parseRitualLog, type RitualLog } from "./ritual";
import type { Outcome } from "./trial/types";

const ret = (v: unknown): Outcome => ({ kind: "return", value: v });

const log: RitualLog = [
  { type: "run-started", t: 0, corpse: { name: "q", version: "0.0.4" }, seed: 42 },
  { type: "stage-started", t: 1, stage: "exhume" },
  { type: "stage-finished", t: 20, stage: "exhume", durationMs: 19, outcome: "ok" },
  { type: "stage-started", t: 21, stage: "autopsy" },
  {
    type: "coroner-surface",
    t: 25,
    functions: [{ name: "parse", params: [] }],
  },
  { type: "stage-finished", t: 100, stage: "autopsy", durationMs: 79, outcome: "ok" },
  { type: "stage-started", t: 101, stage: "modernize" },
  { type: "necromancer-round", t: 102, round: 0, kind: "modernize" },
  { type: "stage-finished", t: 200, stage: "modernize", durationMs: 99, outcome: "ok" },
  { type: "stage-started", t: 201, stage: "trial" },
  { type: "trial-input", t: 202, fn: "parse", index: 0, input: ["a=b"], corpse: ret({ a: "b" }), risen: ret({ a: "b" }), agree: true },
  { type: "trial-input", t: 203, fn: "parse", index: 1, input: ["c=d"], corpse: ret({ c: "d" }), risen: ret({ c: "d" }), agree: true },
  { type: "stage-finished", t: 300, stage: "trial", durationMs: 99, outcome: "ok" },
  { type: "stage-started", t: 301, stage: "rise" },
  { type: "stage-finished", t: 310, stage: "rise", durationMs: 9, outcome: "ok" },
  {
    type: "run-finished",
    t: 311,
    status: "risen",
    seed: 42,
    kiroCliVersion: "kiro-cli 2.0.1",
    sampled: true,
    totals: { functionsVerified: 1, functionsUnverified: 0, inputsRun: 200, possessions: 0, exorcisms: 0, advisories: 1 },
  },
];

describe("buildReplay", () => {
  const replay = buildReplay(log);

  it("reads the run header from the log", () => {
    expect(replay.corpse).toEqual({ name: "q", version: "0.0.4" });
    expect(replay.seed).toBe(42);
    expect(replay.kiroCliVersion).toBe("kiro-cli 2.0.1");
    expect(replay.status).toBe("risen");
    expect(replay.sampled).toBe(true);
    expect(replay.totals?.inputsRun).toBe(200);
  });

  it("has the five acts in order", () => {
    expect(replay.acts.map((a) => a.id)).toEqual([
      "exhume",
      "autopsy",
      "modernize",
      "trial",
      "rise",
    ]);
  });

  it("assigns detail events to the open act", () => {
    const autopsy = replay.acts.find((a) => a.id === "autopsy")!;
    expect(autopsy.events.map((e) => e.type)).toEqual(["coroner-surface"]);
    const trial = replay.acts.find((a) => a.id === "trial")!;
    expect(trial.events).toHaveLength(2);
  });

  it("records each act's real duration", () => {
    const exhume = replay.acts.find((a) => a.id === "exhume")!;
    expect(exhume.durationMs).toBe(19);
    expect(exhume.outcome).toBe("ok");
  });

  it("groups trial inputs by function", () => {
    const trial = replay.acts.find((a) => a.id === "trial")!;
    const groups = trialInputsByFunction(trial);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.fn).toBe("parse");
    expect(groups[0]!.inputs).toHaveLength(2);
  });
});

describe("formatDuration", () => {
  it("formats sub-second, seconds, and minutes", () => {
    expect(formatDuration(500)).toBe("500 ms");
    expect(formatDuration(1400)).toBe("1.4s");
    expect(formatDuration(123_000)).toBe("2m 3s");
    expect(formatDuration(null)).toBe("—");
  });
});

// Regression for the committed querystringify log: its `necromancer-round` is
// emitted just before `stage-started modernize`, and its `exorcism` just after
// `stage-finished trial`. An earlier `buildReplay` only kept detail events
// while a stage was open, so both were silently dropped and the Modernize act
// claimed "No necromancer round was recorded." These assertions read the real
// committed log so a reoccurrence is caught in CI.
describe("buildReplay over the committed querystringify ritual.json", () => {
  const raw: unknown = JSON.parse(
    readFileSync(join(process.cwd(), "crypt", "querystringify@0.0.4", "ritual.json"), "utf8"),
  );
  const log = parseRitualLog(raw);
  if (!log) throw new Error("committed querystringify ritual.json failed to parse");
  const replay = buildReplay(log);
  const act = (id: string) => replay.acts.find((a) => a.id === id)!;

  it("files the necromancer round under Modernize even though it precedes stage-started", () => {
    const rounds = act("modernize").events.filter((e) => e.type === "necromancer-round");
    expect(rounds).toHaveLength(1);
    expect(rounds[0]).toMatchObject({ round: 0, kind: "modernize" });
  });

  it("files the exorcism under Trial even though it follows stage-finished", () => {
    const exorcisms = act("trial").events.filter((e) => e.type === "exorcism");
    expect(exorcisms).toHaveLength(1);
    expect(exorcisms[0]).toMatchObject({ fn: "parse", advisoryId: "GHSA-hxcm-v35h-mg2x" });
  });

  it("keeps all 141 advisory attacks and 38 sampled inputs in the Trial act", () => {
    const trial = act("trial");
    expect(trial.events.filter((e) => e.type === "advisory-attack")).toHaveLength(141);
    expect(trial.events.filter((e) => e.type === "trial-input")).toHaveLength(38);
  });

  it("reads the true totals and status from run-finished", () => {
    expect(replay.status).toBe("risen");
    expect(replay.totals).toMatchObject({
      functionsVerified: 2,
      inputsRun: 400,
      possessions: 0,
      exorcisms: 1,
      advisories: 1,
    });
  });
});
