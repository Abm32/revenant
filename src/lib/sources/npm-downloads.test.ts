// Fixture tests for the npm downloads source (task 5.3).
// Fixture recorded once from api.npmjs.org for `request`. No network.
// Requirement 2.2.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type DownloadsResponse,
  downloadsUrl,
  parseDownloads,
} from "./npm-downloads";

const body = JSON.parse(
  readFileSync(
    new URL("./__fixtures__/npm-downloads-request.json", import.meta.url),
    "utf8",
  ),
) as DownloadsResponse;

describe("parseDownloads (Requirement 2.2)", () => {
  it("reads the weekly download count from a real response", () => {
    const result = parseDownloads(body);
    expect(result.known).toBe(true);
    if (!result.known) return;
    expect(result.value).toBe(body.downloads);
    expect(result.value).toBeGreaterThan(0);
  });

  it("accepts zero downloads", () => {
    const result = parseDownloads({ downloads: 0, package: "x" });
    expect(result).toEqual({ known: true, value: 0 });
  });

  it("returns unknown when the count is missing", () => {
    expect(parseDownloads({ package: "x" }).known).toBe(false);
  });

  it("returns unknown when the count is not a number", () => {
    expect(parseDownloads({ downloads: Number.NaN }).known).toBe(false);
  });
});

describe("downloadsUrl", () => {
  it("builds the last-week point URL", () => {
    expect(downloadsUrl("request")).toBe(
      "https://api.npmjs.org/downloads/point/last-week/request",
    );
  });
  it("encodes a scoped name", () => {
    expect(downloadsUrl("@babel/core")).toBe(
      "https://api.npmjs.org/downloads/point/last-week/@babel%2Fcore",
    );
  });
});
