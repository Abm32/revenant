// Pure manifest / input parsing for Revenant.
// Contract: see .kiro/specs/revenant-core/design.md (`src/lib/manifest.ts`)
// and Requirement 1.1-1.6 in .kiro/specs/revenant-core/requirements.md.
//
// `parseInput(text)` turns the raw string a user pasted into one of three
// outcomes without touching the network:
//   - a GitHub repository reference to fetch a package.json from,
//   - a parsed manifest (dependencies + devDependencies) with the entries
//     that are not registry ranges listed as skipped, or
//   - `invalid`, naming what was expected (Requirement 1.3).
// It is a pure function of its single argument: no I/O, no clock
// (see .kiro/steering/testing.md, "What must be pure"). The scan route calls
// it before any data source so invalid input makes no external calls.

import semver from "semver";
import type { Dep, ParseResult, Skipped } from "./types";

/** At most this many dependencies are scanned per request; beyond it the scan
 *  is truncated and the caller states so (Requirement 1.6). */
export const MAX_DEPENDENCIES = 200;

/** Message returned for every `invalid` result, naming what was expected so
 *  the UI can show it verbatim (Requirement 1.3). */
export const EXPECTED_MESSAGE =
  "Expected package.json text (a JSON object with dependencies/devDependencies) " +
  "or a GitHub repository URL like https://github.com/<owner>/<repo>.";

/**
 * Parse submitted input into a manifest, a repository reference, or invalid.
 *
 * A GitHub repository URL is tried first (it is never valid JSON). Otherwise
 * the text must parse as a JSON object; its `dependencies` and
 * `devDependencies` maps are flattened into `Dep` entries. Entries whose range
 * is not a registry range per `semver.validRange` (git URLs, file paths,
 * workspace/npm-alias protocols, dist-tags) are returned as `skipped`
 * (Requirement 1.5). The combined list is capped at `MAX_DEPENDENCIES`, with
 * `truncated` set when the cap dropped entries (Requirement 1.6).
 *
 * @param text raw user input (repo URL or package.json text).
 */
export function parseInput(text: string): ParseResult {
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (trimmed === "") {
    return { kind: "invalid", expected: EXPECTED_MESSAGE };
  }

  // A GitHub repo URL takes precedence: it is not valid JSON, so trying it
  // first avoids a misleading JSON parse error.
  const repo = parseGitHubUrl(trimmed);
  if (repo) {
    return repo;
  }

  const obj = parseJsonObject(trimmed);
  if (!obj) {
    return { kind: "invalid", expected: EXPECTED_MESSAGE };
  }

  return buildManifest(obj);
}

/** Recognize `https://github.com/<owner>/<repo>` (optionally with `.git`, a
 *  trailing slash, or extra path segments). Returns a repo result or null.
 *  Only https github.com hosts are accepted in v1. */
function parseGitHubUrl(text: string): Extract<ParseResult, { kind: "repo" }> | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return null;
  }
  if (url.hostname !== "github.com" && url.hostname !== "www.github.com") {
    return null;
  }

  const segments = url.pathname.split("/").filter((s) => s.length > 0);
  if (segments.length < 2) {
    return null;
  }

  const owner = segments[0]!;
  let repo = segments[1]!;
  if (repo.endsWith(".git")) {
    repo = repo.slice(0, -".git".length);
  }
  if (owner === "" || repo === "") {
    return null;
  }

  return { kind: "repo", owner, repo };
}

/** Parse text as JSON and return it only when it is a non-array object. Any
 *  parse error or non-object value yields null (caller treats as invalid). */
function parseJsonObject(text: string): Record<string, unknown> | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** Flatten `dependencies` and `devDependencies` into deps + skipped, then
 *  apply the 200-entry cap. */
function buildManifest(obj: Record<string, unknown>): ParseResult {
  const deps: Dep[] = [];
  const skipped: Skipped[] = [];

  // Preserve source order: dependencies first, then devDependencies, each in
  // declaration order, so parsing is deterministic (Property 7).
  for (const field of ["dependencies", "devDependencies"] as const) {
    const map = obj[field];
    if (typeof map !== "object" || map === null || Array.isArray(map)) {
      continue;
    }
    for (const [name, raw] of Object.entries(map as Record<string, unknown>)) {
      classifyEntry(name, raw, deps, skipped);
    }
  }

  // Cap the combined list at MAX_DEPENDENCIES. Entries beyond the cap are
  // dropped and reported via `truncated` (Requirement 1.6). Skipped entries
  // count toward the cap so the total stays bounded.
  const total = deps.length + skipped.length;
  const truncated = total > MAX_DEPENDENCIES;
  if (truncated) {
    capCombined(deps, skipped, MAX_DEPENDENCIES);
  }

  return { kind: "manifest", deps, skipped, truncated };
}

/** Decide whether a single `name: range` entry is a scannable registry range
 *  or a skipped entry, and push it onto the right list. */
function classifyEntry(
  name: string,
  raw: unknown,
  deps: Dep[],
  skipped: Skipped[],
): void {
  if (typeof raw !== "string") {
    skipped.push({
      name,
      range: String(raw),
      reason: "range is not a string",
    });
    return;
  }

  const range = raw.trim();
  const reason = nonRegistryReason(range);
  if (reason) {
    skipped.push({ name, range, reason });
    return;
  }

  deps.push({ name, range });
}

/** Return a human reason when a range is NOT a scannable registry range, or
 *  null when it is. `semver.validRange` is the authority (design.md): git
 *  URLs, file paths, workspace/npm-alias protocols, and dist-tags such as
 *  `latest` are all rejected by it and so are skipped (Requirement 1.5). */
export function nonRegistryReason(range: string): string | null {
  if (range === "") {
    return "empty version range";
  }
  // `semver.validRange('')` is '*'; we already excluded empty above, so a null
  // here means a genuinely non-semver spec.
  if (semver.validRange(range) === null) {
    if (/^(git\+|git:|git@|https?:|ssh:)/i.test(range) || range.includes("github:")) {
      return "git URL, not a registry range";
    }
    if (/^(file:|link:|portal:)/i.test(range)) {
      return "file/link path, not a registry range";
    }
    if (/^(workspace:|catalog:)/i.test(range)) {
      return "workspace protocol, not a registry range";
    }
    if (/^npm:/i.test(range)) {
      return "npm alias, not a registry range";
    }
    return "not a registry version range";
  }
  return null;
}

/** Trim `deps` and `skipped` in place so their combined length is `max`,
 *  dropping from the end (deps are kept before skipped). */
function capCombined(deps: Dep[], skipped: Skipped[], max: number): void {
  if (deps.length >= max) {
    deps.length = max;
    skipped.length = 0;
    return;
  }
  const remaining = max - deps.length;
  skipped.length = Math.min(skipped.length, remaining);
}
