// Example tests for the license gate (task 3.1).
// Covers every allowed license, case-insensitivity, refusal of missing /
// unrecognized values, and refusal of SPDX compound expressions.
// Requirements 5.1-5.2.

import { describe, expect, it } from "vitest";
import { ALLOWED_LICENSES, licenseGate } from "./license";

describe("licenseGate", () => {
  it("allows every license on the permissive allow-list (5.1)", () => {
    for (const license of ALLOWED_LICENSES) {
      const r = licenseGate(license);
      expect(r.allowed).toBe(true);
      expect(r.found).toBe(license);
    }
  });

  it("matches case-insensitively and reports the input as found (5.1)", () => {
    const r = licenseGate("mit");
    expect(r.allowed).toBe(true);
    expect(r.found).toBe("mit");

    expect(licenseGate("APACHE-2.0").allowed).toBe(true);
    expect(licenseGate("bsd-3-clause").allowed).toBe(true);
  });

  it("ignores surrounding whitespace", () => {
    const r = licenseGate("  MIT  ");
    expect(r.allowed).toBe(true);
    expect(r.found).toBe("MIT");
  });

  it("refuses a null license and reports none (5.2)", () => {
    const r = licenseGate(null);
    expect(r.allowed).toBe(false);
    expect(r.found).toBe("none");
  });

  it("refuses an empty / whitespace-only license and reports none (5.2)", () => {
    expect(licenseGate("").allowed).toBe(false);
    expect(licenseGate("   ").allowed).toBe(false);
    expect(licenseGate("   ").found).toBe("none");
  });

  it("refuses an unrecognized license and states what was found (5.2)", () => {
    const r = licenseGate("GPL-3.0");
    expect(r.allowed).toBe(false);
    expect(r.found).toBe("GPL-3.0");
  });

  it("refuses SPDX compound expressions in v1 (5.2, design.md)", () => {
    expect(licenseGate("MIT OR Apache-2.0").allowed).toBe(false);
    expect(licenseGate("(MIT OR CC0-1.0)").allowed).toBe(false);
    expect(licenseGate("Apache-2.0 AND MIT").allowed).toBe(false);
    // The compound expression is echoed back so the refusal names it.
    expect(licenseGate("MIT OR Apache-2.0").found).toBe("MIT OR Apache-2.0");
  });
});
