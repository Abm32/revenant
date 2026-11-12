// Example tests for `parseInput` (task 4.1).
// Covers: manifest text, GitHub repo URL, invalid input, skipped non-registry
// ranges, and the 200-dependency truncation limit.
// Requirements: 1.1, 1.3, 1.4, 1.5, 1.6.

import { describe, expect, it } from "vitest";
import {
  EXPECTED_MESSAGE,
  MAX_DEPENDENCIES,
  parseInput,
} from "./manifest";

describe("parseInput: manifests (Requirement 1.1)", () => {
  it("extracts dependencies and devDependencies as name+range", () => {
    const text = JSON.stringify({
      name: "demo",
      dependencies: { "left-pad": "^1.3.0", lodash: "4.17.21" },
      devDependencies: { vitest: "~2.1.0" },
    });
    const result = parseInput(text);
    expect(result.kind).toBe("manifest");
    if (result.kind !== "manifest") return;
    expect(result.deps).toEqual([
      { name: "left-pad", range: "^1.3.0" },
      { name: "lodash", range: "4.17.21" },
      { name: "vitest", range: "~2.1.0" },
    ]);
    expect(result.skipped).toEqual([]);
    expect(result.truncated).toBe(false);
  });

  it("accepts a range of valid registry ranges", () => {
    const text = JSON.stringify({
      dependencies: { a: "*", b: ">=3.0.0", c: "1.x", d: "1.2.3 - 2.3.4" },
    });
    const result = parseInput(text);
    expect(result.kind).toBe("manifest");
    if (result.kind !== "manifest") return;
    expect(result.deps.map((d) => d.name)).toEqual(["a", "b", "c", "d"]);
    expect(result.skipped).toEqual([]);
  });
});

describe("parseInput: empty manifest (Requirement 1.4)", () => {
  it("returns an empty graveyard, not an error, when there are no deps", () => {
    const result = parseInput(JSON.stringify({ name: "demo", version: "1.0.0" }));
    expect(result.kind).toBe("manifest");
    if (result.kind !== "manifest") return;
    expect(result.deps).toEqual([]);
    expect(result.skipped).toEqual([]);
    expect(result.truncated).toBe(false);
  });

  it("ignores a non-object dependencies field", () => {
    const result = parseInput(JSON.stringify({ dependencies: "nonsense" }));
    expect(result.kind).toBe("manifest");
    if (result.kind !== "manifest") return;
    expect(result.deps).toEqual([]);
  });
});

describe("parseInput: GitHub URL (Requirement 1.2)", () => {
  it("parses a plain repo URL", () => {
    expect(parseInput("https://github.com/sindresorhus/is")).toEqual({
      kind: "repo",
      owner: "sindresorhus",
      repo: "is",
    });
  });

  it("strips a trailing .git and extra path segments", () => {
    expect(parseInput("https://github.com/lodash/lodash.git")).toEqual({
      kind: "repo",
      owner: "lodash",
      repo: "lodash",
    });
    expect(parseInput("https://github.com/facebook/react/tree/main")).toEqual({
      kind: "repo",
      owner: "facebook",
      repo: "react",
    });
  });

  it("rejects non-github hosts", () => {
    expect(parseInput("https://gitlab.com/owner/repo").kind).toBe("invalid");
  });
});

describe("parseInput: invalid input (Requirement 1.3)", () => {
  it("rejects a non-JSON, non-URL string with the expected message", () => {
    const result = parseInput("this is not json or a url");
    expect(result).toEqual({ kind: "invalid", expected: EXPECTED_MESSAGE });
  });

  it("rejects a JSON array (not an object)", () => {
    expect(parseInput("[1,2,3]").kind).toBe("invalid");
  });

  it("rejects a JSON primitive", () => {
    expect(parseInput("42").kind).toBe("invalid");
    expect(parseInput('"hello"').kind).toBe("invalid");
  });

  it("rejects the empty string and whitespace", () => {
    expect(parseInput("").kind).toBe("invalid");
    expect(parseInput("   \n\t ").kind).toBe("invalid");
  });
});

describe("parseInput: skipped non-registry ranges (Requirement 1.5)", () => {
  it("skips git URLs, file paths, and workspace protocols with reasons", () => {
    const text = JSON.stringify({
      dependencies: {
        good: "^1.0.0",
        fromGit: "git+https://github.com/a/b.git",
        local: "file:../sibling",
        inWorkspace: "workspace:*",
        aliased: "npm:other@^2.0.0",
        tagged: "latest",
      },
    });
    const result = parseInput(text);
    expect(result.kind).toBe("manifest");
    if (result.kind !== "manifest") return;

    expect(result.deps).toEqual([{ name: "good", range: "^1.0.0" }]);
    const byName = Object.fromEntries(result.skipped.map((s) => [s.name, s]));
    expect(byName.fromGit?.reason).toMatch(/git/i);
    expect(byName.local?.reason).toMatch(/file|link/i);
    expect(byName.inWorkspace?.reason).toMatch(/workspace/i);
    expect(byName.aliased?.reason).toMatch(/alias/i);
    expect(byName.tagged?.reason).toMatch(/registry/i);
  });
});

describe("parseInput: truncation at 200 (Requirement 1.6)", () => {
  it("caps scannable deps at MAX_DEPENDENCIES and reports truncation", () => {
    const deps: Record<string, string> = {};
    for (let i = 0; i < MAX_DEPENDENCIES + 50; i++) {
      deps[`pkg-${i}`] = "^1.0.0";
    }
    const result = parseInput(JSON.stringify({ dependencies: deps }));
    expect(result.kind).toBe("manifest");
    if (result.kind !== "manifest") return;
    expect(result.deps.length + result.skipped.length).toBe(MAX_DEPENDENCIES);
    expect(result.truncated).toBe(true);
  });

  it("does not report truncation at exactly MAX_DEPENDENCIES", () => {
    const deps: Record<string, string> = {};
    for (let i = 0; i < MAX_DEPENDENCIES; i++) {
      deps[`pkg-${i}`] = "^1.0.0";
    }
    const result = parseInput(JSON.stringify({ dependencies: deps }));
    expect(result.kind).toBe("manifest");
    if (result.kind !== "manifest") return;
    expect(result.deps.length).toBe(MAX_DEPENDENCIES);
    expect(result.truncated).toBe(false);
  });
});
