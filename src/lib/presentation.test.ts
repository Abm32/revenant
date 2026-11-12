// Example tests for the pure presentation encodings (tasks 8.4, 4.2/4.3).
// Each visual encoding must carry a data point and have a text equivalent
// (.kiro/steering/product.md "Theme rule"; Requirement 4.3). These tests pin
// the bucket boundaries and the unknown-fact text so the imagery can never
// drift away from the datum it represents.

import { describe, expect, it } from "vitest";
import type { DependencyFacts } from "@/lib/types";
import {
  MAX_CRACKS,
  NAME_ENGRAVE_MAX,
  SCENE_ROWS,
  cracksFor,
  DEATH_MARK_VERDICTS,
  deathMarkFor,
  deathYear,
  engraveName,
  glowFor,
  latestPublishText,
  mossFor,
  resolvedPublishText,
  sceneDepthFor,
  trialCoverage,
} from "@/lib/presentation";

const now = new Date("2026-01-01T00:00:00.000Z");

function base(): DependencyFacts {
  return {
    name: "pkg",
    range: "^1.0.0",
    resolvedVersion: "1.0.0",
    resolvedPublishedAt: { known: true, value: "2020-06-15T00:00:00.000Z" },
    latestPublishedAt: { known: true, value: "2020-06-15T00:00:00.000Z" },
    deprecated: { known: true, value: null },
    repoArchived: { known: true, value: false },
    advisories: { known: true, value: [] },
    license: { known: true, value: "MIT" },
    weeklyDownloads: { known: true, value: 0 },
    tarballUrl: "https://registry.npmjs.org/pkg/-/pkg-1.0.0.tgz",
    integrity: "sha512-x",
  };
}

function daysAgo(n: number): string {
  return new Date(now.getTime() - n * 24 * 60 * 60 * 1000).toISOString();
}

describe("mossFor (staleness encoding)", () => {
  it("buckets days since last publish into levels 0–3", () => {
    const cases: Array<[number, number]> = [
      [100, 0],
      [400, 1],
      [800, 2],
      [2000, 3],
    ];
    for (const [days, level] of cases) {
      const f = base();
      f.latestPublishedAt = { known: true, value: daysAgo(days) };
      const moss = mossFor(f, now);
      expect(moss.level).toBe(level);
      expect(moss.days).toBe(days);
      expect(moss.text).toContain(`${days} days ago`);
    }
  });

  it("reports unknown when the date is missing or unparseable", () => {
    const f = base();
    f.latestPublishedAt = { known: false, why: "registry failed" };
    const moss = mossFor(f, now);
    expect(moss.level).toBeNull();
    expect(moss.text).toMatch(/unknown/);
  });
});

describe("cracksFor (advisory encoding)", () => {
  it("draws one crack per advisory, capped, but reports the true count", () => {
    const f = base();
    f.advisories = {
      known: true,
      value: Array.from({ length: 8 }, (_, i) => ({ id: `A${i}`, summary: "", severity: null })),
    };
    const cracks = cracksFor(f);
    expect(cracks.count).toBe(MAX_CRACKS);
    expect(cracks.advisories).toBe(8);
    expect(cracks.text).toContain("8");
  });

  it("reports unknown advisories", () => {
    const f = base();
    f.advisories = { known: false, why: "osv timeout" };
    expect(cracksFor(f).count).toBeNull();
    expect(cracksFor(f).text).toMatch(/unknown/);
  });
});

describe("glowFor (downloads encoding)", () => {
  it("scales intensity with log10 of weekly downloads, clamped to 0–4", () => {
    const cases: Array<[number, number]> = [
      [0, 0],
      [5, 0],
      [50, 1],
      [500, 2],
      [5000, 3],
      [50000, 4],
      [5000000, 4],
    ];
    for (const [downloads, intensity] of cases) {
      const f = base();
      f.weeklyDownloads = { known: true, value: downloads };
      expect(glowFor(f).intensity).toBe(intensity);
    }
  });

  it("reports unknown downloads", () => {
    const f = base();
    f.weeklyDownloads = { known: false, why: "downloads api failed" };
    expect(glowFor(f).intensity).toBeNull();
    expect(glowFor(f).text).toMatch(/unknown/);
  });
});

describe("resolvedPublishText", () => {
  it("formats a known date as YYYY-MM-DD", () => {
    expect(resolvedPublishText(base())).toBe("2020-06-15");
  });
  it("states unknown when missing", () => {
    const f = base();
    f.resolvedPublishedAt = { known: false, why: "x" };
    expect(resolvedPublishText(f)).toMatch(/unknown/);
  });
});

describe("latestPublishText", () => {
  it("formats the package's newest-version date as YYYY-MM-DD", () => {
    const f = base();
    f.latestPublishedAt = { known: true, value: "2026-10-10T00:00:00.000Z" };
    expect(latestPublishText(f)).toBe("2026-10-10");
  });
  it("states unknown when missing", () => {
    const f = base();
    f.latestPublishedAt = { known: false, why: "x" };
    expect(latestPublishText(f)).toMatch(/unknown/);
  });
});

describe("sceneDepthFor (graveyard scene depth, task 9.1)", () => {
  it("puts the first ordered plot in the front row at full scale", () => {
    const d = sceneDepthFor(0);
    expect(d.row).toBe(0);
    expect(d.depth).toBe(0);
    expect(d.scale).toBe(1);
    expect(d.text).toMatch(/front/);
  });

  it("staggers consecutive plots into alternating rows by default", () => {
    expect(sceneDepthFor(0).row).toBe(0);
    expect(sceneDepthFor(1).row).toBe(1);
    expect(sceneDepthFor(2).row).toBe(0);
    expect(sceneDepthFor(3).row).toBe(1);
  });

  it("recedes back rows with a smaller, still-legible scale", () => {
    const back = sceneDepthFor(1);
    expect(back.depth).toBe(1);
    expect(back.scale).toBeGreaterThan(0.85);
    expect(back.scale).toBeLessThan(1);
    expect(back.text).toMatch(/row 2/);
  });

  it("supports an explicit row count", () => {
    expect(sceneDepthFor(0, 3).row).toBe(0);
    expect(sceneDepthFor(1, 3).depth).toBeCloseTo(0.5);
    expect(sceneDepthFor(2, 3).depth).toBe(1);
    expect(sceneDepthFor(3, 3).row).toBe(0);
  });

  it("is total: floors and clamps odd indices and row counts", () => {
    expect(sceneDepthFor(-5).row).toBe(0);
    expect(sceneDepthFor(2.9).row).toBe(0);
    // A single row collapses depth to the front.
    expect(sceneDepthFor(7, 1)).toMatchObject({ row: 0, depth: 0, scale: 1 });
    // A zero/negative row count is clamped up to one row.
    expect(sceneDepthFor(3, 0).row).toBe(0);
  });

  it("exposes the default row count", () => {
    expect(SCENE_ROWS).toBe(2);
  });
});

describe("deathYear (engraved year on the arch)", () => {
  it("takes the UTC year of the resolved version's publish date", () => {
    const f = base();
    f.resolvedPublishedAt = { known: true, value: "2020-02-11T00:00:00.000Z" };
    expect(deathYear(f)).toBe(2020);
  });

  it("engraves the resolved version's year, not the package's latest release", () => {
    // The uuid@3.4.0 / rimraf@2.7.1 defect: the depended-on version is old and
    // deprecated, but the package shipped a new release weeks ago. The engraving
    // must describe the resolved version, so it stays on the old year.
    const f = base();
    f.resolvedVersion = "3.4.0";
    f.resolvedPublishedAt = { known: true, value: "2020-01-16T00:00:00.000Z" };
    f.latestPublishedAt = { known: true, value: "2026-10-10T00:00:00.000Z" };
    expect(deathYear(f)).toBe(2020);
  });

  it("is null when the resolved version's date is unknown (engrave nothing, not a guess)", () => {
    const f = base();
    f.resolvedPublishedAt = { known: false, why: "registry failed" };
    // Even with a known latest date, no year is invented.
    f.latestPublishedAt = { known: true, value: "2026-10-10T00:00:00.000Z" };
    expect(deathYear(f)).toBeNull();
  });

  it("is null when the resolved version's date is unparseable", () => {
    const f = base();
    f.resolvedPublishedAt = { known: true, value: "not-a-date" };
    expect(deathYear(f)).toBeNull();
  });
});

describe("deathMarkFor (arch death mark, hardening Requirement 12)", () => {
  it("engraves a cross and year for a dead package", () => {
    const f = base();
    f.resolvedPublishedAt = { known: true, value: "2020-02-11T00:00:00.000Z" };
    const mark = deathMarkFor("dead", f);
    expect(mark).not.toBeNull();
    expect(mark!.year).toBe(2020);
    expect(mark!.text).toBe("† 2020");
  });

  it("engraves a cross and year for a dying package", () => {
    const f = base();
    f.resolvedPublishedAt = { known: true, value: "2021-06-01T00:00:00.000Z" };
    const mark = deathMarkFor("dying", f);
    expect(mark).not.toBeNull();
    expect(mark!.text).toBe("† 2021");
  });

  it("produces no death mark for an alive package (the react † 2024 defect)", () => {
    const f = base();
    f.resolvedPublishedAt = { known: true, value: "2024-04-01T00:00:00.000Z" };
    expect(deathMarkFor("alive", f)).toBeNull();
  });

  it("produces no death mark for a dormant package (not confirmed dead)", () => {
    const f = base();
    f.resolvedPublishedAt = { known: true, value: "2019-01-01T00:00:00.000Z" };
    expect(deathMarkFor("dormant", f)).toBeNull();
  });

  it("still marks an in-set verdict whose year is unknown, without inventing one", () => {
    const f = base();
    f.resolvedPublishedAt = { known: false, why: "registry failed" };
    const mark = deathMarkFor("dead", f);
    expect(mark).not.toBeNull();
    expect(mark!.year).toBeNull();
    expect(mark!.text).toBe("† year unknown");
  });

  it("exposes the allowed set as exactly dead and dying", () => {
    expect([...DEATH_MARK_VERDICTS].sort()).toEqual(["dead", "dying"]);
  });
});

describe("engraveName (arch name truncation)", () => {
  it("keeps a short name untouched and marks it not truncated", () => {
    const e = engraveName("request");
    expect(e.display).toBe("request");
    expect(e.truncated).toBe(false);
    expect(e.full).toBe("request");
  });

  it("keeps a name exactly at the limit untouched", () => {
    const name = "a".repeat(NAME_ENGRAVE_MAX);
    const e = engraveName(name);
    expect(e.display).toBe(name);
    expect(e.truncated).toBe(false);
  });

  it("truncates a long name to exactly max characters with one ellipsis", () => {
    const name = "@babel/plugin-transform-runtime";
    const e = engraveName(name);
    expect(e.truncated).toBe(true);
    expect(e.display.length).toBe(NAME_ENGRAVE_MAX);
    expect(e.display.endsWith("…")).toBe(true);
    expect(e.full).toBe(name);
  });

  it("honours an explicit max", () => {
    const e = engraveName("abcdefghij", 5);
    expect(e.display).toBe("abcd…");
    expect(e.display.length).toBe(5);
    expect(e.truncated).toBe(true);
  });

  it("is total for a tiny max", () => {
    const e = engraveName("abc", 0);
    expect(e.display).toBe("…");
    expect(e.truncated).toBe(true);
  });
});

describe("trialCoverage (task 12.2: honest verification)", () => {
  it("is full only when nothing is unverified and something was verified", () => {
    const c = trialCoverage(3, 0);
    expect(c).toMatchObject({ verified: 3, unverified: 0, total: 3, fullyVerified: true });
  });

  it("is never full when any function is unverified", () => {
    // The querystring record's real shape: 2 verified, 2 unverified.
    const c = trialCoverage(2, 2);
    expect(c.total).toBe(4);
    expect(c.fullyVerified).toBe(false);
  });

  it("is never full when nothing was verified", () => {
    expect(trialCoverage(0, 0).fullyVerified).toBe(false);
    expect(trialCoverage(0, 5).fullyVerified).toBe(false);
  });

  it("clamps negative or fractional counts", () => {
    const c = trialCoverage(-1, 2.9);
    expect(c.verified).toBe(0);
    expect(c.unverified).toBe(2);
  });
});
