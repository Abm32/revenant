// Example tests for the pure plot ordering (task 8.1).
// Verifies the two-level order from Requirement 4.1: verdict severity first
// (dead, dying, dormant, alive), then weekly downloads descending; and that
// unknown download counts sort last within a verdict group.

import { describe, expect, it } from "vitest";
import type { DependencyFacts, Verdict, VerdictResult } from "@/lib/types";
import { orderPlots, type Plot } from "@/lib/order";

function facts(name: string, downloads: number | null): DependencyFacts {
  return {
    name,
    range: "^1.0.0",
    resolvedVersion: "1.0.0",
    resolvedPublishedAt: { known: true, value: "2020-01-01T00:00:00.000Z" },
    latestPublishedAt: { known: true, value: "2020-01-01T00:00:00.000Z" },
    deprecated: { known: true, value: null },
    repoArchived: { known: true, value: false },
    advisories: { known: true, value: [] },
    license: { known: true, value: "MIT" },
    weeklyDownloads:
      downloads === null ? { known: false, why: "source failed" } : { known: true, value: downloads },
    tarballUrl: "https://registry.npmjs.org/x/-/x-1.0.0.tgz",
    integrity: "sha512-x",
  };
}

function plot(name: string, verdict: Verdict, downloads: number | null): Plot {
  const result: VerdictResult = { verdict, reasons: [] };
  return { facts: facts(name, downloads), verdict: result };
}

describe("orderPlots (Requirement 4.1)", () => {
  it("orders by verdict severity: dead, dying, dormant, alive", () => {
    const input = [
      plot("a", "alive", 100),
      plot("b", "dead", 1),
      plot("c", "dormant", 50),
      plot("d", "dying", 10),
    ];
    const names = orderPlots(input).map((p) => p.facts.name);
    expect(names).toEqual(["b", "d", "c", "a"]);
  });

  it("orders by weekly downloads descending within a verdict group", () => {
    const input = [
      plot("low", "dead", 5),
      plot("high", "dead", 5000),
      plot("mid", "dead", 500),
    ];
    const names = orderPlots(input).map((p) => p.facts.name);
    expect(names).toEqual(["high", "mid", "low"]);
  });

  it("sorts unknown download counts last within a verdict group", () => {
    const input = [
      plot("unknown", "dying", null),
      plot("known", "dying", 1),
    ];
    const names = orderPlots(input).map((p) => p.facts.name);
    expect(names).toEqual(["known", "unknown"]);
  });

  it("does not mutate the input array", () => {
    const input = [plot("a", "alive", 1), plot("b", "dead", 1)];
    const copy = [...input];
    orderPlots(input);
    expect(input).toEqual(copy);
  });
});
