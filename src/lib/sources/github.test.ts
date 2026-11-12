// Fixture tests for the GitHub source (task 5.5).
// Fixtures recorded once from api.github.com: request/request (not archived)
// and babel/babylon (archived). No network. Requirement 2.2.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type GitHubRepo,
  githubHeaders,
  githubRepoUrl,
  parseArchived,
} from "./github";

function fixture(name: string): GitHubRepo {
  return JSON.parse(
    readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8"),
  ) as GitHubRepo;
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
