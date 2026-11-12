// Fixture tests for the OSV.dev source (task 5.4).
// Fixtures recorded once from api.osv.dev for request@2.88.2:
//   - osv-querybatch-request.json  (POST /v1/querybatch response)
//   - osv-vuln-GHSA-p8p7-x288-28g6.json  (GET /v1/vulns/<id> response)
// No network. Requirement 2.2.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type QuerybatchResponse,
  type VulnDetail,
  parseQuerybatch,
  parseVulnDetail,
  querybatchBody,
  vulnUrl,
} from "./osv";

const batch = JSON.parse(
  readFileSync(
    new URL("./__fixtures__/osv-querybatch-request.json", import.meta.url),
    "utf8",
  ),
) as QuerybatchResponse;

const vuln = JSON.parse(
  readFileSync(
    new URL("./__fixtures__/osv-vuln-GHSA-p8p7-x288-28g6.json", import.meta.url),
    "utf8",
  ),
) as VulnDetail;

describe("parseQuerybatch (Requirement 2.2)", () => {
  it("extracts advisory ids from a real batch response", () => {
    const result = parseQuerybatch(batch);
    expect(result.known).toBe(true);
    if (!result.known) return;
    expect(result.value).toContain("GHSA-p8p7-x288-28g6");
  });

  it("treats a result with no vulns key as a known empty list", () => {
    const result = parseQuerybatch({ results: [{}] });
    expect(result).toEqual({ known: true, value: [] });
  });

  it("treats an empty results array as a known empty list", () => {
    const result = parseQuerybatch({ results: [] });
    expect(result).toEqual({ known: true, value: [] });
  });

  it("returns unknown when results is absent", () => {
    expect(parseQuerybatch({}).known).toBe(false);
  });
});

describe("parseVulnDetail (Requirement 2.2)", () => {
  it("maps a real vuln detail to an Advisory with summary and severity", () => {
    const advisory = parseVulnDetail(vuln, "fallback");
    expect(advisory.id).toBe("GHSA-p8p7-x288-28g6");
    expect(advisory.summary).toMatch(/Server-Side Request Forgery/i);
    expect(advisory.severity).toBe("MODERATE");
  });

  it("falls back to the CVSS score string when no database_specific severity", () => {
    const advisory = parseVulnDetail(
      { id: "X", summary: "s", severity: [{ type: "CVSS_V3", score: "CVSS:3.1/..." }] },
      "X",
    );
    expect(advisory.severity).toBe("CVSS:3.1/...");
  });

  it("uses the fallback id and null severity when the detail is sparse", () => {
    const advisory = parseVulnDetail({}, "GHSA-fallback");
    expect(advisory.id).toBe("GHSA-fallback");
    expect(advisory.summary).toBe("");
    expect(advisory.severity).toBeNull();
  });
});

describe("request builders", () => {
  it("builds a single npm package+version querybatch body", () => {
    expect(JSON.parse(querybatchBody("request", "2.88.2"))).toEqual({
      queries: [{ package: { ecosystem: "npm", name: "request" }, version: "2.88.2" }],
    });
  });
  it("builds a vuln detail URL", () => {
    expect(vulnUrl("GHSA-p8p7-x288-28g6")).toBe(
      "https://api.osv.dev/v1/vulns/GHSA-p8p7-x288-28g6",
    );
  });
});
