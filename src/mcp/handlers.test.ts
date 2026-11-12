// Example tests for the MCP tool handlers (task 13.1).
// Verifies, with injected fakes and no network or disk
// (see .kiro/steering/testing.md):
//   - revenant_verdict returns the verdict and reasons for a name+range (Req 9.1),
//   - revenant_scan reads a manifest path and returns the graveyard (Req 9.2),
//   - every failure path returns an error result rather than throwing (Req 9.3).

import { describe, expect, it, vi } from "vitest";
import type { Dep, DependencyFacts, ScanLine } from "@/lib/types";
import {
  runScanTool,
  runVerdictTool,
  type ScanToolData,
  type VerdictToolData,
} from "./handlers";

const now = new Date("2026-01-01T00:00:00.000Z");

/** Fully-known facts for a dependency; `verdict` runs against them. */
function facts(dep: Dep, over: Partial<DependencyFacts> = {}): DependencyFacts {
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
    ...over,
  };
}

describe("revenant_verdict (Requirement 9.1)", () => {
  it("returns the verdict and reasons for a name and range", async () => {
    const collectFacts = vi.fn(async (dep: Dep) =>
      facts(dep, { deprecated: { known: true, value: "no longer maintained" } }),
    );

    const result = await runVerdictTool(
      { name: "request", range: "^2.88.0" },
      { collectFacts, now },
    );

    expect(result.isError).toBeUndefined();
    expect(collectFacts).toHaveBeenCalledWith({ name: "request", range: "^2.88.0" }, now);
    const data = result.data as VerdictToolData;
    expect(data.verdict).toBe("dead");
    expect(data.resolvedVersion).toBe("1.0.0");
    expect(data.reasons.some((r) => r.fact === "deprecated")).toBe(true);
    expect(result.text).toContain("request@1.0.0");
    expect(result.text).toContain("dead");
  });

  it("normalizes an empty range to the wildcard", async () => {
    const collectFacts = vi.fn(async (dep: Dep) => facts(dep));
    await runVerdictTool({ name: "left-pad", range: "" }, { collectFacts, now });
    expect(collectFacts).toHaveBeenCalledWith({ name: "left-pad", range: "*" }, now);
  });

  it("rejects an empty name with an error result, not a throw (Req 9.3)", async () => {
    const collectFacts = vi.fn();
    const result = await runVerdictTool({ name: "  ", range: "1.0.0" }, { collectFacts });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("name");
    expect(collectFacts).not.toHaveBeenCalled();
  });

  it("turns an unexpected collector throw into an error result (Req 9.3)", async () => {
    const collectFacts = vi.fn(async () => {
      throw new Error("registry exploded");
    });
    const result = await runVerdictTool(
      { name: "boom", range: "1.0.0" },
      { collectFacts, now },
    );
    expect(result.isError).toBe(true);
    expect(result.text).toContain("registry exploded");
  });
});

describe("revenant_scan (Requirement 9.2)", () => {
  const manifest = JSON.stringify({ dependencies: { a: "^1.0.0", b: "^2.0.0" } });

  /** A fake scanStream that emits one plot per dep then a done line. */
  function fakeScanStream(deps: Dep[]) {
    return async function* (): AsyncGenerator<ScanLine> {
      for (const dep of deps) {
        yield {
          type: "plot",
          facts: facts(dep),
          verdict: { verdict: "alive", reasons: [] },
        };
      }
      yield { type: "done", skipped: [], truncated: false, scanned: deps.length };
    };
  }

  it("reads the manifest path and returns a plot per dependency", async () => {
    const readFile = vi.fn(async () => manifest);
    const scanStream = vi.fn(() =>
      fakeScanStream([
        { name: "a", range: "^1.0.0" },
        { name: "b", range: "^2.0.0" },
      ])(),
    );

    const result = await runScanTool(
      { path: "/proj/package.json" },
      { readFile, scanStream, now },
    );

    expect(result.isError).toBeUndefined();
    expect(readFile).toHaveBeenCalledWith("/proj/package.json");
    const data = result.data as ScanToolData;
    expect(data.plots).toHaveLength(2);
    expect(data.scanned).toBe(2);
    expect(data.path).toBe("/proj/package.json");
    expect(result.text).toContain("Scanned /proj/package.json");
  });

  it("returns an error result when the file cannot be read (Req 9.3)", async () => {
    const readFile = vi.fn(async () => {
      throw new Error("ENOENT: no such file");
    });
    const scanStream = vi.fn();
    const result = await runScanTool({ path: "/missing.json" }, { readFile, scanStream });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("ENOENT");
    expect(scanStream).not.toHaveBeenCalled();
  });

  it("returns an error result when the file is not a manifest (Req 9.3)", async () => {
    const readFile = vi.fn(async () => "not json at all");
    const scanStream = vi.fn();
    const result = await runScanTool({ path: "/bad.json" }, { readFile, scanStream });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("not a valid package.json");
    expect(scanStream).not.toHaveBeenCalled();
  });

  it("returns an error result when the path holds a repo URL, not a manifest", async () => {
    const readFile = vi.fn(async () => "https://github.com/owner/repo");
    const scanStream = vi.fn();
    const result = await runScanTool({ path: "/url.txt" }, { readFile, scanStream });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("GitHub URL");
    expect(scanStream).not.toHaveBeenCalled();
  });

  it("rejects an empty path with an error result (Req 9.3)", async () => {
    const result = await runScanTool({ path: "   " }, { readFile: vi.fn(), scanStream: vi.fn() });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("path");
  });
});
