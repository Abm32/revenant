// Fixture tests for the deps.dev source (task 5.5).
// Fixture recorded once from api.deps.dev v3 for request@2.88.2. No network.
// Requirement 2.2.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type DepsDevVersion,
  depsDevUrl,
  parseRepo,
  toGitHubRef,
} from "./deps-dev";

const doc = JSON.parse(
  readFileSync(
    new URL("./__fixtures__/deps-dev-request.json", import.meta.url),
    "utf8",
  ),
) as DepsDevVersion;

describe("parseRepo (Requirement 2.2)", () => {
  it("extracts the GitHub source repo from a real version document", () => {
    const result = parseRepo(doc);
    expect(result.known).toBe(true);
    if (!result.known) return;
    expect(result.value).toEqual({ owner: "request", repo: "request" });
  });

  it("prefers the SOURCE_REPO link over other github links", () => {
    const result = parseRepo({
      links: [
        { label: "ISSUE_TRACKER", url: "https://github.com/other/tracker" },
        { label: "SOURCE_REPO", url: "git+https://github.com/real/source.git" },
      ],
    });
    if (!result.known) return;
    expect(result.value).toEqual({ owner: "real", repo: "source" });
  });

  it("returns unknown when there are no github links", () => {
    expect(parseRepo({ links: [{ label: "HOMEPAGE", url: "https://x.dev" }] }).known).toBe(
      false,
    );
  });

  it("returns unknown when there are no links at all", () => {
    expect(parseRepo({}).known).toBe(false);
  });
});

describe("toGitHubRef", () => {
  it("handles git+https and trailing .git", () => {
    expect(toGitHubRef("git+https://github.com/a/b.git")).toEqual({
      owner: "a",
      repo: "b",
    });
  });
  it("handles a plain https url with extra path", () => {
    expect(toGitHubRef("https://github.com/a/b/tree/main")).toEqual({
      owner: "a",
      repo: "b",
    });
  });
  it("rejects non-github hosts and junk", () => {
    expect(toGitHubRef("https://gitlab.com/a/b")).toBeNull();
    expect(toGitHubRef("not a url")).toBeNull();
    expect(toGitHubRef(undefined)).toBeNull();
  });
});

describe("depsDevUrl", () => {
  it("builds the version document URL", () => {
    expect(depsDevUrl("request", "2.88.2")).toBe(
      "https://api.deps.dev/v3/systems/npm/packages/request/versions/2.88.2",
    );
  });
});
