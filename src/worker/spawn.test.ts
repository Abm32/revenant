// Example tests for the concrete `nodeSpawner` (revenant-hardening task 18).
// See .kiro/specs/revenant-hardening/requirements.md Requirement 16.13.
//
// These run tiny, fast `node -e` child processes; they never touch the network
// or run npm/git/gh.

import { describe, expect, it } from "vitest";
import { nodeSpawner } from "./spawn";

describe("nodeSpawner", () => {
  it("captures stdout/stderr when stdio is piped (the default)", async () => {
    const result = await nodeSpawner("node", {
      args: ["-e", "process.stdout.write('hi'); process.stderr.write('err')"],
      cwd: process.cwd(),
      timeoutMs: 10_000,
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe("hi");
    expect(result.stderr).toBe("err");
    expect(result.timedOut).toBe(false);
  });

  it("inherits stdio when inheritStdio is set: nothing is captured, exit code still reported", async () => {
    // With stdio inherited there are no pipes to read, so captured output is
    // empty; the child's exit code is still observed (Requirement 16.13).
    const result = await nodeSpawner("node", {
      args: ["-e", "process.stdout.write('ignored'); process.exit(3)"],
      cwd: process.cwd(),
      timeoutMs: 10_000,
      inheritStdio: true,
    });
    expect(result.code).toBe(3);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe("");
    expect(result.timedOut).toBe(false);
  });
});
