// Data-source aggregator for Revenant.
// Contract: see .kiro/specs/revenant-core/design.md (`src/lib/sources/`) and
// Requirements 2.3, 2.5 in .kiro/specs/revenant-core/requirements.md.
//
// `collectFacts(dep)` gathers the full `DependencyFacts` for one dependency by
// calling the per-source modules. Sources never throw: each returns `Known`,
// so a single failing source degrades its own fact to "unknown" while the
// others still resolve (Requirement 2.3). An in-memory `Map` keyed by
// `name@resolvedVersion` with a one-hour expiry reuses earlier facts
// (Requirement 2.5).
//
// This is the only barrel file in the project (see
// .kiro/steering/structure.md).

import type { Advisory, Dep, DependencyFacts, Known, RepoRef } from "../types";
import { unknown } from "./fetch-json";
import { fetchRepoRef } from "./deps-dev";
import { fetchArchived } from "./github";
import { fetchWeeklyDownloads } from "./npm-downloads";
import { fetchRegistry } from "./npm-registry";
import { fetchAdvisories } from "./osv";

export { fetchJson, known, unknown, mapKnown } from "./fetch-json";
export { fetchManifestText } from "./github";
export { fetchAdvisoryRecords } from "./osv";

/** Cache time-to-live: one hour (Requirement 2.5). */
export const CACHE_TTL_MS = 60 * 60 * 1000;

/** The seams `collectFacts` calls. Real implementations hit the network; tests
 *  inject fakes so no test touches the network (see .kiro/steering/testing.md). */
export interface SourceClients {
  registry: typeof fetchRegistry;
  downloads: typeof fetchWeeklyDownloads;
  advisories: typeof fetchAdvisories;
  repoRef: typeof fetchRepoRef;
  archived: typeof fetchArchived;
}

const defaultClients: SourceClients = {
  registry: fetchRegistry,
  downloads: fetchWeeklyDownloads,
  advisories: fetchAdvisories,
  repoRef: fetchRepoRef,
  archived: fetchArchived,
};

interface CacheEntry {
  facts: DependencyFacts;
  expiresAt: number;
}

/** Module-level cache keyed by `name@resolvedVersion`. Exported only so tests
 *  can clear it between cases. */
export const factsCache = new Map<string, CacheEntry>();

/** Secondary index: `name@range` -> resolved version, so an identical repeated
 *  request reuses the cached facts without even resolving the range again
 *  (Requirement 2.5). It only ever points at a live `factsCache` entry; a
 *  stale pointer is treated as a miss. */
const rangeIndex = new Map<string, string>();

/** Drop expired entries and (optionally) clear everything. */
export function clearFactsCache(): void {
  factsCache.clear();
  rangeIndex.clear();
}

/**
 * Collect every dependency fact for one `Dep`.
 *
 * Order: the registry resolves the version first (everything version-specific
 * depends on it) while weekly downloads — which are package-level — run in
 * parallel. With the resolved version in hand, advisories and the source-repo
 * lookup run concurrently; the archived flag follows the repo lookup. Any
 * source that fails leaves its fact `unknown` (Requirement 2.3).
 *
 * @param dep         the package name and version range to resolve.
 * @param now         current time, injected for the cache (no hidden clock).
 * @param clientsIn   source seams; defaults to the real network clients.
 */
export async function collectFacts(
  dep: Dep,
  now: Date = new Date(),
  clientsIn: Partial<SourceClients> = {},
): Promise<DependencyFacts> {
  const clients: SourceClients = { ...defaultClients, ...clientsIn };
  const nowMs = now.getTime();

  // Fast path: an identical `name@range` request resolved within the TTL reuses
  // the cached facts without any source call (Requirement 2.5).
  const rangeKey = `${dep.name}@${dep.range}`;
  const hintedVersion = rangeIndex.get(rangeKey);
  if (hintedVersion !== undefined) {
    const hit = liveEntry(`${dep.name}@${hintedVersion}`, nowMs);
    if (hit) return hit.facts;
  }

  // Registry (version resolution) and package-level downloads run together.
  const [registry, downloads] = await Promise.all([
    clients.registry(dep.name, dep.range),
    clients.downloads(dep.name),
  ]);

  // Without a resolved version we cannot query version-specific sources or key
  // the cache. Return a facts record that is honest about what is unknown
  // rather than inventing a version (Requirement 2.3).
  if (!registry.known) {
    return unresolvedFacts(dep, registry, downloads);
  }

  const reg = registry.value;
  const cacheKey = `${dep.name}@${reg.resolvedVersion}`;

  // Reuse within the one-hour window: another range may have already resolved
  // to this same version (the cache is keyed by version per design.md).
  const cached = liveEntry(cacheKey, nowMs);
  if (cached) {
    rangeIndex.set(rangeKey, reg.resolvedVersion);
    return cached.facts;
  }

  // Version-specific sources: advisories and the source-repo link in parallel.
  const [advisories, repoRef] = await Promise.all([
    clients.advisories(dep.name, reg.resolvedVersion),
    clients.repoRef(dep.name, reg.resolvedVersion),
  ]);

  // Archived flag depends on having a repo ref.
  const repoArchived = await resolveArchived(repoRef, clients);

  const facts: DependencyFacts = {
    name: dep.name,
    range: dep.range,
    resolvedVersion: reg.resolvedVersion,
    resolvedPublishedAt: { known: true, value: reg.resolvedPublishedAt },
    latestPublishedAt: { known: true, value: reg.latestPublishedAt },
    deprecated: { known: true, value: reg.deprecated },
    repoArchived,
    advisories,
    license: { known: true, value: reg.license },
    weeklyDownloads: downloads,
    tarballUrl: reg.tarballUrl,
    integrity: reg.integrity,
  };

  factsCache.set(cacheKey, { facts, expiresAt: nowMs + CACHE_TTL_MS });
  rangeIndex.set(rangeKey, reg.resolvedVersion);
  return facts;
}

/** Return a cache entry only when it exists and has not expired; a stale entry
 *  is a miss and is evicted. */
function liveEntry(key: string, nowMs: number): CacheEntry | null {
  const entry = factsCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    factsCache.delete(key);
    return null;
  }
  return entry;
}

/** Resolve the archived flag: unknown when the repo link itself is unknown. */
async function resolveArchived(
  repoRef: Known<RepoRef>,
  clients: SourceClients,
): Promise<Known<boolean>> {
  if (!repoRef.known) {
    return unknown(`repository unknown: ${repoRef.why}`);
  }
  return clients.archived(repoRef.value);
}

/** Facts for a dependency whose registry lookup failed: the version is
 *  unresolved, so every version-specific fact is unknown. Downloads may still
 *  be known (they are package-level). Not cached (no stable version key). */
function unresolvedFacts(
  dep: Dep,
  registry: Extract<Known<unknown>, { known: false }>,
  downloads: Known<number>,
): DependencyFacts {
  const why = registry.why;
  const u = <T>(): Known<T> => unknown<T>(`registry unresolved: ${why}`);
  return {
    name: dep.name,
    range: dep.range,
    resolvedVersion: "",
    resolvedPublishedAt: u<string>(),
    latestPublishedAt: u<string>(),
    deprecated: u<string | null>(),
    repoArchived: u<boolean>(),
    advisories: u<Advisory[]>(),
    license: u<string | null>(),
    weeklyDownloads: downloads,
    tarballUrl: "",
    integrity: "",
  };
}
