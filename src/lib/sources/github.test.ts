// Fixture tests for the GitHub source (task 5.5).
// Fixtures recorded once from api.github.com: request/request (not archived)
// and babel/babylon (archived). No network. Requirement 2.2.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type GitHubContent,
  type GitHubRepo,
  githubContentUrl,
  githubHeaders,
  githubRepoUrl,
  parseArchived,
  parseContentText,
} from "./github";

function fixture(name: string): GitHubRepo {
  return JSON.parse(
    readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8"),
  ) as GitHubRepo;
}

function contentFixture(name: string): GitHubContent {
  return JSON.parse(
    readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8"),
  ) as GitHubContent;
}

const live = fixture("github-request.json");
const archived = fixture("github-babylon-archived.json");

describe("parseArchived (Requirement 2.2)", () => {
  it("reads archived=false from a live repository", () => {
    expect(parseArchived(live)).toEqual({ known: true, value: false });
  });

  it("reads archived=true from an archived repository", () => {
    expect(parseArchived(archived)).toEqual({ known: true, value: true });
  });

  it("returns unknown when the flag is absent", () => {
    expect(parseArchived({}).known).toBe(false);
  });
});

describe("githubRepoUrl", () => {
  it("builds the repo document URL", () => {
    expect(githubRepoUrl({ owner: "request", repo: "request" })).toBe(
      "https://api.github.com/repos/request/request",
    );
  });
});

describe("githubContentUrl", () => {
  it("builds the contents URL for package.json (default branch, no ref)", () => {
    expect(githubContentUrl("sindresorhus", "p-map", "package.json")).toBe(
      "https://api.github.com/repos/sindresorhus/p-map/contents/package.json",
    );
  });

  it("encodes owner and repo but preserves path separators", () => {
    expect(githubContentUrl("my org", "my repo", "sub/dir/package.json")).toBe(
      "https://api.github.com/repos/my%20org/my%20repo/contents/sub/dir/package.json",
    );
  });
});

describe("parseContentText (Requirement 1.2)", () => {
  it("decodes a base64 file into its text", () => {
    const doc = contentFixture("github-contents-package-json.json");
    const result = parseContentText(doc);
    expect(result.known).toBe(true);
    if (result.known) {
      const obj = JSON.parse(result.value) as { dependencies: Record<string, string> };
      expect(obj.dependencies.lodash).toBe("^4.17.0");
    }
  });

  it("is unknown when the document is a directory, not a file", () => {
    expect(parseContentText({ type: "dir" }).known).toBe(false);
  });

  it("is unknown when the encoding is not base64 (e.g. a >1MB file)", () => {
    expect(
      parseContentText({ type: "file", encoding: "none", content: "" }).known,
    ).toBe(false);
  });
});

describe("githubHeaders (Requirement 10.4)", () => {
  it("omits Authorization when no token is configured", () => {
    const headers = githubHeaders(undefined);
    expect(headers.Authorization).toBeUndefined();
    expect(headers.Accept).toMatch(/github/);
  });

  it("attaches a Bearer token to the outgoing request only", () => {
    const headers = githubHeaders("secret-token");
    expect(headers.Authorization).toBe("Bearer secret-token");
  });
});
