// Feature: revenant-core, Property 9: license gate is closed by default
// Validates Requirements 5.1-5.2: for any string outside the allow-list
// (including case variants of unrelated names, the empty string, and null),
// `licenseGate` refuses. Only the seven permissive licenses, in any letter
// case, are allowed.

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ALLOWED_LICENSES, licenseGate } from "./license";

/** The allow-list reduced to its canonical lower-case tokens, for deciding
 *  whether an arbitrary string should be allowed. */
const ALLOWED_LOWER = new Set(ALLOWED_LICENSES.map((l) => l.toLowerCase()));

/** True when a raw string, after trimming and lower-casing, is on the list. */
function shouldBeAllowed(raw: string): boolean {
  return ALLOWED_LOWER.has(raw.trim().toLowerCase());
}

describe("Property 9: license gate is closed by default", () => {
  it("refuses any arbitrary string that is not an allow-list token", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const r = licenseGate(s);
        // The gate opens exactly when the (trimmed, lower-cased) string is on
        // the allow-list, and is closed for everything else.
        expect(r.allowed).toBe(shouldBeAllowed(s));
      }),
      { numRuns: 200 },
    );
  });

  it("refuses null and reports none", () => {
    fc.assert(
      fc.property(fc.constant(null), (n) => {
        const r = licenseGate(n);
        expect(r.allowed).toBe(false);
        expect(r.found).toBe("none");
      }),
      { numRuns: 100 },
    );
  });

  it("refuses case variants of unrelated license names", () => {
    // Build plausible-but-unlisted license identifiers and randomise their case.
    const unrelated = fc
      .constantFrom(
        "GPL-3.0",
        "LGPL-2.1",
        "AGPL-3.0",
        "MPL-2.0",
        "CC0-1.0",
        "EPL-2.0",
        "proprietary",
        "UNLICENSED",
        "SEE LICENSE IN LICENSE",
      )
      .chain((name) =>
        fc
          .array(fc.boolean(), { minLength: name.length, maxLength: name.length })
          .map((flags) =>
            name
              .split("")
              .map((ch, i) => (flags[i] ? ch.toUpperCase() : ch.toLowerCase()))
              .join(""),
          ),
      );

    fc.assert(
      fc.property(unrelated, (name) => {
        expect(licenseGate(name).allowed).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("allows any case variant of an allow-list license (5.1)", () => {
    const variants = fc
      .constantFrom<string>(...ALLOWED_LICENSES)
      .chain((name) =>
        fc
          .array(fc.boolean(), { minLength: name.length, maxLength: name.length })
          .map((flags) =>
            name
              .split("")
              .map((ch, i) => (flags[i] ? ch.toUpperCase() : ch.toLowerCase()))
              .join(""),
          ),
      );

    fc.assert(
      fc.property(variants, (name) => {
        expect(licenseGate(name).allowed).toBe(true);
      }),
      { numRuns: 200 },
    );
  });
});
