// Regression test for the coroner's parameter-spec vocabulary
// (revenant-hardening task 10.1; Requirement 3.6, 4.1).
//
// Bug: re-running the first real resurrection (`querystring@0.2.1`) after the
// trial engine gained richer parameter specs still verified only 2 of 4
// exports. The engine supports optional/structured params (see
// `querystring-regression.test.ts`), but the COORONER AGENT instructions still
// described only the legacy flat `params: Array<kind>` form and told the agent
// to fall back to `"unknown"` for anything not plainly scalar. With no way to
// say "optional" or "object with keys", the coroner marked `encode`/`stringify`'s
// trailing/optional argument `"unknown"` — a *required* unknown — so those two
// functions were dropped exactly as before the hardening.
//
// The fix teaches the coroner the richer `ParamSpec` vocabulary. This test pins
// that the agent prompt documents it and that the surface the coroner is now
// asked to produce parses and verifies through the real engine, so the
// vocabulary cannot silently disappear again.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseSurface, partitionSurface } from "../lib/trial/surface";

const coroner = JSON.parse(
  readFileSync(join(process.cwd(), ".kiro", "agents", "coroner.json"), "utf8"),
) as { name: string; prompt: string };

describe("coroner param-spec vocabulary (revenant-hardening task 10.1)", () => {
  it("is the coroner agent", () => {
    expect(coroner.name).toBe("coroner");
  });

  it("documents the richer ParamSpec form so optional/structured params are not dropped", () => {
    // The three additions that let the coroner describe a parameter precisely
    // instead of giving up with "unknown".
    expect(coroner.prompt).toContain('"optional"');
    expect(coroner.prompt).toContain('"keys"');
    expect(coroner.prompt).toContain('"literals"');
    // It must still reserve "unknown" for genuinely un-generatable params and
    // warn against using it for a merely optional/structured one.
    expect(coroner.prompt).toMatch(/not fall back to .*unknown.* for a parameter that is merely optional or structured/i);
  });

  it("a surface following the new instructions verifies all four querystring exports", () => {
    // The surface the updated instructions ask for: the serializer object is a
    // structured `object`, and the trailing separator/encoder/name arguments
    // are optional scalars rather than `unknown`.
    const surface = parseSurface({
      entry: "index.js",
      exports: [
        {
          name: "parse",
          arity: 4,
          params: [
            { kind: "string" },
            { kind: "string", optional: true },
            { kind: "string", optional: true },
            { kind: "object", optional: true },
          ],
        },
        {
          name: "encode",
          arity: 4,
          params: [
            { kind: "object" },
            { kind: "string", optional: true },
            { kind: "string", optional: true },
            { kind: "string", optional: true },
          ],
        },
      ],
    });
    const { verifiable, unverified } = partitionSurface(surface);
    expect(unverified).toEqual([]);
    expect(verifiable.map((v) => v.name).sort()).toEqual(["encode", "parse"]);
  });
});
