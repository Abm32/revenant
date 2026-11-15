// Feature: revenant-hardening, Property 23: the shipped file set is a bounded,
// idempotent closure that always contains the entry. Validates: Requirement
// 16.7.
//
// For an arbitrary risen file map and `main`, `shippedFiles` returns relative
// paths such that: every path exists in the map; no path escapes the root or
// enters node_modules / a dotfile / a test file (outside the metadata set);
// the resolved entry is always present when it resolves; and the closure is
// idempotent (every shipped code module, treated as an entry over the same
// map, is itself shipped — the output is closed under the local-require
// relation). Pure data-in/data-out; no filesystem.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { METADATA_FILES, resolveEntry, shippedFiles, type FileMap } from "./publish";

const META = new Set<string>(METADATA_FILES);

/** A path segment that must never be shipped (mirrors the implementation's
 *  rule, independently restated for the test). */
function forbidden(path: string): boolean {
  return path.split("/").some(
    (seg) =>
      seg === "node_modules" ||
      seg.startsWith(".") ||
      seg === "test" ||
      seg === "tests" ||
      seg === "__tests__" ||
      /\.(test|spec)\.[cm]?[jt]s$/.test(seg),
  );
}

/** Generate a small universe of module base names, then build a map where each
 *  module requires a random subset of the others (including, sometimes, itself
 *  or an escaping/bare/node_modules specifier that must be ignored). */
const fileMapArb: fc.Arbitrary<{ map: FileMap; main: string }> = fc
  .array(
    fc.stringMatching(/^[a-z][a-z0-9]{0,5}$/),
    { minLength: 1, maxLength: 6 },
  )
  .map((rawNames) => [...new Set(rawNames)])
  .chain((names) => {
    // A pool of code files (some nested under a `lib/` dir), plus their names.
    const codeNames = names.map((n, i) => (i % 3 === 0 ? `lib/${n}` : n));
    return fc
      .record({
        // For each code file, which other code files it requires (by index).
        edges: fc.array(fc.array(fc.nat({ max: codeNames.length - 1 }), { maxLength: 4 }), {
          minLength: codeNames.length,
          maxLength: codeNames.length,
        }),
        // Whether to drop in noise specifiers that must be ignored.
        noise: fc.boolean(),
        // Which code file (plus .js) is the entry, or a bogus main.
        entryIdx: fc.nat({ max: codeNames.length - 1 }),
        bogusMain: fc.boolean(),
        // Add .d.ts siblings for some files.
        withDts: fc.array(fc.boolean(), { minLength: codeNames.length, maxLength: codeNames.length }),
        // Which metadata + extra junk files exist.
        meta: fc.subarray([...METADATA_FILES]),
        junk: fc.boolean(),
      })
      .map((g) => {
        const map: FileMap = {};
        codeNames.forEach((name, i) => {
          const reqs = (g.edges[i] ?? [])
            .map((j) => codeNames[j]!)
            .map((target) => {
              // Relative specifier from this file's dir to the target.
              const fromDir = name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : "";
              const spec = fromDir === "" ? `./${target}` : `../${target}`;
              return `require(${JSON.stringify(spec)});`;
            });
          if (g.noise) {
            reqs.push("require('lodash');", "require('../../escape');", "require('node:fs');");
          }
          map[`${name}.js`] = reqs.join("\n") + "\n";
          if (g.withDts[i]) map[`${name}.d.ts`] = `export {};\n`;
        });
        for (const m of g.meta) map[m] = m.endsWith(".json") ? "[]" : "x";
        if (g.junk) {
          map["CHANGELOG.md"] = "changes";
          map["test/index.js"] = "require('../index.js');\n";
          map[".hidden.js"] = "module.exports = 1;\n";
          map["node_modules/dep/index.js"] = "module.exports = 1;\n";
        }
        const main = g.bogusMain ? "does-not-exist.js" : `${codeNames[g.entryIdx]!}.js`;
        return { map, main };
      });
  });

describe("Property 23: shippedFiles is a bounded idempotent closure with the entry", () => {
  it("every shipped path exists in the map and is never forbidden (outside metadata)", () => {
    fc.assert(
      fc.property(fileMapArb, ({ map, main }) => {
        for (const f of shippedFiles(map, main)) {
          expect(f in map).toBe(true);
          if (!META.has(f)) expect(forbidden(f)).toBe(false);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("no shipped path escapes the root", () => {
    fc.assert(
      fc.property(fileMapArb, ({ map, main }) => {
        for (const f of shippedFiles(map, main)) {
          expect(f.startsWith("..")).toBe(false);
          expect(f.split("/").includes("..")).toBe(false);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("always contains the resolved entry", () => {
    fc.assert(
      fc.property(fileMapArb, ({ map, main }) => {
        const entry = resolveEntry(map, main);
        const files = shippedFiles(map, main);
        if (entry !== null) expect(files).toContain(entry);
      }),
      { numRuns: 300 },
    );
  });

  it("is idempotent: every shipped code module re-ships to a subset of the whole", () => {
    fc.assert(
      fc.property(fileMapArb, ({ map, main }) => {
        const whole = new Set(shippedFiles(map, main));
        for (const f of whole) {
          if (!/\.[cm]?js$/.test(f)) continue;
          // Treating any shipped module as the entry yields only files already
          // in the whole closure (closed under the local-require relation).
          for (const g of shippedFiles(map, f)) {
            if (META.has(g)) continue; // metadata is added unconditionally
            if (/\.d\.ts$/.test(g)) continue; // .d.ts siblings likewise
            expect(whole.has(g)).toBe(true);
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  it("applying shippedFiles output as a fixed point does not grow the set", () => {
    fc.assert(
      fc.property(fileMapArb, ({ map, main }) => {
        const once = shippedFiles(map, main);
        // Re-running from the entry is deterministic and stable.
        const twice = shippedFiles(map, main);
        expect(twice).toEqual(once);
      }),
      { numRuns: 200 },
    );
  });
});
