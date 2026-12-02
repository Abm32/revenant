// Feature: revenant-hardening, Property 27: the latest publish time ignores
// time.modified and time.created (Requirement 12.7)

import fc from "fast-check";
import { describe, it, expect } from "vitest";
import { latestPublishTime } from "./npm-registry";

const dateArb = fc
  .date({ min: new Date("2010-01-01"), max: new Date("2030-01-01"), noInvalidDate: true })
  .map((d) => d.toISOString());

// Per-version timestamps, some unparseable. Keys are versions, so never
// "created" or "modified".
const versionTimesArb = fc.dictionary(
  fc.tuple(fc.nat(20), fc.nat(20), fc.nat(20)).map(([a, b, c]) => `${a}.${b}.${c}`),
  fc.oneof({ weight: 4, arbitrary: dateArb }, { weight: 1, arbitrary: fc.constant("garbage") }),
);

describe("Property 27: latest publish time ignores time.modified and time.created", () => {
  it("equals the max parseable per-version timestamp, whatever modified/created hold", () => {
    fc.assert(
      fc.property(
        versionTimesArb,
        fc.option(dateArb, { nil: undefined }),
        fc.option(dateArb, { nil: undefined }),
        (versionTimes, modified, created) => {
          const time: Record<string, string> = { ...versionTimes };
          if (modified !== undefined) time["modified"] = modified;
          if (created !== undefined) time["created"] = created;
          const parseable = Object.values(versionTimes).filter(
            (iso) => !Number.isNaN(Date.parse(iso)),
          );
          const result = latestPublishTime({ time });
          if (parseable.length === 0) {
            expect(result).toBeNull();
          } else {
            const max = Math.max(...parseable.map((iso) => Date.parse(iso)));
            expect(Date.parse(result as string)).toBe(max);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
