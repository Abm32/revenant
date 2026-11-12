// Example tests for the verdict engine (task 2.2).
// Covers each verdict (dead, dying, dormant, alive) and the unknown-fact path.
// Requirements 3.1-3.6. Time is always passed in (testing.md).

import { describe, expect, it } from "vitest";
import type { DependencyFacts, Known } from "./types";
import { DORMANT_DAYS, DYING_DAYS, SEVERITY, verdict } from "./verdict";

const NOW = new Date("2024-01-01T00:00:00.000Z");
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** ISO date `days` before NOW. */
function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * MS_PER_DAY).toISOString();
}

function known<T>(value: T): Known<T> {
  return { known: true, value };
}

function unknown<T>(why = "test"): Known<T> {
  return { known: false, why };
}

/** A healthy, all-known baseline: recent publish, not deprecated, not archived,
 *  no advisories. Tests override one field at a time. */
function baseFacts(overrides: Partial<DependencyFacts> = {}): DependencyFacts {
  return {
    name: "example",
    range: "^1.0.0",
    resolvedVersion: "1.2.3",
    resolvedPublishedAt: known(daysAgo(10)),
    latestPublishedAt: known(daysAgo(10)),
    deprecated: known(null),
    repoArchived: known(false),
    advisories: known([]),
    license: known("MIT"),
    weeklyDownloads: known(1000),
    tarballUrl: "https://registry.npmjs.org/example/-/example-1.2.3.tgz",
    integrity: "sha512-abc",
    ...overrides,
  };
}

describe("verdict", () => {
  it("is dead when a deprecation message is present (3.1)", () => {
    const r = verdict(baseFacts({ deprecated: known("use foo instead") }), NOW);
    expect(r.verdict).toBe("dead");
    expect(r.reasons.some((x) => x.fact === "deprecated")).toBe(true);
  });

  it("is dead when the repository is archived (3.1)", () => {
    const r = verdict(baseFacts({ repoArchived: known(true) }), NOW);
    expect(r.verdict).toBe("dead");
    expect(r.reasons.some((x) => x.fact === "repoArchived")).toBe(true);
  });

  it("deprecation wins even over a recent, healthy package (3.1)", () => {
    const r = verdict(
      baseFacts({
        deprecated: known("abandoned"),
        latestPublishedAt: known(daysAgo(1)),
        advisories: known([]),
      }),
      NOW,
    );
    expect(r.verdict).toBe("dead");
  });

  it("is dying when old enough and carrying an advisory (3.2)", () => {
    const r = verdict(
      baseFacts({
        latestPublishedAt: known(daysAgo(DYING_DAYS)),
        advisories: known([{ id: "GHSA-x", summary: "bug", severity: "high" }]),
      }),
      NOW,
    );
    expect(r.verdict).toBe("dying");
    expect(r.reasons.some((x) => x.fact === "advisories")).toBe(true);
  });

  it("is not dying one day under the age threshold (3.2 boundary)", () => {
    const r = verdict(
      baseFacts({
        latestPublishedAt: known(daysAgo(DYING_DAYS - 1)),
        advisories: known([{ id: "GHSA-x", summary: "bug", severity: "high" }]),
      }),
      NOW,
    );
    expect(r.verdict).toBe("alive");
  });

  it("is dormant when old enough but has no advisory (3.3)", () => {
    const r = verdict(
      baseFacts({ latestPublishedAt: known(daysAgo(DORMANT_DAYS)), advisories: known([]) }),
      NOW,
    );
    expect(r.verdict).toBe("dormant");
    expect(r.reasons.some((x) => x.fact === "latestPublishedAt")).toBe(true);
  });

  it("prefers dying over dormant when old and advised (3.2 before 3.3)", () => {
    const r = verdict(
      baseFacts({
        latestPublishedAt: known(daysAgo(DORMANT_DAYS + 100)),
        advisories: known([{ id: "GHSA-y", summary: "bug", severity: null }]),
      }),
      NOW,
    );
    expect(r.verdict).toBe("dying");
  });

  it("is alive for a recent, clean package (3.4)", () => {
    const r = verdict(baseFacts(), NOW);
    expect(r.verdict).toBe("alive");
  });

  it("treats unknown facts as not satisfying a criterion and notes them (3.6)", () => {
    const r = verdict(
      baseFacts({
        deprecated: unknown("npm-registry timed out"),
        repoArchived: unknown("github 404"),
        latestPublishedAt: unknown("no publish time"),
        advisories: unknown("osv down"),
      }),
      NOW,
    );
    expect(r.verdict).toBe("alive");
    const unknownNotes = r.reasons.filter((x) => x.note.startsWith("unknown:"));
    expect(unknownNotes.length).toBe(4);
    for (const reason of unknownNotes) {
      expect(reason.source.length).toBeGreaterThan(0);
    }
  });

  it("every non-alive verdict carries at least one reason (3.5)", () => {
    const dead = verdict(baseFacts({ repoArchived: known(true) }), NOW);
    expect(dead.reasons.length).toBeGreaterThan(0);
    for (const reason of dead.reasons) {
      expect(SEVERITY).toHaveProperty(dead.verdict);
      expect(reason.fact in baseFacts()).toBe(true);
    }
  });
});
