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

/** The subset of a "Get repository content" document Revenant reads. Field
 *  names verified against the live api.github.com response documented at
 *  https://docs.github.com/en/rest/repos/contents (a file is returned as
 *  `{ type: "file", encoding: "base64", content: "<base64>" }`). */
export interface GitHubContent {
  type?: string;
  encoding?: string;
  content?: string;
}

/** Repo document URL for an `owner/repo`. */
export function githubRepoUrl(ref: RepoRef): string {
  return `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
}

/** "Get repository content" URL for `package.json` at the root of a repo. With
 *  no `ref` query parameter the endpoint serves the repository's default
 *  branch, which is exactly what Requirement 1.2 asks for. */
export function githubContentUrl(owner: string, repo: string, path: string): string {
  return (
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}` +
    `/contents/${path.split("/").map(encodeURIComponent).join("/")}`
  );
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

/**
 * Pure parse: decode the manifest text from a "Get repository content"
 * document. Unknown (never throws) when the document is not a base64-encoded
 * file, or when the decoded bytes are not valid UTF-8. Keeps the network and
 * the decoding separable so the decoding can be unit-tested without a request.
 */
export function parseContentText(doc: GitHubContent): Known<string> {
  if (doc.type !== "file") {
    return unknown(`expected a file but got ${doc.type ?? "no type"}`);
  }
  if (doc.encoding !== "base64" || typeof doc.content !== "string") {
    return unknown(`unexpected content encoding ${doc.encoding ?? "none"}`);
  }
  try {
    // GitHub wraps base64 content at 76 columns with "\n"; Buffer ignores
    // whitespace, so no pre-stripping is needed.
    const text = Buffer.from(doc.content, "base64").toString("utf8");
    return { known: true, value: text };
  } catch {
    return unknown("could not decode base64 content");
  }
}

/**
 * Fetch `package.json` from the root of a repository's default branch and
 * return its text (Requirement 1.2). Degrades to unknown on any failure — a
 * missing repo, a missing file, or a decode error — so the scan route can
 * answer with a clear message instead of throwing.
 */
export async function fetchManifestText(
  owner: string,
  repo: string,
  options: { timeoutMs?: number; token?: string; path?: string } = {},
): Promise<Known<string>> {
  const token = options.token ?? process.env.GITHUB_TOKEN;
  const path = options.path ?? "package.json";
  const doc = await fetchJson<GitHubContent>(githubContentUrl(owner, repo, path), {
    timeoutMs: options.timeoutMs,
    headers: githubHeaders(token),
  });
  return doc.known ? parseContentText(doc.value) : doc;
}
