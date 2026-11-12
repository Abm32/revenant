// Example tests for runKiro (task 10.1). Requirement 6.2, 6.3, 6.4.
//
// These tests inject a fake `Spawner`: no real kiro-cli is ever run (tech.md,
// and the task's instruction that tests must not invoke the real kiro-cli).

import { describe, expect, it } from "vitest";
import { kiroCliVersion, runKiro } from "./run-kiro";
import type { SpawnOptions, SpawnResult, Spawner } from "./types";
import { StageError } from "./types";

/** A fake spawner that records the last call and returns a canned result. */
function fakeSpawner(result: Partial<SpawnResult>): {
  spawn: Spawner;
  calls: { command: string; options: SpawnOptions }[];
} {
  const calls: { command: string; options: SpawnOptions }[] = [];
  const spawn: Spawner = async (command, options) => {
    calls.push({ command, options });
    return {
      code: result.code ?? 0,
      signal: result.signal ?? null,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      timedOut: result.timedOut ?? false,
    };
  };
  return { spawn, calls };
}

describe("runKiro (Requirement 6.2, 6.3)", () => {
  it("builds the verified kiro-cli argv and passes the prompt last", async () => {
    const { spawn, calls } = fakeSpawner({ code: 0, stdout: "done" });
    const out = await runKiro(spawn, {
      agent: "coroner",
      prompt: "examine the corpse",
      cwd: "/scratch",
      timeoutMs: 1000,
      trustTools: ["fs_read", "fs_write"],
      stage: "autopsy",
    });

    expect(out.stdout).toBe("done");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.command).toBe("kiro-cli");
    expect(calls[0]!.options.args).toEqual([
      "chat",
      "--no-interactive",
      "--agent",
      "coroner",
      "--trust-tools=fs_read,fs_write",
      "examine the corpse",
    ]);
    expect(calls[0]!.options.cwd).toBe("/scratch");
  });

  it("trusts no tools when the trust list is empty", async () => {
    const { spawn, calls } = fakeSpawner({ code: 0 });
    await runKiro(spawn, {
      agent: "coroner",
      prompt: "p",
      cwd: "/s",
      timeoutMs: 1,
      trustTools: [],
      stage: "autopsy",
    });
    expect(calls[0]!.options.args).toContain("--trust-tools=");
  });

  it("fails the stage with captured output on a non-zero exit (Requirement 6.4)", async () => {
    const { spawn } = fakeSpawner({ code: 1, stdout: "partial", stderr: "boom" });
    await expect(
      runKiro(spawn, {
        agent: "necromancer",
        prompt: "p",
        cwd: "/s",
        timeoutMs: 1,
        trustTools: ["fs_read"],
        stage: "modernize",
      }),
    ).rejects.toMatchObject({ name: "StageError", stage: "modernize" });

    try {
      await runKiro(spawn, {
        agent: "necromancer",
        prompt: "p",
        cwd: "/s",
        timeoutMs: 1,
        trustTools: ["fs_read"],
        stage: "modernize",
      });
    } catch (e) {
      expect((e as StageError).output).toContain("boom");
      expect((e as StageError).output).toContain("partial");
    }
  });

  it("fails the stage on a timeout (Requirement 6.4)", async () => {
    const { spawn } = fakeSpawner({ code: null, timedOut: true, stderr: "slow" });
    await expect(
      runKiro(spawn, {
        agent: "coroner",
        prompt: "p",
        cwd: "/s",
        timeoutMs: 5,
        trustTools: ["fs_read"],
        stage: "autopsy",
      }),
    ).rejects.toThrow(/timed out/);
  });
});

describe("kiroCliVersion (Requirement 8.1)", () => {
  it("returns the trimmed version string", async () => {
    const { spawn } = fakeSpawner({ code: 0, stdout: "kiro-cli 2.0.1\n" });
    expect(await kiroCliVersion(spawn, "/s")).toBe("kiro-cli 2.0.1");
  });

  it("degrades to 'unknown' when the CLI cannot run", async () => {
    const { spawn } = fakeSpawner({ code: 127, stderr: "not found" });
    expect(await kiroCliVersion(spawn, "/s")).toBe("unknown");
  });
});
