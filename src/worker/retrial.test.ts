// Example tests for retrial mode (revenant-hardening task 20, Requirement 19).
//
// A retrial re-runs only the trial, oracle, and accounting on an existing
// corpse/risen pair, skipping fetch and the necromancer, and writes the record
// and ritual through the normal worker path. These tests prepare a run
// directory, copy the existing identical fixture pair into it, and drive
// `runResurrection` with `--retrial`. The spawner is a fake that never runs a
// real process (it only answers `--version`); the network is never touched.

import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseArgs, runResurrection, RetrialRefusal } from "./resurrect";
import type { Spawner } from "./types";

const FIX = (p: string) => fileURLToPath(new URL(`../lib/trial/__fixtures__/${p}`, import.meta.url));

/** A spawner that never touches a real tool: it only answers `--version`. Any
 *  other call is a test failure (a retrial over a complete directory must run
 *  no agent). */
const fakeSpawn: Spawner = async (command, options) => {
  if (options.args[0] === "--version") {
    return { code: 0, signal: null, stdout: "kiro-cli 2.0.1", stderr: "", timedOut: false };
  }
  throw new Error(`unexpected spawn in retrial test: ${command} ${options.args.join(" ")}`);
};

describe("parseArgs: --retrial / --from (Requirement 19.1)", () => {
  it("parses --retrial --from <dir>", () => {
    const a = parseArgs(["p@1.0.0", "--retrial", "--from", "/tmp/run"]);
    expect(a.retrial).toBe(true);
    expect(a.fromDir).toBe("/tmp/run");
  });

  it("rejects --retrial without --from", () => {
    expect(() => parseArgs(["p@1.0.0", "--retrial"])).toThrow(/--retrial requires --from/);
  });

  it("rejects --from without --retrial", () => {
    expect(() => parseArgs(["p@1.0.0", "--from", "/tmp/run"])).toThrow(/only valid with --retrial/);
  });

  it("rejects --from with no path", () => {
    expect(() => parseArgs(["p@1.0.0", "--retrial", "--from"])).toThrow(/requires a directory/);
  });
});

describe("runRetrial over a prepared run directory (Requirement 19.4)", () => {
  let repoRoot: string;
  let runDir: string;

  beforeEach(() => {
    repoRoot = mkdtempSync(join(tmpdir(), "revenant-retrial-repo-"));
    runDir = mkdtempSync(join(tmpdir(), "revenant-retrial-run-"));
    cpSync(FIX("identical/corpse"), join(runDir, "corpse"), { recursive: true });
    cpSync(FIX("identical/risen"), join(runDir, "risen"), { recursive: true });
    cpSync(FIX("identical/surface.json"), join(runDir, "surface.json"));
    writeFileSync(join(runDir, "autopsy.md"), "# autopsy\n", "utf8");
    writeFileSync(
      join(runDir, "record.json"),
      JSON.stringify({
        corpse: { name: "mathy", version: "1.0.0" },
        risen: { source: "crypt/mathy@1.0.0/risen", publishedAs: null },
        status: "risen",
        stages: [],
        trial: { seed: 0, isolation: "child-process", functionsVerified: 0, functionsUnverified: 0, inputsRun: 0, possessions: [], exorcisms: [], unverifiedSurface: [] },
        kiroCliVersion: "unknown",
      }) + "\n",
      "utf8",
    );
  });

  afterEach(() => {
    rmSync(repoRoot, { recursive: true, force: true });
    rmSync(runDir, { recursive: true, force: true });
  });

  it("re-runs the trial and writes a normal-shaped record and ritual through the worker path", async () => {
    const args = parseArgs(["mathy@1.0.0", "--retrial", "--from", runDir, "--seed", "3"]);
    const outcome = await runResurrection(args, { spawn: fakeSpawn, repoRoot, numRuns: 20 });

    expect(outcome.status).toBe("risen");
    // The record and ritual are written under crypt/, through writeCryptRecord.
    const cryptDir = join(repoRoot, "crypt", "mathy@1.0.0");
    expect(existsSync(join(cryptDir, "record.json"))).toBe(true);
    expect(existsSync(join(cryptDir, "ritual.json"))).toBe(true);

    const record = JSON.parse(readFileSync(join(cryptDir, "record.json"), "utf8"));
    expect(record.corpse).toEqual({ name: "mathy", version: "1.0.0" });
    expect(record.trial.functionsVerified).toBe(3);
    // The stage log recorded into the record contains trial, and never exhume
    // or modernize. `rise` writes the record mid-stage, so (as in a normal run)
    // the rise entry is not yet in the log it embeds.
    const stages = record.stages.map((s: { stage: string }) => s.stage);
    expect(stages).toContain("trial");
    expect(stages).not.toContain("exhume");
    expect(stages).not.toContain("modernize");
  }, 30_000);
});

describe("runRetrial refuses when an artefact is missing (Requirement 19.5)", () => {
  let repoRoot: string;
  let runDir: string;

  beforeEach(() => {
    repoRoot = mkdtempSync(join(tmpdir(), "revenant-retrial-repo-"));
    runDir = mkdtempSync(join(tmpdir(), "revenant-retrial-run-"));
    cpSync(FIX("identical/corpse"), join(runDir, "corpse"), { recursive: true });
    cpSync(FIX("identical/risen"), join(runDir, "risen"), { recursive: true });
    cpSync(FIX("identical/surface.json"), join(runDir, "surface.json"));
    writeFileSync(
      join(runDir, "record.json"),
      JSON.stringify({ corpse: { name: "mathy", version: "1.0.0" }, risen: { source: "x", publishedAs: null }, status: "risen", stages: [], trial: {}, kiroCliVersion: "unknown" }) + "\n",
      "utf8",
    );
  });

  afterEach(() => {
    rmSync(repoRoot, { recursive: true, force: true });
    rmSync(runDir, { recursive: true, force: true });
  });

  it("refuses (no record written) when corpse/ is missing", async () => {
    rmSync(join(runDir, "corpse"), { recursive: true, force: true });
    const args = parseArgs(["mathy@1.0.0", "--retrial", "--from", runDir]);
    await expect(runResurrection(args, { spawn: fakeSpawn, repoRoot })).rejects.toThrow(RetrialRefusal);
    expect(existsSync(join(repoRoot, "crypt"))).toBe(false);
  });

  it("refuses when risen/ is missing", async () => {
    rmSync(join(runDir, "risen"), { recursive: true, force: true });
    const args = parseArgs(["mathy@1.0.0", "--retrial", "--from", runDir]);
    await expect(runResurrection(args, { spawn: fakeSpawn, repoRoot })).rejects.toThrow(/missing risen/);
    expect(existsSync(join(repoRoot, "crypt"))).toBe(false);
  });

  it("refuses when record.json is missing", async () => {
    rmSync(join(runDir, "record.json"), { force: true });
    const args = parseArgs(["mathy@1.0.0", "--retrial", "--from", runDir]);
    await expect(runResurrection(args, { spawn: fakeSpawn, repoRoot })).rejects.toThrow(/missing record.json/);
    expect(existsSync(join(repoRoot, "crypt"))).toBe(false);
  });

  it("refuses when the run directory does not exist", async () => {
    const args = parseArgs(["mathy@1.0.0", "--retrial", "--from", join(runDir, "nope")]);
    await expect(runResurrection(args, { spawn: fakeSpawn, repoRoot })).rejects.toThrow(/does not exist/);
  });
});
