// Tests for the scan core (task 7.3).
// Verifies, with injected fakes and no network (see .kiro/steering/testing.md):
//   - invalid input yields nothing and calls no data source (Requirement 1.3),
//   - an empty manifest streams only a `done` line (Requirement 1.4),
//   - the 200-entry cap surfaces as `truncated: true` on `done` (Requirement 1.6),
//   - a GitHub repo URL is resolved by fetching package.json (Requirement 1.2),
//   - dependencies resolve with a bounded concurrency (design.md).

import { describe, expect, it, vi } from "vitest";
import type { Dep, DependencyFacts, Known, ScanLine } from "@/lib/types";
import {
  SCAN_CONCURRENCY,
  ScanInputError,
  resolveToManifest,
  scanStream,
} from "./scan-core";

/** Minimal, fully-known facts for a dependency; enough for `verdict` to run. */
function facts(dep: Dep): DependencyFacts {
  return {
    name: dep.name,
    range: dep.range,
    resolvedVersion: "1.0.0",
    resolvedPublishedAt: { known: true, value: "2024-01-01T00:00:00.000Z" },
    latestPublishedAt: { known: true, value: "2024-01-01T00:00:00.000Z" },
    deprecated: { known: true, value: null },
    repoArchived: { known: true, value: false },
    advisories: { known: true, value: [] },
    license: { known: true, value: "MIT" },
    weeklyDownloads: { known: true, value: 1 },
    tarballUrl: "https://registry.npmjs.org/x/-/x-1.0.0.tgz",
    integrity: "sha512-x",
  };
}

const now = new Date("2026-01-01T00:00:00.000Z");

async function collect(input: string, options: Parameters<typeof scanStream>[1]): Promise<ScanLine[]> {
  const lines: ScanLine[] = [];
  for await (const line of scanStream(input, options)) {
    lines.push(line);
  }
  return lines;
}

describe("invalid input makes no source calls (Requirement 1.3)", () => {
  it("throws ScanInputError(400) and never calls collectFacts", async () => {
    const collectFacts = vi.fn();
    const fetchManifestText = vi.fn();
    await expect(
      collect("this is not json and not a url", { collectFacts, fetchManifestText, now }),
    ).rejects.toBeInstanceOf(ScanInputError);
    expect(collectFacts).not.toHaveBeenCalled();
    expect(fetchManifestText).not.toHaveBeenCalled();
  });

  it("carries the expected-message and a 400 status", async () => {
    try {
      await resolveToManifest("", {});
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(ScanInputError);
      expect((err as ScanInputError).status).toBe(400);
      expect((err as ScanInputError).message).toMatch(/package\.json/i);
    }
  });
});

describe("empty manifest (Requirement 1.4)", () => {
  it("streams only a done line with no plots and no source calls", async () => {
    const collectFacts = vi.fn();
    const lines = await collect('{"dependencies":{}}', { collectFacts, now });
    expect(collectFacts).not.toHaveBeenCalled();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual({ type: "done", skipped: [], truncated: false, scanned: 0 });
  });
});

describe("truncation notice (Requirement 1.6)", () => {
  it("sets truncated=true on done when the manifest exceeds the cap", async () => {
    const deps: Record<string, string> = {};
    for (let i = 0; i < 250; i++) deps[`pkg-${i}`] = "^1.0.0";
    const manifest = JSON.stringify({ dependencies: deps });

    const collectFacts = vi.fn(
      async (dep: Dep): Promise<DependencyFacts> => facts(dep),
    );
    const lines = await collect(manifest, { collectFacts, now });

    const done = lines.find((l) => l.type === "done");
    expect(done).toBeDefined();
    if (done && done.type === "done") {
      expect(done.truncated).toBe(true);
      // At most 200 dependencies scanned (the cap).
      expect(done.scanned).toBeLessThanOrEqual(200);
    }
    const plots = lines.filter((l) => l.type === "plot");
    expect(plots.length).toBeLessThanOrEqual(200);
  });
});

describe("plots and verdicts (Requirement 4.4)", () => {
  it("emits one plot per dependency plus a terminal done line", async () => {
    const collectFacts = vi.fn(async (dep: Dep): Promise<DependencyFacts> => facts(dep));
    const manifest = '{"dependencies":{"a":"^1.0.0","b":"^2.0.0"},"devDependencies":{"c":"^3.0.0"}}';
    const lines = await collect(manifest, { collectFacts, now });

    const plots = lines.filter((l) => l.type === "plot");
    expect(plots).toHaveLength(3);
    for (const plot of plots) {
      if (plot.type === "plot") {
        expect(plot.verdict.verdict).toBe("alive");
      }
    }
    expect(lines.at(-1)).toMatchObject({ type: "done", scanned: 3 });
  });

  it("lists non-registry ranges as skipped without scanning them", async () => {
    const collectFacts = vi.fn(async (dep: Dep): Promise<DependencyFacts> => facts(dep));
    const manifest =
      '{"dependencies":{"ok":"^1.0.0","local":"file:../x","forked":"github:a/b"}}';
    const lines = await collect(manifest, { collectFacts, now });

    expect(collectFacts).toHaveBeenCalledTimes(1);
    const done = lines.find((l) => l.type === "done");
    if (done && done.type === "done") {
      expect(done.skipped.map((s) => s.name).sort()).toEqual(["forked", "local"]);
    }
  });

  it("never runs more than the concurrency cap of lookups at once", async () => {
    let active = 0;
    let peak = 0;
    const collectFacts = vi.fn(async (dep: Dep): Promise<DependencyFacts> => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 1));
      active -= 1;
      return facts(dep);
    });

    const deps: Record<string, string> = {};
    for (let i = 0; i < 30; i++) deps[`pkg-${i}`] = "^1.0.0";
    await collect(JSON.stringify({ dependencies: deps }), {
      collectFacts,
      now,
      concurrency: SCAN_CONCURRENCY,
    });

    expect(peak).toBeLessThanOrEqual(SCAN_CONCURRENCY);
    expect(collectFacts).toHaveBeenCalledTimes(30);
  });
});

describe("GitHub repo URL resolution (Requirement 1.2)", () => {
  it("fetches package.json from the repo and scans it", async () => {
    const fetchManifestText = vi.fn(
      async (): Promise<Known<string>> => ({
        known: true,
        value: '{"dependencies":{"left-pad":"^1.0.0"}}',
      }),
    );
    const collectFacts = vi.fn(async (dep: Dep): Promise<DependencyFacts> => facts(dep));

    const lines = await collect("https://github.com/owner/repo", {
      fetchManifestText,
      collectFacts,
      now,
    });

    expect(fetchManifestText).toHaveBeenCalledWith("owner", "repo");
    const plots = lines.filter((l) => l.type === "plot");
    expect(plots).toHaveLength(1);
    if (plots[0]?.type === "plot") {
      expect(plots[0].facts.name).toBe("left-pad");
    }
  });

  it("rejects when the repo package.json cannot be read", async () => {
    const fetchManifestText = vi.fn(
      async (): Promise<Known<string>> => ({ known: false, why: "HTTP 404 from api.github.com" }),
    );
    const collectFacts = vi.fn();
    await expect(
      collect("https://github.com/owner/repo", { fetchManifestText, collectFacts, now }),
    ).rejects.toBeInstanceOf(ScanInputError);
    expect(collectFacts).not.toHaveBeenCalled();
  });
});
