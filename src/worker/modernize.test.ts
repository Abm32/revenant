// Example tests for the modernize stage (task 10.4). Requirement 6.3.
//
// The fake spawner stands in for kiro-cli, producing the `risen/` directory
// (and optionally `exorcisms.json`) the necromancer would write.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { modernize, NECROMANCER_TRUST_TOOLS, parseExorcisms, readAndValidateAccounting } from "./modernize";
import type { Spawner } from "./types";
import type { AdvisoryRecord } from "../lib/advisories";
import type { Exorcism } from "../lib/trial/types";

let scratch: string;
beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "revenant-modernize-test-"));
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** A spawner that creates `risen/` (+ optional exorcisms + advisories.json) as
 *  a side effect. */
function necromancerSpawner(
  opts: {
    makeRisen?: boolean;
    exorcisms?: unknown;
    advisories?: unknown;
    exitCode?: number;
  } = {},
): { spawn: Spawner; args: string[] } {
  const captured = { spawn: undefined as unknown as Spawner, args: [] as string[] };
  captured.spawn = async (_command, options) => {
    captured.args = options.args;
    if ((opts.exitCode ?? 0) === 0 && (opts.makeRisen ?? true)) {
      const risen = join(options.cwd, "risen");
      mkdirSync(risen, { recursive: true });
      writeFileSync(join(risen, "index.js"), "module.exports = 1;\n");
      if (opts.exorcisms !== undefined) {
        writeFileSync(join(risen, "exorcisms.json"), JSON.stringify(opts.exorcisms));
      }
      if (opts.advisories !== undefined) {
        writeFileSync(join(risen, "advisories.json"), JSON.stringify(opts.advisories));
      }
    }
    return { code: opts.exitCode ?? 0, signal: null, stdout: "", stderr: "", timedOut: false };
  };
  return captured;
}

describe("modernize (Requirement 6.3)", () => {
  it("runs the necromancer and returns risenDir with no exorcisms", async () => {
    const { spawn, ...rest } = necromancerSpawner();
    const result = await modernize(spawn, scratch);
    expect(result.risenDir).toBe(join(scratch, "risen"));
    expect(result.exorcisms).toEqual([]);
    // Trust includes shell for installing/testing, nothing more.
    expect(rest).toBeDefined();
  });

  it("reads and validates declared exorcisms", async () => {
    const exorcisms = [
      { fn: "parse", when: "args[0].length > 100", reason: "GHSA-xxxx", witnesses: [["x".repeat(101)]] },
    ];
    const { spawn } = necromancerSpawner({ exorcisms });
    const result = await modernize(spawn, scratch);
    expect(result.exorcisms).toEqual(exorcisms);
  });

  it("fails the stage when no risen/ directory is produced", async () => {
    const { spawn } = necromancerSpawner({ makeRisen: false });
    await expect(modernize(spawn, scratch)).rejects.toMatchObject({ stage: "modernize" });
  });

  it("fails the stage when kiro-cli exits non-zero", async () => {
    const { spawn } = necromancerSpawner({ exitCode: 2 });
    await expect(modernize(spawn, scratch)).rejects.toMatchObject({ stage: "modernize" });
  });

  it("exposes the expected trust-tools list", () => {
    expect(NECROMANCER_TRUST_TOOLS).toEqual(["fs_read", "fs_write", "execute_bash"]);
  });
});

describe("advisory accounting through modernize (Requirement 10.1-10.4)", () => {
  const adv: AdvisoryRecord[] = [
    { id: "GHSA-aaaa", summary: "s", details: "d", fixedVersions: ["2.0.0"] },
  ];

  it("writes advisories-input.json for the necromancer to read", async () => {
    const { spawn } = necromancerSpawner({ advisories: [{ id: "GHSA-aaaa", status: "fixed", rationale: "no observable change" }] });
    await modernize(spawn, scratch, { known: true, value: adv });
    const input = JSON.parse(readFileSync(join(scratch, "advisories-input.json"), "utf8"));
    expect(input).toEqual({ known: true, advisories: adv, oracleSources: [] });
  });

  it("records a known accounting when the file accounts for exactly the supplied ids", async () => {
    const { spawn } = necromancerSpawner({
      advisories: [{ id: "GHSA-aaaa", status: "not-fixed", reason: "no upstream fix" }],
    });
    const result = await modernize(spawn, scratch, { known: true, value: adv });
    expect(result.advisoryAccounting).toEqual({
      known: true,
      supplied: ["GHSA-aaaa"],
      dispositions: [{ id: "GHSA-aaaa", status: "not-fixed", reason: "no upstream fix" }],
    });
  });

  it("records unknown accounting when advisory data was unavailable", async () => {
    const { spawn } = necromancerSpawner();
    const result = await modernize(spawn, scratch, { known: false, why: "OSV timed out" });
    expect(result.advisoryAccounting).toEqual({ known: false, why: "OSV timed out" });
  });

  it("needs no advisories.json when no advisories were supplied", async () => {
    const { spawn } = necromancerSpawner();
    const result = await modernize(spawn, scratch, { known: true, value: [] });
    expect(result.advisoryAccounting).toEqual({ known: true, supplied: [], dispositions: [] });
  });

  it("fails the stage when advisories.json is missing but advisories were supplied", async () => {
    const { spawn } = necromancerSpawner();
    await expect(modernize(spawn, scratch, { known: true, value: adv })).rejects.toMatchObject({
      stage: "modernize",
    });
  });

  it("fails the stage when advisories.json does not account for exactly the supplied ids", async () => {
    const { spawn } = necromancerSpawner({
      advisories: [{ id: "GHSA-bbbb", status: "fixed", rationale: "x" }],
    });
    await expect(modernize(spawn, scratch, { known: true, value: adv })).rejects.toMatchObject({
      stage: "modernize",
    });
  });

  it("fails the stage when a fixed entry names an exorcism but none covers the advisory", async () => {
    const { spawn } = necromancerSpawner({
      exorcisms: [{ fn: "parse", when: "true", reason: "GHSA-other", witnesses: [[1]] }],
      advisories: [{ id: "GHSA-aaaa", status: "fixed", exorcism: "the proto fix" }],
    });
    await expect(modernize(spawn, scratch, { known: true, value: adv })).rejects.toThrow(/no declared exorcism/);
  });

  it("accepts a fixed entry whose advisory is covered by a declared exorcism", async () => {
    const { spawn } = necromancerSpawner({
      exorcisms: [{ fn: "parse", when: "true", reason: "GHSA-aaaa prototype pollution fix", witnesses: [[1]] }],
      advisories: [{ id: "GHSA-aaaa", status: "fixed", exorcism: "the proto fix" }],
    });
    const result = await modernize(spawn, scratch, { known: true, value: adv });
    expect(result.advisoryAccounting.known).toBe(true);
  });
});

describe("readAndValidateAccounting (pure over read files)", () => {
  it("returns unknown when advisories are unknown, requiring no file", () => {
    const acc = readAndValidateAccounting(scratch, { known: false, why: "x" }, []);
    expect(acc).toEqual({ known: false, why: "x" });
  });
});

describe("parseExorcisms", () => {
  it("rejects a non-array", () => {
    expect(() => parseExorcisms({})).toThrow(/must be an array/);
  });
  it("rejects an entry missing fields", () => {
    expect(() => parseExorcisms([{ fn: "x", when: "" }])).toThrow(/when/);
  });
  it("rejects an exorcism with no witnesses (Requirement 10.5)", () => {
    expect(() => parseExorcisms([{ fn: "x", when: "true", reason: "r" }])).toThrow(/witnesses/);
    expect(() => parseExorcisms([{ fn: "x", when: "true", reason: "r", witnesses: [] }])).toThrow(/witnesses/);
  });
  it("rejects a witness that is not an argument array", () => {
    expect(() =>
      parseExorcisms([{ fn: "x", when: "true", reason: "r", witnesses: ["notarray"] }]),
    ).toThrow(/positional arguments/);
  });
  it("accepts an exorcism with witnesses", () => {
    const parsed: Exorcism[] = parseExorcisms([
      { fn: "parse", when: "true", reason: "GHSA-x", witnesses: [["a"], ["b"]] },
    ]);
    expect(parsed[0]!.witnesses).toEqual([["a"], ["b"]]);
  });
  it("accepts an empty array", () => {
    expect(parseExorcisms([])).toEqual([]);
  });
});
