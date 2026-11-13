// Example tests for the summary-strip figures (revenant-hardening Requirement
// 14.4, 14.12). These pin the pure helpers that feed the live scan counters and
// the summary strip so the UI can never show a decorative or invented number:
// an empty scan yields all-zero counts and no "worst" entry; unknown advisory
// counts are treated as zero (never invented); ties break by name; the limit
// is honoured.

import { describe, expect, it } from "vitest";
import type { DependencyFacts, Verdict } from "@/lib/types";
import {
  WORST_ADVISORIES_LIMIT,
  tallyVerdicts,
  worstAdvisories,
} from "@/lib/presentation";

function facts(
  name: string,
  advisories: { known: true; value: { id: string; summary: string; severity: string | null }[] } | { known: false; why: string },
): DependencyFacts {
  return {
    name,
    range: "^1.0.0",
    resolvedVersion: "1.0.0",
    resolvedPublishedAt: { known: true, value: "2020-06-15T00:00:00.000Z" },
    latestPublishedAt: { known: true, value: "2020-06-15T00:00:00.000Z" },
    deprecated: { known: true, value: null },
    repoArchived: { known: true, value: false },
    advisories,
    license: { known: true, value: "MIT" },
    weeklyDownloads: { known: true, value: 0 },
    tarballUrl: `https://registry.npmjs.org/${name}/-/${name}-1.0.0.tgz`,
    integrity: "sha512-x",
  };
}

function adv(n: number) {
  return {
    known: true as const,
    value: Array.from({ length: n }, (_, i) => ({ id: `A${i}`, summary: "", severity: null })),
  };
}

function plot(verdict: Verdict) {
  return { verdict: { verdict } };
}

describe("tallyVerdicts", () => {
  it("is all-zero for an empty scan", () => {
    expect(tallyVerdicts([])).toEqual({ scanned: 0, dead: 0, dying: 0, dormant: 0, alive: 0 });
  });

  it("counts each verdict and the total", () => {
    const t = tallyVerdicts([
      plot("dead"),
      plot("dead"),
      plot("dying"),
      plot("dormant"),
      plot("alive"),
      plot("alive"),
      plot("alive"),
    ]);
    expect(t).toEqual({ scanned: 7, dead: 2, dying: 1, dormant: 1, alive: 3 });
  });

  it("keeps the buckets consistent with the total", () => {
    const t = tallyVerdicts([plot("dead"), plot("alive"), plot("dying")]);
    expect(t.dead + t.dying + t.dormant + t.alive).toBe(t.scanned);
  });
});

describe("worstAdvisories", () => {
  it("is empty for an empty scan", () => {
    expect(worstAdvisories([])).toEqual([]);
  });

  it("excludes dependencies with no advisories", () => {
    const rows = worstAdvisories([
      { facts: facts("clean", adv(0)) },
      { facts: facts("bad", adv(2)) },
    ]);
    expect(rows).toEqual([{ name: "bad", version: "1.0.0", advisories: 2 }]);
  });

  it("treats an unknown advisory count as zero (never invents a figure)", () => {
    const rows = worstAdvisories([
      { facts: facts("unknown", { known: false, why: "osv timeout" }) },
    ]);
    expect(rows).toEqual([]);
  });

  it("orders by advisory count descending then name ascending", () => {
    const rows = worstAdvisories([
      { facts: facts("beta", adv(3)) },
      { facts: facts("alpha", adv(3)) },
      { facts: facts("gamma", adv(5)) },
    ]);
    expect(rows.map((r) => r.name)).toEqual(["gamma", "alpha", "beta"]);
  });

  it("honours the limit", () => {
    const rows = worstAdvisories(
      [
        { facts: facts("a", adv(5)) },
        { facts: facts("b", adv(4)) },
        { facts: facts("c", adv(3)) },
        { facts: facts("d", adv(2)) },
      ],
      2,
    );
    expect(rows.map((r) => r.name)).toEqual(["a", "b"]);
    expect(WORST_ADVISORIES_LIMIT).toBe(3);
  });
});
