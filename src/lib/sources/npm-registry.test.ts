// Fixture tests for the npm registry source (task 5.2).
// The fixture is a trimmed, real response from registry.npmjs.org for the
// deprecated package `request` (recorded once; see __fixtures__). No network.
// Requirement 2.1.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type RegistryDocument,
  parseRegistry,
  registryUrl,
} from "./npm-registry";

const doc = JSON.parse(
  readFileSync(
    new URL("./__fixtures__/npm-registry-request.json", import.meta.url),
    "utf8",
  ),
) as RegistryDocument;

describe("parseRegistry (Requirement 2.1)", () => {
  it("resolves the newest version satisfying the range and reads its facts", () => {
    const result = parseRegistry(doc, "^2.0.0");
    expect(result.known).toBe(true);
    if (!result.known) return;
    const f = result.value;
    expect(f.resolvedVersion).toBe("2.88.2");
    expect(f.resolvedPublishedAt).toMatch(/^2020-02-11T/);
    expect(f.license).toBe("Apache-2.0");
    expect(f.tarballUrl).toBe(
      "https://registry.npmjs.org/request/-/request-2.88.2.tgz",
    );
    expect(f.integrity).toMatch(/^sha512-/);
  });

  it("reports the deprecation message when the resolved version is deprecated", () => {
    const result = parseRegistry(doc, "2.88.2");
    expect(result.known).toBe(true);
    if (!result.known) return;
    expect(result.value.deprecated).toMatch(/deprecated/i);
  });

  it("resolves an older version when the range pins it", () => {
    const result = parseRegistry(doc, "2.88.0");
    expect(result.known).toBe(true);
    if (!result.known) return;
    expect(result.value.resolvedVersion).toBe("2.88.0");
  });

  it("uses the package-level latest publish time (time.modified) for age", () => {
    const result = parseRegistry(doc, "2.88.0");
    if (!result.known) return;
    // Even when an older version is resolved, latestPublishedAt reflects the
    // package's most recent publish (Requirement 2.1 / verdict age basis).
    expect(Date.parse(result.value.latestPublishedAt)).toBeGreaterThanOrEqual(
      Date.parse(result.value.resolvedPublishedAt),
    );
  });

  it("returns unknown when no version satisfies the range", () => {
    const result = parseRegistry(doc, ">=99.0.0");
    expect(result.known).toBe(false);
    if (result.known) return;
    expect(result.why).toMatch(/no published version/i);
  });

  it("returns unknown for a document with no versions", () => {
    const result = parseRegistry({ versions: {}, time: {} }, "*");
    expect(result.known).toBe(false);
  });
});

describe("registryUrl", () => {
  it("builds the plain package URL", () => {
    expect(registryUrl("request")).toBe("https://registry.npmjs.org/request");
  });
  it("encodes a scoped package name", () => {
    expect(registryUrl("@babel/core")).toBe(
      "https://registry.npmjs.org/@babel%2Fcore",
    );
  });
});
