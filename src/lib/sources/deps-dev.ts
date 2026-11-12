// deps.dev source for Revenant.
// Contract: see .kiro/specs/revenant-core/design.md (`src/lib/sources/`) and
// Requirement 2.2 in .kiro/specs/revenant-core/requirements.md.
//
// deps.dev provides the source repository link for a package version, which
// `github.ts` then uses to read the archived flag. Field names verified
// against a live api.deps.dev v3 response
// (see __fixtures__/deps-dev-request.json): the version document has a `links`
// array of `{ label, url }`, and `label: "SOURCE_REPO"` carries the repo URL
// (e.g. "git+https://github.com/request/request.git").

import type { Known, RepoRef } from "../types";
import { fetchJson, unknown } from "./fetch-json";

/** The subset of a deps.dev version document Revenant reads. */
export interface DepsDevVersion {
  links?: Array<{ label?: string; url?: string }>;
}

/** Version document URL for an npm package version. */
export function depsDevUrl(name: string, version: string): string {
  return (
    "https://api.deps.dev/v3/systems/npm/packages/" +
    encodeURIComponent(name) +
    "/versions/" +
    encodeURIComponent(version)
  );
}

/**
 * Pure parse: find the GitHub source repository for the version.
 *
 * Prefers the `SOURCE_REPO` link; if absent, falls back to the first GitHub
 * URL among the links. Unknown when no GitHub repository can be identified
 * (callers then leave the archived flag unknown — Requirement 2.3).
 */
export function parseRepo(doc: DepsDevVersion): Known<RepoRef> {
  const links = doc.links;
  if (!Array.isArray(links) || links.length === 0) {
    return unknown("deps.dev version document had no links");
  }

  const ordered = [
    ...links.filter((l) => l.label === "SOURCE_REPO"),
    ...links.filter((l) => l.label !== "SOURCE_REPO"),
  ];
  for (const link of ordered) {
    const ref = toGitHubRef(link.url);
    if (ref) return { known: true, value: ref };
  }
  return unknown("deps.dev listed no GitHub source repository");
}

/** Extract `{ owner, repo }` from any GitHub URL form deps.dev may return
 *  (https, git+https, trailing `.git`, extra path), or null. */
export function toGitHubRef(raw: string | undefined): RepoRef | null {
  if (typeof raw !== "string" || raw === "") return null;
  // Strip a leading VCS scheme prefix like "git+".
  const cleaned = raw.replace(/^git\+/i, "");
  let url: URL;
  try {
    url = new URL(cleaned);
  } catch {
    return null;
  }
  if (!/(^|\.)github\.com$/i.test(url.hostname)) return null;
  const segments = url.pathname.split("/").filter((s) => s.length > 0);
  if (segments.length < 2) return null;
  const owner = segments[0]!;
  let repo = segments[1]!;
  if (repo.endsWith(".git")) repo = repo.slice(0, -4);
  if (owner === "" || repo === "") return null;
  return { owner, repo };
}

/** Fetch the deps.dev version document and extract the GitHub repo ref. */
export async function fetchRepoRef(
  name: string,
  version: string,
  timeoutMs?: number,
): Promise<Known<RepoRef>> {
  const doc = await fetchJson<DepsDevVersion>(depsDevUrl(name, version), { timeoutMs });
  return doc.known ? parseRepo(doc.value) : doc;
}
