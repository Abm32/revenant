// Shared fast-check arbitraries for Revenant property tests.
// See .kiro/steering/testing.md: generators must cover the real input space,
// including empty lists, missing optional fields, and dates on either side of
// every threshold.
//
// This module exports a `DependencyFacts` arbitrary used by the verdict
// property tests (tasks 2.4-2.8, Property 1-5). Requirement 3.7 requires the
// verdict to depend only on the facts and the scan time, so the generated
// facts must exercise every `Known`/unknown combination and dates clustered
// around the DYING_DAYS and DORMANT_DAYS thresholds.

import fc from "fast-check";
import type { Advisory, DependencyFacts, Known } from "../types";
import { DORMANT_DAYS, DYING_DAYS } from "../verdict";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** A fixed reference time so generated dates are reproducible. Tests that need
 *  a scan time generate their own `now`; this only anchors the age offsets. */
export const EPOCH = Date.parse("2020-01-01T00:00:00.000Z");

/** Wrap an arbitrary as a `Known<T>`, sometimes producing the unknown variant.
 *  Ensures both branches appear for every optional fact. */
export function knownArb<T>(value: fc.Arbitrary<T>): fc.Arbitrary<Known<T>> {
  return fc.oneof(
    value.map((v) => ({ known: true as const, value: v })),
    fc
      .string({ minLength: 1, maxLength: 20 })
      .map((why) => ({ known: false as const, why })),
  );
}

/** ISO date strings landing on either side of both thresholds, plus a few far
 *  extremes, so boundary behaviour is covered (see testing.md). */
export function isoDateArb(now: number = EPOCH): fc.Arbitrary<string> {
  const boundaries = [
    0,
    1,
    DYING_DAYS - 1,
    DYING_DAYS,
    DYING_DAYS + 1,
    DORMANT_DAYS - 1,
    DORMANT_DAYS,
    DORMANT_DAYS + 1,
    4000,
  ];
  return fc.oneof(
    fc.constantFrom(...boundaries).map((d) => new Date(now - d * MS_PER_DAY).toISOString()),
    fc
      .integer({ min: 0, max: 5000 })
      .map((d) => new Date(now - d * MS_PER_DAY).toISOString()),
  );
}

const advisoryArb: fc.Arbitrary<Advisory> = fc.record({
  id: fc.string({ minLength: 1, maxLength: 12 }),
  summary: fc.string({ maxLength: 40 }),
  severity: fc.option(fc.constantFrom("low", "moderate", "high", "critical"), {
    nil: null,
  }),
});

/** Full `DependencyFacts` arbitrary. Every `Known` field independently chooses
 *  known/unknown; advisory lists include the empty list; dates cluster on the
 *  thresholds. */
export function dependencyFactsArb(now: number = EPOCH): fc.Arbitrary<DependencyFacts> {
  return fc.record({
    name: fc.string({ minLength: 1, maxLength: 24 }),
    range: fc.constantFrom("^1.0.0", "~2.3.4", "1.x", "*", ">=3.0.0"),
    resolvedVersion: fc.constantFrom("1.0.0", "2.3.4", "3.1.0", "0.0.1"),
    resolvedPublishedAt: knownArb(isoDateArb(now)),
    latestPublishedAt: knownArb(isoDateArb(now)),
    deprecated: knownArb(fc.option(fc.string({ maxLength: 40 }), { nil: null })),
    repoArchived: knownArb(fc.boolean()),
    advisories: knownArb(fc.array(advisoryArb, { maxLength: 4 })),
    license: knownArb(fc.option(fc.constantFrom("MIT", "ISC", "GPL-3.0"), { nil: null })),
    weeklyDownloads: knownArb(fc.nat({ max: 10_000_000 })),
    tarballUrl: fc.webUrl(),
    integrity: fc
      .string({ minLength: 8, maxLength: 16, unit: fc.constantFrom(..."0123456789abcdef") })
      .map((h) => `sha512-${h}`),
  });
}
