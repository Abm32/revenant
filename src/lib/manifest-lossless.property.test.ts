// Feature: revenant-core, Property 7: manifest parsing loses nothing
// Validates Requirements 1.1, 1.5, 1.6: for any manifest, the number of parsed
// dependencies, plus skipped entries, plus entries dropped by the 200-limit
// truncation, equals the total number of entries in `dependencies` and
// `devDependencies`. No entry is silently lost or duplicated.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_DEPENDENCIES, parseInput } from "./manifest";

/** Package-name-shaped strings (unscoped and scoped). Kept distinct within a
 *  map by fast-check's object-key uniqueness. */
const nameArb = fc.oneof(
  fc.stringMatching(/^[a-z][a-z0-9-]{0,20}$/),
  fc.stringMatching(/^@[a-z][a-z0-9-]{0,8}\/[a-z][a-z0-9-]{0,8}$/),
);

/** A mix of real registry ranges and non-registry specs, so both the parsed
 *  and skipped buckets are exercised (see testing.md: cover the real input
 *  space). */
const rangeArb = fc.oneof(
  fc.constantFrom("^1.0.0", "~2.3.4", "1.x", "*", ">=3.0.0", "1.2.3", "1.2.3 - 2.3.4"),
  fc.constantFrom(
    "git+https://github.com/a/b.git",
    "file:../local",
    "workspace:*",
    "npm:other@^1.0.0",
    "latest",
    "",
  ),
);

/** A dependency map: an object whose keys are names and values are ranges.
 *  maxKeys is set above MAX_DEPENDENCIES so truncation is sometimes triggered. */
function depMapArb() {
  return fc.dictionary(nameArb, rangeArb, { maxKeys: 260 });
}

const manifestArb = fc.record({
  dependencies: fc.option(depMapArb(), { nil: undefined }),
  devDependencies: fc.option(depMapArb(), { nil: undefined }),
});

/** Count entries the parser should see: both maps flattened. A name present in
 *  both maps is counted once per map, matching the parser which iterates each
 *  map independently. */
function totalEntries(m: {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}): number {
  const d = m.dependencies ? Object.keys(m.dependencies).length : 0;
  const dev = m.devDependencies ? Object.keys(m.devDependencies).length : 0;
  return d + dev;
}

describe("Property 7: manifest parsing loses nothing", () => {
  it("parsed + skipped + truncated = total entries", () => {
    fc.assert(
      fc.property(manifestArb, (m) => {
        const total = totalEntries(m);
        const result = parseInput(JSON.stringify(m));

        expect(result.kind).toBe("manifest");
        if (result.kind !== "manifest") return;

        const kept = result.deps.length + result.skipped.length;
        // Entries dropped by the 200-cap are not listed anywhere; they are
        // accounted for by `kept` being MAX when truncated.
        const droppedByCap = result.truncated ? total - kept : 0;

        expect(kept + droppedByCap).toBe(total);
        // When truncated, exactly MAX_DEPENDENCIES entries are retained.
        if (result.truncated) {
          expect(kept).toBe(MAX_DEPENDENCIES);
        } else {
          expect(kept).toBe(total);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("never produces more than MAX_DEPENDENCIES retained entries", () => {
    fc.assert(
      fc.property(manifestArb, (m) => {
        const result = parseInput(JSON.stringify(m));
        if (result.kind !== "manifest") return;
        expect(result.deps.length + result.skipped.length).toBeLessThanOrEqual(
          MAX_DEPENDENCIES,
        );
      }),
      { numRuns: 200 },
    );
  });
});
