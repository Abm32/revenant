// Feature: revenant-core, Property 6: invalid input is rejected
// Validates Requirement 1.3: any string that is neither a JSON object with
// dependency maps nor a GitHub repository URL is returned as `invalid`, with
// the expected-format message. Invalid input must never be mistaken for a
// manifest or a repo (the scan route relies on this to make no network call).

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { EXPECTED_MESSAGE, parseInput } from "./manifest";

/** An independent oracle for "is this input one parseInput should accept?".
 *  It is deliberately simple and does not share code with the parser: a string
 *  is acceptable only if it is a github.com https/http URL with owner+repo, or
 *  it parses as a non-array JSON object. Everything else must be `invalid`. */
function isAcceptable(s: string): boolean {
  const t = s.trim();
  if (t === "") return false;

  try {
    const u = new URL(t);
    const host = u.hostname.toLowerCase();
    if (
      (u.protocol === "https:" || u.protocol === "http:") &&
      (host === "github.com" || host === "www.github.com")
    ) {
      const seg = u.pathname.split("/").filter((p) => p.length > 0);
      if (seg.length >= 2 && seg[0] && seg[1]) return true;
    }
  } catch {
    // not a URL; fall through to JSON check
  }

  try {
    const v = JSON.parse(t);
    if (typeof v === "object" && v !== null && !Array.isArray(v)) return true;
  } catch {
    // not JSON
  }
  return false;
}

describe("Property 6: invalid input is rejected", () => {
  it("returns invalid for every string the oracle deems unacceptable", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        if (!isAcceptable(s)) {
          const r = parseInput(s);
          expect(r.kind).toBe("invalid");
          if (r.kind === "invalid") {
            expect(r.expected).toBe(EXPECTED_MESSAGE);
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  it("rejects arbitrary JSON values that are not objects", () => {
    const nonObject = fc.oneof(
      fc.integer(),
      fc.boolean(),
      fc.constant(null),
      fc.string().map((s) => JSON.stringify(s)),
      fc.array(fc.integer()).map((a) => JSON.stringify(a)),
    );
    fc.assert(
      fc.property(nonObject, (v) => {
        const text = typeof v === "string" ? v : JSON.stringify(v);
        expect(parseInput(text).kind).toBe("invalid");
      }),
      { numRuns: 200 },
    );
  });

  it("never reports invalid for a well-formed github URL", () => {
    const segment = fc
      .stringMatching(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,20}$/)
      .filter((s) => s.length > 0 && !s.includes("/"));
    fc.assert(
      fc.property(segment, segment, (owner, repo) => {
        const r = parseInput(`https://github.com/${owner}/${repo}`);
        expect(r.kind).toBe("repo");
      }),
      { numRuns: 200 },
    );
  });
});
