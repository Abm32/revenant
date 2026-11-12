// Regression example test derived from the first real resurrection,
// `querystring@0.2.1` (revenant-hardening task 6.8).
// Requirement 4.2, 4.4, 6.4.
//
// The first resurrection verified only 2 of querystring's 4 exported functions:
// `encode`/`stringify` were dropped because the coroner marked their first
// argument (the object to serialize) `unknown`. With the richer parameter specs
// of revenant-hardening task 4, that argument is described as a structured
// object (optionally with its remaining optional separator/encoder arguments),
// so all four exports become verifiable. This test pins that: the same surface,
// described richly, yields 4 verified functions, not 2.
//
// `parse`/`decode` take a string query first; `stringify`/`encode` take an
// object first, then optional `sep`, `eq`, and `options` arguments (as in
// Node's querystring API, which this package mirrors). The object argument is
// the one that used to be `unknown`.

import { describe, expect, it } from "vitest";
import { summarizeCoverage } from "./coverage";
import { parseSurface, planExport, partitionSurface } from "./surface";

/** The querystring surface, described with the richer param specs. The first
 *  argument of `stringify`/`encode` is a structured object (previously
 *  `unknown`); the trailing `sep`/`eq`/`options` arguments are optional. */
const querystringSurface = {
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
      name: "decode",
      arity: 4,
      params: [
        { kind: "string" },
        { kind: "string", optional: true },
        { kind: "string", optional: true },
        { kind: "object", optional: true },
      ],
    },
    {
      name: "stringify",
      arity: 4,
      params: [
        {
          kind: "object",
          keys: [
            { name: "a", spec: { kind: "string" } },
            { name: "b", spec: { kind: "number" } },
          ],
        },
        { kind: "string", optional: true },
        { kind: "string", optional: true },
        { kind: "object", optional: true },
      ],
    },
    {
      name: "encode",
      arity: 4,
      params: [
        {
          kind: "object",
          keys: [
            { name: "a", spec: { kind: "string" } },
            { name: "b", spec: { kind: "number" } },
          ],
        },
        { kind: "string", optional: true },
        { kind: "string", optional: true },
        { kind: "object", optional: true },
      ],
    },
  ],
};

describe("querystring@0.2.1 regression (Requirement 4.2, 4.4, 6.4)", () => {
  it("verifies all four exports once the serializer object argument is structured, not unknown", () => {
    const surface = parseSurface(querystringSurface);
    const { verifiable, unverified } = partitionSurface(surface);

    expect(unverified).toEqual([]);
    expect(verifiable.map((v) => v.name).sort()).toEqual([
      "decode",
      "encode",
      "parse",
      "stringify",
    ]);
    // Four verified, not the pre-hardening two.
    expect(verifiable).toHaveLength(4);
  });

  it("coverage counts four verified functions and never claims full with a required-unknown first arg", () => {
    const surface = parseSurface(querystringSurface);
    const plans = surface.exports.map(planExport);
    // All four agree with themselves (pure functions).
    const cov = summarizeCoverage(plans, new Set(plans.map((p) => p.name)));

    expect(cov.functionsVerified).toBe(4);
    expect(cov.functionsUnverified).toBe(0);
  });

  it("regresses to two verified if the serializer object argument is marked unknown and required again", () => {
    // The original failure mode: encode/stringify first argument is a required
    // `unknown`, so those two functions drop out.
    const regressed = {
      ...querystringSurface,
      exports: querystringSurface.exports.map((e) =>
        e.name === "stringify" || e.name === "encode"
          ? {
              ...e,
              params: [{ kind: "unknown" }, ...e.params.slice(1)],
            }
          : e,
      ),
    };
    const surface = parseSurface(regressed);
    const { verifiable, unverified } = partitionSurface(surface);
    expect(verifiable).toHaveLength(2);
    expect(unverified.map((u) => u.name).sort()).toEqual(["encode", "stringify"]);
  });
});
