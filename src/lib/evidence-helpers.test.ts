// Tests for the copy-paste fix and line-diff helpers (task 16.4).

import { describe, expect, it } from "vitest";
import { overridesSnippet, resurrectCommand } from "./presentation";
import { npmPackageUrl } from "./presentation";
import { diffLines, diffStat } from "./diff-lines";

describe("overridesSnippet", () => {
  it("returns a snippet only when the risen build is published", () => {
    const r = overridesSnippet({
      corpse: { name: "querystringify", version: "0.0.4" },
      risen: { publishedAs: "@revenant/querystringify" },
    });
    expect(r.published).toBe(true);
    if (r.published) {
      expect(r.snippet).toContain('"querystringify"');
      expect(r.snippet).toContain("npm:@revenant/querystringify@latest");
      expect(() => JSON.parse(r.snippet)).not.toThrow();
    }
  });

  it("refuses to invent a package when nothing is published", () => {
    const r = overridesSnippet({
      corpse: { name: "querystringify", version: "0.0.4" },
      risen: { publishedAs: null },
    });
    expect(r.published).toBe(false);
    if (!r.published) expect(r.reason).toMatch(/not published yet/);
  });

  it("pins the version when publishedAs already carries one", () => {
    // publish-risen writes `<scope>/<basename>@<version>` (Requirement 16.9),
    // which the snippet must use verbatim rather than appending @latest.
    const r = overridesSnippet({
      corpse: { name: "querystringify", version: "0.0.4" },
      risen: { publishedAs: "@abhimanyurb/querystringify@0.0.4" },
    });
    expect(r.published).toBe(true);
    if (r.published) {
      expect(r.snippet).toContain("npm:@abhimanyurb/querystringify@0.0.4");
      expect(r.snippet).not.toContain("@latest");
      expect(() => JSON.parse(r.snippet)).not.toThrow();
    }
  });
});

describe("resurrectCommand", () => {
  it("names the exact local worker command for the scanned version", () => {
    expect(resurrectCommand("flatten", "1.0.3")).toBe(
      "npm run resurrect -- flatten@1.0.3",
    );
  });
});

describe("npmPackageUrl", () => {
  it("is null when nothing is published", () => {
    expect(npmPackageUrl(null)).toBeNull();
  });
  it("strips a trailing version but keeps the scope", () => {
    expect(npmPackageUrl("@abhimanyurb/querystringify@0.0.4")).toBe(
      "https://www.npmjs.com/package/@abhimanyurb/querystringify",
    );
  });
  it("handles a name without a version", () => {
    expect(npmPackageUrl("@me/flatten")).toBe(
      "https://www.npmjs.com/package/@me/flatten",
    );
  });
});

describe("diffLines", () => {
  it("marks unchanged lines as context", () => {
    const rows = diffLines("a\nb\nc", "a\nb\nc");
    expect(rows.every((r) => r.kind === "ctx")).toBe(true);
    expect(rows).toHaveLength(3);
  });

  it("reports an added line", () => {
    const rows = diffLines("a\nc", "a\nb\nc");
    expect(rows.map((r) => r.kind)).toEqual(["ctx", "add", "ctx"]);
    expect(diffStat(rows)).toEqual({ added: 1, removed: 0 });
  });

  it("reports a removed line", () => {
    const rows = diffLines("a\nb\nc", "a\nc");
    expect(rows.map((r) => r.kind)).toEqual(["ctx", "del", "ctx"]);
    expect(diffStat(rows)).toEqual({ added: 0, removed: 1 });
  });

  it("reports a replacement as a delete plus an add", () => {
    const rows = diffLines("a\nX\nc", "a\nY\nc");
    const stat = diffStat(rows);
    expect(stat).toEqual({ added: 1, removed: 1 });
    // Line numbers are side-specific.
    const del = rows.find((r) => r.kind === "del")!;
    const add = rows.find((r) => r.kind === "add")!;
    expect(del.risenLine).toBeNull();
    expect(add.corpseLine).toBeNull();
  });

  it("handles an empty corpse (all additions)", () => {
    const rows = diffLines("", "a\nb");
    expect(diffStat(rows)).toEqual({ added: 2, removed: 0 });
  });
});
