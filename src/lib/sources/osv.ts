// OSV.dev advisory source for Revenant.
// Contract: see .kiro/specs/revenant-core/design.md (`src/lib/sources/`) and
// Requirement 2.2 in .kiro/specs/revenant-core/requirements.md.
//
// Collects the open advisories for a resolved package version. Field names
// verified against live api.osv.dev responses:
//   POST /v1/querybatch -> { results: [ { vulns?: [ { id, modified } ] } ] }
//       (the batch response carries only id + modified per vuln)
//   GET  /v1/vulns/<id> -> { id, summary, severity: [ { type, score } ],
//                            database_specific: { severity: "MODERATE" } }
// We therefore query the batch for the id list, then fetch each vuln's detail
// to fill the summary and severity of an `Advisory` (see types.ts).
//
// Pure parsers (`parseQuerybatch`, `parseVulnDetail`) are fixture-tested;
// `fetchAdvisories` composes them over the network.

import type { Advisory, Known } from "../types";
import { fetchJson, unknown } from "./fetch-json";

const OSV_QUERYBATCH = "https://api.osv.dev/v1/querybatch";
const OSV_VULN = "https://api.osv.dev/v1/vulns";

/** Shape of the querybatch response (only the fields we read). */
export interface QuerybatchResponse {
  results?: Array<{ vulns?: Array<{ id?: string }> }>;
}

/** Shape of a single vuln detail (only the fields we read). */
export interface VulnDetail {
  id?: string;
  summary?: string;
  severity?: Array<{ type?: string; score?: string }>;
  database_specific?: { severity?: string };
}

/** Request body for a single-package, single-version querybatch query. */
export function querybatchBody(name: string, version: string): string {
  return JSON.stringify({
    queries: [{ package: { ecosystem: "npm", name }, version }],
  });
}

/** Detail URL for one advisory id. */
export function vulnUrl(id: string): string {
  return `${OSV_VULN}/${encodeURIComponent(id)}`;
}

/**
 * Pure parse of the querybatch response: the advisory ids for the single query
 * we sent. An empty `results[0]` (no `vulns`) means no open advisories — a
 * known empty list, not unknown.
 */
export function parseQuerybatch(body: QuerybatchResponse): Known<string[]> {
  const results = body.results;
  if (!Array.isArray(results)) {
    return unknown("querybatch response had no results array");
  }
  const first = results[0];
  const vulns = first?.vulns;
  if (!Array.isArray(vulns)) {
    // No vulns key => OSV knows of no advisories for this version.
    return { known: true, value: [] };
  }
  const ids = vulns
    .map((v) => v.id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  return { known: true, value: ids };
}

/** Pure parse of a vuln detail into an `Advisory`. Severity prefers the
 *  human-readable `database_specific.severity` (e.g. "MODERATE"), falling back
 *  to the first CVSS score string, then null. */
export function parseVulnDetail(detail: VulnDetail, fallbackId: string): Advisory {
  const id = typeof detail.id === "string" && detail.id ? detail.id : fallbackId;
  const summary =
    typeof detail.summary === "string" && detail.summary ? detail.summary : "";
  const severity = readSeverity(detail);
  return { id, summary, severity };
}

function readSeverity(detail: VulnDetail): string | null {
  const dbSeverity = detail.database_specific?.severity;
  if (typeof dbSeverity === "string" && dbSeverity.trim() !== "") {
    return dbSeverity;
  }
  const first = detail.severity?.[0]?.score;
  if (typeof first === "string" && first.trim() !== "") {
    return first;
  }
  return null;
}

/**
 * Fetch open advisories for `name@version`.
 *
 * Queries the batch endpoint for ids, then fetches each vuln's detail. If the
 * batch call fails, the whole fact is unknown (Requirement 2.3). If a single
 * detail call fails, that advisory degrades to an id-only entry rather than
 * failing the list, so a partial outage still yields a usable advisory count.
 */
export async function fetchAdvisories(
  name: string,
  version: string,
  timeoutMs?: number,
): Promise<Known<Advisory[]>> {
  const batch = await fetchJson<QuerybatchResponse>(OSV_QUERYBATCH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: querybatchBody(name, version),
    timeoutMs,
  });
  if (!batch.known) return batch;

  const ids = parseQuerybatch(batch.value);
  if (!ids.known) return ids;
  if (ids.value.length === 0) return { known: true, value: [] };

  const advisories = await Promise.all(
    ids.value.map(async (id) => {
      const detail = await fetchJson<VulnDetail>(vulnUrl(id), { timeoutMs });
      return detail.known
        ? parseVulnDetail(detail.value, id)
        : ({ id, summary: "", severity: null } satisfies Advisory);
    }),
  );
  return { known: true, value: advisories };
}
