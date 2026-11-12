// npm downloads source for Revenant.
// Contract: see .kiro/specs/revenant-core/design.md (`src/lib/sources/`) and
// Requirement 2.2 in .kiro/specs/revenant-core/requirements.md.
//
// Collects the weekly download count for a package. Field names verified
// against a live api.npmjs.org response
// (see __fixtures__/npm-downloads-request.json):
//   { "downloads": <number>, "start": "...", "end": "...", "package": "..." }
//
// Downloads are reported per package, not per version, so the resolved version
// is not part of the URL.

import type { Known } from "../types";
import { fetchJson, unknown } from "./fetch-json";

/** The subset of the downloads-point response Revenant reads. */
export interface DownloadsResponse {
  downloads?: number;
  package?: string;
}

/** Last-week downloads-point URL for a package name. */
export function downloadsUrl(name: string): string {
  // The downloads API accepts scoped names with the slash percent-encoded.
  return `https://api.npmjs.org/downloads/point/last-week/${name.replace("/", "%2F")}`;
}

/**
 * Pure parse: pull the weekly download count out of the response.
 * Unknown (never throws) when the field is missing or not a number.
 */
export function parseDownloads(body: DownloadsResponse): Known<number> {
  const n = body.downloads;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) {
    return unknown("downloads response had no numeric count");
  }
  return { known: true, value: n };
}

/** Fetch and parse weekly downloads; degrades to unknown on any failure. */
export async function fetchWeeklyDownloads(
  name: string,
  timeoutMs?: number,
): Promise<Known<number>> {
  const body = await fetchJson<DownloadsResponse>(downloadsUrl(name), { timeoutMs });
  return body.known ? parseDownloads(body.value) : body;
}
