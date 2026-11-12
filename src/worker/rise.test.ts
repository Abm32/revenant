// Example tests for the rise stage (task 10.5).
// Requirement 8.1, 8.2, 8.3, 8.4, 8.5, 6.6.
//
// The injected spawner records publish/PR invocations; no real npm publish or
// gh is ever run (task instruction + git-conventions.md).

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  publishDecision,
  pullRequestDecision,
  resurrectionStatus,
  rise,
} from "./rise";
import type { TrialResult } from "../lib/trial/types";
import type { SpawnOptions, Spawner } from "./types";

let repoRoot: string;
beforeEach(() => {
  repoRoot = mkdtempSync(join(tmpdir(), "revenant-rise-test-"));
});
afterEach(() => {
  rmSync(repoRoot, { recursive: true, force: true });
});

/** Create a minimal risen package (with a stray node_modules to prove it is
 *  excluded) in the scratch directory and return its path. */
function makeRisenSource(root: string): string {
  const dir = join(root, ".morgue", "x", "risen");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.js"), "module.exports = {};\n", "utf8");
  writeFileSync(join(dir, "package.json"), '{"name":"x","version":"1.0.0"}\n', "utf8");
  mkdirSync(join(dir, "node_modules", "dep"), { recursive: true });
  writeFileSync(join(dir, "node_modules", "dep", "index.js"), "// installed\n", "utf8");
  return dir;
}

function recordingSpawner(): { spawn: Spawner; calls: { command: string; options: SpawnOptions }[] } {
  const calls: { command: string; options: SpawnOptions }[] = [];
  const spawn: Spawner = async (command, options) => {
    calls.push({ command, options });
    return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false };
  };
  return { spawn, calls };
}

function trial(possessions = 0): TrialResult {
  return {
    seed: 1,
    isolation: "child-process",
    functionsVerified: 2,
    functionsUnverified: 0,
    inputsRun: 400,
    possessions: Array.from({ length: possessions }, (_, i) => ({
      fn: "f",
      input: [i],
      corpse: { kind: "return", value: i } as const,
      risen: { kind: "return", value: i + 1 } as const,
    })),
    exorcisms: [],
    unverifiedSurface: [],
  };
}

const corpse = { name: "left-pad", version: "1.3.0" };

describe("resurrectionStatus (Requirement 8.2)", () => {
  it("is possessed with any possession, risen otherwise", () => {
    expect(resurrectionStatus(trial(0))).toBe("risen");
    expect(resurrectionStatus(trial(1))).toBe("possessed");
  });
});

describe("rise: crypt record (Requirement 8.1, 6.6)", () => {
  it("writes a record with corpse, status, stages, trial, and kiro version", async () => {
    const { spawn } = recordingSpawner();
    const result = await rise(spawn, {
      corpse,
      risenSource: makeRisenSource(repoRoot),
      trial: trial(0),
      stages: [{ stage: "exhume", startedAt: "a", endedAt: "b", outcome: "ok" }],
      kiroCliVersion: "kiro-cli 2.0.1",
      flags: {},
      repoRoot,
    });

    const onDisk = JSON.parse(readFileSync(result.recordPath, "utf8"));
    expect(onDisk.corpse).toEqual(corpse);
    expect(onDisk.status).toBe("risen");
    expect(onDisk.stages).toHaveLength(1);
    expect(onDisk.trial.inputsRun).toBe(400);
    expect(onDisk.kiroCliVersion).toBe("kiro-cli 2.0.1");
    expect(result.recordPath).toContain(join("crypt", "left-pad@1.3.0"));
  });
});

describe("rise: portable crypt artifacts (task 12 extra)", () => {
  it("copies the risen source into the crypt and records a repo-relative path", async () => {
    const { spawn } = recordingSpawner();
    const risenSource = makeRisenSource(repoRoot);
    const autopsyPath = join(repoRoot, ".morgue", "x", "autopsy.md");
    writeFileSync(autopsyPath, "# autopsy\n", "utf8");

    const result = await rise(spawn, {
      corpse,
      risenSource,
      autopsyPath,
      trial: trial(0),
      stages: [],
      kiroCliVersion: "kiro-cli 2.0.1",
      flags: {},
      repoRoot,
    });

    // The recorded source is repository-relative with forward slashes, never
    // an absolute path on the developer's machine.
    expect(result.record.risen.source).toBe("crypt/left-pad@1.3.0/risen");
    const onDisk = JSON.parse(readFileSync(result.recordPath, "utf8"));
    expect(onDisk.risen.source).toBe("crypt/left-pad@1.3.0/risen");

    // The risen source and the autopsy are copied into the crypt.
    const cryptRisen = join(repoRoot, "crypt", "left-pad@1.3.0", "risen");
    expect(readFileSync(join(cryptRisen, "index.js"), "utf8")).toContain("module.exports");
    expect(readFileSync(join(repoRoot, "crypt", "left-pad@1.3.0", "autopsy.md"), "utf8")).toContain(
      "autopsy",
    );

    // node_modules is never copied into the crypt.
    expect(existsSync(join(cryptRisen, "node_modules"))).toBe(false);
  });
});

describe("rise: opt-ins (Requirement 8.3, 8.4, 8.5)", () => {
  it("performs no publish or PR when no opt-in is passed", async () => {
    const { spawn, calls } = recordingSpawner();
    const r = await rise(spawn, base({ flags: {} }));
    expect(calls).toHaveLength(0);
    expect(r.published).toBe(false);
    expect(r.pullRequestOpened).toBe(false);
  });

  it("publishes only with --publish on a non-possessed resurrection", async () => {
    const { spawn, calls } = recordingSpawner();
    const r = await rise(spawn, base({ flags: { publish: true } }));
    expect(r.published).toBe(true);
    expect(calls.some((c) => c.command === "npm" && c.options.args[0] === "publish")).toBe(true);
  });

  it("refuses to publish a possessed resurrection even with --publish", async () => {
    const { spawn, calls } = recordingSpawner();
    const r = await rise(spawn, base({ trial: trial(1), flags: { publish: true } }));
    expect(r.record.status).toBe("possessed");
    expect(r.published).toBe(false);
    expect(calls.some((c) => c.command === "npm")).toBe(false);
  });

  it("opens a PR only with --open-pr on a non-possessed resurrection", async () => {
    const { spawn, calls } = recordingSpawner();
    const r = await rise(spawn, base({ flags: { openPr: "owner/repo" } }));
    expect(r.pullRequestOpened).toBe(true);
    expect(calls.some((c) => c.command === "gh")).toBe(true);
  });

  function base(overrides: Partial<Parameters<typeof rise>[1]>): Parameters<typeof rise>[1] {
    return {
      corpse,
      risenSource: makeRisenSource(repoRoot),
      trial: trial(0),
      stages: [],
      kiroCliVersion: "kiro-cli 2.0.1",
      flags: {},
      repoRoot,
      ...overrides,
    };
  }
});

describe("publishDecision / pullRequestDecision (pure)", () => {
  it("publish needs the flag and a non-possessed status", () => {
    expect(publishDecision("risen", { publish: true })).toBe(true);
    expect(publishDecision("risen", {})).toBe(false);
    expect(publishDecision("possessed", { publish: true })).toBe(false);
    expect(publishDecision("failed", { publish: true })).toBe(false);
  });
  it("PR needs a repo and a non-possessed status", () => {
    expect(pullRequestDecision("risen", { openPr: "a/b" })).toBe(true);
    expect(pullRequestDecision("risen", { openPr: "" })).toBe(false);
    expect(pullRequestDecision("risen", {})).toBe(false);
    expect(pullRequestDecision("possessed", { openPr: "a/b" })).toBe(false);
  });
});
