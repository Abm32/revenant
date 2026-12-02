// npm registry source for Revenant.
// Contract: see .kiro/specs/revenant-core/design.md (`src/lib/sources/`) and
// Requirement 2.1 in .kiro/specs/revenant-core/requirements.md.
//
// Resolves the newest published version satisfying a range and collects: the
// resolved version's publish time, the package's most recent publish time, the
// `deprecated` message if any, the declared license, the tarball URL, and the
// tarball integrity hash. Field names were verified against a live
// registry.npmjs.org response (see __fixtures__/npm-registry-request.json).
//
// The network call goes through `fetchJson`; `parseRegistry` is a pure
// function of the registry document and the range so it can be fixture-tested
// without the network (see .kiro/steering/testing.md).

import semver from "semver";
import type { Known, RegistryFacts } from "../types";
import { fetchJson, unknown } from "./fetch-json";

/** The subset of a registry document Revenant reads. The real document has far
 *  more fields; we type only what we use (verified against a live response). */
export interface RegistryDocument {
  name?: string;
  "dist-tags"?: Record<string, string>;
  time?: Record<string, string>; // version -> ISO date, plus created/modified
  versions?: Record<string, RegistryVersion>;
}

interface RegistryVersion {
  version?: string;
  deprecated?: string; // present only when deprecated
  license?: unknown; // string, or legacy { type } object
  dist?: {
    tarball?: string;
    integrity?: string;
    shasum?: string;
  };
}

/** Where a `name@version` registry document lives. */
export function registryUrl(name: string): string {
  // Encode scoped names (`@scope/name`) correctly: the slash must survive.
  return `https://registry.npmjs.org/${name.replace("/", "%2F")}`;
}

/**
 * Pure parse: resolve `range` against the document and extract the facts.
 *
 * Returns the unknown variant (never throws) when the document is missing the
 * pieces we need or when no published version satisfies the range, so callers
 * degrade to "unknown" rather than to a wrong verdict (Requirement 2.3).
 */
export function parseRegistry(
  doc: RegistryDocument,
  range: string,
): Known<RegistryFacts> {
  const versions = doc.versions;
  const time = doc.time;
  if (!versions || !time) {
    return unknown("registry document missing versions/time");
  }

  const available = Object.keys(versions);
  if (available.length === 0) {
    return unknown("registry document lists no versions");
  }

  // Newest published version satisfying the range. `maxSatisfying` honours the
  // same semver semantics the installer would (Requirement 2.1).
  const resolvedVersion = semver.maxSatisfying(available, range, {
    includePrerelease: false,
  });
  if (resolvedVersion === null) {
    return unknown(`no published version satisfies range ${range}`);
  }

  const version = versions[resolvedVersion];
  if (!version) {
    return unknown(`resolved version ${resolvedVersion} absent from document`);
  }

  const tarballUrl = version.dist?.tarball;
  const integrity = version.dist?.integrity ?? version.dist?.shasum;
  if (!tarballUrl || !integrity) {
    return unknown(`resolved version ${resolvedVersion} missing tarball/integrity`);
  }

  const resolvedPublishedAt = time[resolvedVersion];
  if (!resolvedPublishedAt) {
    return unknown(`no publish time for version ${resolvedVersion}`);
  }

  const latestPublishedAt = latestPublishTime(doc);
  if (!latestPublishedAt) {
    return unknown("registry document has no usable publish times");
  }

  return {
    known: true,
    value: {
      resolvedVersion,
      resolvedPublishedAt,
      latestPublishedAt,
      deprecated: typeof version.deprecated === "string" ? version.deprecated : null,
      license: normalizeLicense(version.license),
      tarballUrl,
      integrity,
    },
  };
}

/** Most recent publish time across all versions: the newest per-version
 *  timestamp in `time`. The `created` and `modified` keys are not versions and
 *  are never read: npm bumps `modified` on metadata-only changes (deprecation
 *  edits, maintainer changes, registry backfills) that publish nothing.
 *  Returns null when no per-version timestamp parses.
 *  Requirement 12.7 in .kiro/specs/revenant-hardening/requirements.md. */
export function latestPublishTime(doc: RegistryDocument): string | null {
  let best: { iso: string; ms: number } | null = null;
  for (const [key, iso] of Object.entries(doc.time ?? {})) {
    if (key === "created" || key === "modified") continue;
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) continue;
    if (best === null || ms > best.ms) {
      best = { iso, ms };
    }
  }
  return best?.iso ?? null;
}

/** npm's `license` field is a string today but historically an object
 *  (`{ type, url }`) or an array. Reduce to a single SPDX-ish string or null;
 *  the license gate makes the final permissive decision. */
function normalizeLicense(license: unknown): string | null {
  if (typeof license === "string") {
    return license.trim() === "" ? null : license.trim();
  }
  if (license && typeof license === "object" && !Array.isArray(license)) {
    const type = (license as { type?: unknown }).type;
    if (typeof type === "string" && type.trim() !== "") return type.trim();
  }
  return null;
}

/**
 * Fetch the registry document for `name` and resolve `range`.
 * Degrades to unknown on any network/parse failure.
 */
export async function fetchRegistry(
  name: string,
  range: string,
  timeoutMs?: number,
): Promise<Known<RegistryFacts>> {
  const doc = await fetchJson<RegistryDocument>(registryUrl(name), { timeoutMs });
  return bindRegistry(doc, range);
}

/** Resolve the fetched document into facts; kept separate so the fetch and the
 *  pure parse compose without duplicating the unknown-passthrough. */
function bindRegistry(
  doc: Known<RegistryDocument>,
  range: string,
): Known<RegistryFacts> {
  if (!doc.known) return doc;
  return parseRegistry(doc.value, range);
}
