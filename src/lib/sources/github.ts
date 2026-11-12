// GitHub repository source for Revenant.
// Contract: see .kiro/specs/revenant-core/design.md (`src/lib/sources/`) and
// Requirement 2.2 in .kiro/specs/revenant-core/requirements.md.
//
// Reads whether a source repository is archived. Field name verified against a
// live api.github.com response (see __fixtures__/github-*.json): the repo
// document has a boolean `archived` field.
//
// A server-side token (GITHUB_TOKEN, see .kiro/steering/tech.md) is sent as a
// Bearer credential when present to raise the rate limit. The token is never
// returned to the caller; it only appears in the outgoing request header
// (Requirement 10.4).

import type { Known, RepoRef } from "../types";
import { fetchJson, unknown } from "./fetch-json";

/** The subset of a repo document Revenant reads. */
export interface GitHubRepo {
  archived?: boolean;
  full_name?: string;
}

/** Repo document URL for an `owner/repo`. */
export function githubRepoUrl(ref: RepoRef): string {
  return `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
}

/**
 * Pure parse: read the archived flag.
 * Unknown (never throws) when the field is absent or not a boolean.
 */
export function parseArchived(doc: GitHubRepo): Known<boolean> {
  if (typeof doc.archived !== "boolean") {
    return unknown("GitHub repo document had no archived flag");
  }
  return { known: true, value: doc.archived };
}

/** Build request headers, adding a Bearer token only when one is configured.
 *  Exported so tests can assert the credential is attached without a network
 *  call and never leaks into results. */
export function githubHeaders(token: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token && token.trim() !== "") {
    headers["Authorization"] = `Bearer ${token.trim()}`;
  }
  return headers;
}

/**
 * Fetch the repository document and read its archived flag.
 *
 * The token defaults to `process.env.GITHUB_TOKEN`; callers in a pure/test
 * context may pass it explicitly. Degrades to unknown on any failure
 * (Requirement 2.3), so a private or missing repo never condemns a package.
 */
export async function fetchArchived(
  ref: RepoRef,
  options: { timeoutMs?: number; token?: string } = {},
): Promise<Known<boolean>> {
  const token = options.token ?? process.env.GITHUB_TOKEN;
  const doc = await fetchJson<GitHubRepo>(githubRepoUrl(ref), {
    timeoutMs: options.timeoutMs,
    headers: githubHeaders(token),
  });
  return doc.known ? parseArchived(doc.value) : doc;
}
