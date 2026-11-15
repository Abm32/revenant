// Example tests for the concrete `nodeSpawner` (revenant-hardening task 18).
// See .kiro/specs/revenant-hardening/requirements.md Requirement 16.13.
//
// These run tiny, fast `node -e` child processes; they never touch the network
// or run npm/git/gh.

import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

  it("kills the whole process group on timeout: a grandchild is dead afterwards (Requirement 17.2)", async () => {
    // A tiny Node script (no network) spawns a grandchild that writes its pid
    // to a file and then sleeps far past the timeout; the parent also sleeps so
    // the spawner must time it out. Because the captured child leads its own
    // process group, the timeout SIGKILL reaches the whole group, so the
    // grandchild dies too. Observed defect: without the group kill the
    // grandchild outlived the timeout for hours (revenant-hardening Req 17).
    const dir = mkdtempSync(join(tmpdir(), "revenant-spawn-group-"));
    const pidFile = join(dir, "grandchild.pid");
    const script = `
      const { spawn } = require("node:child_process");
      const { writeFileSync } = require("node:fs");
      // The grandchild inherits this child's process group (it is not itself
      // detached), so a group-level SIGKILL must reach it.
      const g = spawn(process.execPath, ["-e", "setTimeout(() => {}, 600000)"], {
        stdio: "ignore",
      });
      writeFileSync(${JSON.stringify(pidFile)}, String(g.pid));
      // Keep this child alive past the timeout too.
      setTimeout(() => {}, 600000);
    `;

    const result = await nodeSpawner("node", {
      args: ["-e", script],
      cwd: dir,
      timeoutMs: 1_500,
    });

    expect(result.timedOut).toBe(true);

    // The grandchild pid was recorded before the timeout fired.
    expect(existsSync(pidFile)).toBe(true);
    const grandchildPid = Number(readFileSync(pidFile, "utf8").trim());
    expect(Number.isInteger(grandchildPid)).toBe(true);

    // Give the group SIGKILL a moment to propagate, then assert the grandchild
    // is gone: `process.kill(pid, 0)` throws ESRCH for a dead process.
    await new Promise((r) => setTimeout(r, 500));
    let alive = true;
    try {
      process.kill(grandchildPid, 0);
    } catch {
      alive = false;
    }
    expect(alive).toBe(false);
  }, 20_000);
});
