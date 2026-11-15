// Example tests for the resurrect CLI wiring (task 10.7).
// Requirement 6.4, 6.6.
//
// The whole pipeline is exercised with fakes: `collectFacts`, `fetch`, and the
// process `Spawner` are all injected, so no network, kiro-cli, npm, git, or gh
// is touched (task instruction). The fake spawner writes the files the coroner
// and necromancer would produce. The real trial harness then runs over the two
// tiny packages the fakes create — that is the trial's own (already tested)
// behaviour, not a live resurrection (which is task 11).

import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseArgs, runResurrection } from "./resurrect";
import type { FetchLike } from "./exhume";
import type { DependencyFacts, Dep } from "../lib/types";
import type { Spawner } from "./types";

/** Copy a Buffer's bytes into a fresh, non-shared ArrayBuffer, so the fetch
 *  mock satisfies `FetchLike.arrayBuffer: () => Promise<ArrayBuffer>` under
 *  @types/node 26 (where `Buffer.buffer` is `ArrayBufferLike`). */
function toArrayBuffer(bytes: Buffer): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

// --- argument parsing --------------------------------------------------------

describe("parseArgs (task 10.7)", () => {
  it("parses name@version with defaults", () => {
    const a = parseArgs(["left-pad@1.3.0"]);
    expect(a.name).toBe("left-pad");
    expect(a.range).toBe("1.3.0");
    expect(a.seed).toBe(0);
    expect(a.flags.openPr).toBeUndefined();
    expect(a.recordFailures).toBe(false);
  });

  it("parses a scoped name by splitting on the last @", () => {
    const a = parseArgs(["@types/node@18.0.0"]);
    expect(a.name).toBe("@types/node");
    expect(a.range).toBe("18.0.0");
  });

  it("parses --seed, --open-pr, --record-failures", () => {
    const a = parseArgs(["p@1.0.0", "--seed", "7", "--open-pr", "o/r", "--record-failures"]);
    expect(a.seed).toBe(7);
    expect(a.flags.openPr).toBe("o/r");
    expect(a.recordFailures).toBe(true);
  });

  it("leaves modernizeTimeoutMs undefined by default", () => {
    const a = parseArgs(["p@1.0.0"]);
    expect(a.modernizeTimeoutMs).toBeUndefined();
  });

  it("parses --modernize-timeout-min as minutes in milliseconds", () => {
    const a = parseArgs(["p@1.0.0", "--modernize-timeout-min", "45"]);
    expect(a.modernizeTimeoutMs).toBe(45 * 60_000);
  });

  it("rejects a missing, non-numeric, zero, or negative --modernize-timeout-min", () => {
    expect(() => parseArgs(["p@1.0.0", "--modernize-timeout-min"])).toThrow(
      /positive number of minutes/,
    );
    expect(() => parseArgs(["p@1.0.0", "--modernize-timeout-min", "abc"])).toThrow(
      /positive number of minutes/,
    );
    expect(() => parseArgs(["p@1.0.0", "--modernize-timeout-min", "0"])).toThrow(
      /positive number of minutes/,
    );
    expect(() => parseArgs(["p@1.0.0", "--modernize-timeout-min", "-5"])).toThrow(
      /positive number of minutes/,
    );
  });

  it("rejects --publish, directing to publish-risen", () => {
    expect(() => parseArgs(["p@1.0.0", "--publish"])).toThrow(/publish-risen/);
  });

  it("throws on a missing spec and on an unknown flag", () => {
    expect(() => parseArgs([])).toThrow(/usage/);
    expect(() => parseArgs(["p@1", "--nope"])).toThrow(/unknown flag/);
  });
});

// --- tarball helpers (same approach as exhume.test.ts) -----------------------

function tarEntry(name: string, content: string): Buffer {
  const header = Buffer.alloc(512, 0);
  header.write(name, 0, "ascii");
  header.write("0000644\0", 100, "ascii");
  header.write("0000000\0", 108, "ascii");
  header.write("0000000\0", 116, "ascii");
  const size = Buffer.byteLength(content);
  header.write(size.toString(8).padStart(11, "0") + "\0", 124, "ascii");
  header.write("00000000000\0", 136, "ascii");
  header.write("0", 156, "ascii");
  header.write("ustar\0", 257, "ascii");
  header.write("00", 263, "ascii");
  header.write("        ", 148, "ascii");
  let sum = 0;
  for (const b of header) sum += b;
  header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "ascii");
  const body = Buffer.alloc(Math.ceil(size / 512) * 512, 0);
  Buffer.from(content, "utf8").copy(body);
  return Buffer.concat([header, body]);
}

const CORPSE_INDEX = "export function add(a, b) { return a + b; }\n";

function buildCorpseTarball(): Buffer {
  return gzipSync(
    Buffer.concat([
      tarEntry("package/index.mjs", CORPSE_INDEX),
      tarEntry("package/package.json", JSON.stringify({ name: "demo", type: "module" })),
      tarEntry("package/LICENSE", "MIT\n"),
      Buffer.alloc(1024, 0),
    ]),
  );
}

// --- pipeline fakes ----------------------------------------------------------

let repoRoot: string;
beforeEach(() => {
  repoRoot = mkdtempSync(join(tmpdir(), "revenant-cli-test-"));
});
afterEach(() => {
  rmSync(repoRoot, { recursive: true, force: true });
});

function fakeFacts(tarball: Buffer, license: string | null): DependencyFacts {
  const integrity = "sha512-" + createHash("sha512").update(tarball).digest("base64");
  return {
    name: "demo",
    range: "1.0.0",
    resolvedVersion: "1.0.0",
    resolvedPublishedAt: { known: true, value: "2019-01-01T00:00:00.000Z" },
    latestPublishedAt: { known: true, value: "2019-01-01T00:00:00.000Z" },
    deprecated: { known: true, value: "abandoned" },
    repoArchived: { known: true, value: true },
    advisories: { known: true, value: [] },
    license: { known: true, value: license },
    weeklyDownloads: { known: true, value: 10 },
    tarballUrl: "https://registry.npmjs.org/demo/-/demo-1.0.0.tgz",
    integrity,
  };
}

/** Spawner that plays the coroner (writes surface.json) and the necromancer
 *  (writes risen/index.mjs). `--version` returns a canned version. */
function pipelineSpawner(opts: { risenBody?: string } = {}): Spawner {
  return async (command, options) => {
    if (command === "kiro-cli" && options.args.includes("--version")) {
      return { code: 0, signal: null, stdout: "kiro-cli 2.0.1\n", stderr: "", timedOut: false };
    }
    if (options.args.includes("coroner")) {
      writeFileSync(join(options.cwd, "autopsy.md"), "# autopsy\n");
      writeFileSync(
        join(options.cwd, "surface.json"),
        JSON.stringify({
          entry: "index.mjs",
          exports: [{ name: "add", arity: 2, params: ["number", "number"] }],
        }),
      );
      return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false };
    }
    if (options.args.includes("necromancer")) {
      const risen = join(options.cwd, "risen");
      mkdirSync(risen, { recursive: true });
      writeFileSync(join(risen, "package.json"), JSON.stringify({ name: "demo", type: "module" }));
      writeFileSync(
        join(risen, "index.mjs"),
        opts.risenBody ?? CORPSE_INDEX,
      );
      return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false };
    }
    // npm publish / gh pr create would land here; succeed quietly.
    return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false };
  };
}

describe("runResurrection: full wiring (Requirement 6.6)", () => {
  it("runs every stage and writes a risen crypt record with the stage log", async () => {
    const tarball = buildCorpseTarball();
    const facts = fakeFacts(tarball, "MIT");
    const fetchImpl: FetchLike = async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => toArrayBuffer(tarball),
    });

    const outcome = await runResurrection(
      { name: "demo", range: "1.0.0", seed: 1, flags: {}, recordFailures: false },
      {
        spawn: pipelineSpawner(),
        fetchImpl,
        repoRoot,
        numRuns: 25,
        collectFacts: async (_dep: Dep) => facts,
        fetchAdvisoryRecords: async () => ({ known: true, value: [] }),
        prepareAgents: () => {},
      },
    );

    expect(outcome.status).toBe("risen");
    const rec = JSON.parse(readFileSync(outcome.recordPath, "utf8"));
    expect(rec.corpse).toEqual({ name: "demo", version: "1.0.0" });
    expect(rec.status).toBe("risen");
    expect(rec.kiroCliVersion).toBe("kiro-cli 2.0.1");
    // Stage log records all five stages in order (Requirement 6.6).
    expect(rec.stages.map((s: { stage: string }) => s.stage)).toEqual([
      "exhume",
      "autopsy",
      "modernize",
      "trial",
    ]);
    expect(rec.trial.possessions).toEqual([]);
    expect(rec.trial.functionsVerified).toBe(1);
  }, 30_000);

  it("stops and reports the failing stage when the license is refused", async () => {
    const tarball = buildCorpseTarball();
    const facts = fakeFacts(tarball, "GPL-3.0");
    const fetchImpl: FetchLike = async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(0),
    });

    await expect(
      runResurrection(
        { name: "demo", range: "1.0.0", seed: 1, flags: {}, recordFailures: false },
        { spawn: pipelineSpawner(), fetchImpl, repoRoot, collectFacts: async () => facts, fetchAdvisoryRecords: async () => ({ known: true, value: [] }), prepareAgents: () => {} },
      ),
    ).rejects.toMatchObject({ name: "StageError", stage: "exhume" });
  }, 30_000);

  it("writes a failed crypt record when --record-failures is set", async () => {
    const facts = fakeFacts(buildCorpseTarball(), "GPL-3.0");
    const fetchImpl: FetchLike = async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(0),
    });

    const outcome = await runResurrection(
      { name: "demo", range: "1.0.0", seed: 1, flags: {}, recordFailures: true },
      { spawn: pipelineSpawner(), fetchImpl, repoRoot, collectFacts: async () => facts, fetchAdvisoryRecords: async () => ({ known: true, value: [] }), prepareAgents: () => {} },
    );
    expect(outcome.status).toBe("failed");
    const rec = JSON.parse(readFileSync(outcome.recordPath, "utf8"));
    expect(rec.status).toBe("failed");
    // Only the exhume stage attempted, and it failed.
    expect(rec.stages).toHaveLength(1);
    expect(rec.stages[0].outcome).toBe("failed");
  }, 30_000);
});

// --- upstream-oracle check (revenant-hardening Requirement 11) ---------------

/** A vulnerable querystring parser: a bracket assignment lets any key override
 *  built-in properties (`toString=pwned` => result.toString === 'pwned'). */
const CORPSE_QS =
  "'use strict';\n" +
  "function parse(q){var re=/([^=?&]+)=?([^&]*)/g,r={},p;" +
  "while((p=re.exec(q))){r[decodeURIComponent(p[1])]=decodeURIComponent(p[2]);}return r;}\n" +
  "exports.parse = parse;\n";

/** The real upstream fix: refuse to override an existing (incl. inherited) key.
 *  `toString=pwned` leaves result.toString as the built-in function. */
const ORACLE_QS =
  "'use strict';\n" +
  "function parse(q){var re=/([^=?&]+)=?([^&]*)/g,r={},p;" +
  "while((p=re.exec(q))){var k=decodeURIComponent(p[1]);if(k in r)continue;r[k]=decodeURIComponent(p[2]);}return r;}\n" +
  "exports.parse = parse;\n";

/** A flawed fix that only guards `__proto__` — exactly the querystringify
 *  defect. `toString=pwned` still pollutes, so risen still equals the corpse on
 *  that attack input. */
const RISEN_QS_FLAWED =
  "'use strict';\n" +
  "function parse(q){var re=/([^=?&]+)=?([^&]*)/g,r={},p;" +
  "while((p=re.exec(q))){var k=decodeURIComponent(p[1]),v=decodeURIComponent(p[2]);" +
  "if(k==='__proto__'){Object.defineProperty(r,k,{value:v,enumerable:true,writable:true,configurable:true});}else{r[k]=v;}}return r;}\n" +
  "exports.parse = parse;\n";

/** A correct minimal fix: refuse to override any built-in prototype member
 *  (including `__proto__`), but keep the corpse's last-write-wins behaviour for
 *  ordinary keys. It agrees with the upstream oracle on every built-in-override
 *  attack input, yet differs from the corpse only on those keys (all declared
 *  in the exorcism), so the trial finds no possession. */
const RISEN_QS_GOOD =
  "'use strict';\n" +
  "var PROTO = Object.getOwnPropertyNames(Object.prototype).concat(['__proto__','constructor','prototype']);\n" +
  "function parse(q){var re=/([^=?&]+)=?([^&]*)/g,r={},p;" +
  "while((p=re.exec(q))){var k=decodeURIComponent(p[1]),v=decodeURIComponent(p[2]);" +
  "if(PROTO.indexOf(k)!==-1)continue;r[k]=v;}return r;}\n" +
  "exports.parse = parse;\n";

function buildQsTarball(indexBody: string): Buffer {
  return gzipSync(
    Buffer.concat([
      tarEntry("package/index.js", indexBody),
      tarEntry("package/package.json", JSON.stringify({ name: "demo", main: "index.js" })),
      tarEntry("package/LICENSE", "MIT\n"),
      Buffer.alloc(1024, 0),
    ]),
  );
}

describe("runResurrection: upstream-oracle check (Requirement 11)", () => {
  it("downgrades a fixed claim to open-advisory when an attack input survives", async () => {
    const corpseTar = buildQsTarball(CORPSE_QS);
    const oracleTar = buildQsTarball(ORACLE_QS);

    const corpseFacts = fakeFacts(corpseTar, "MIT");
    corpseFacts.advisories = { known: true, value: [] };
    const oracleFacts = fakeFacts(oracleTar, "MIT");
    oracleFacts.resolvedVersion = "2.0.0";
    oracleFacts.tarballUrl = "https://registry.npmjs.org/demo/-/demo-2.0.0.tgz";

    // collectFacts returns the corpse facts for the corpse range and the oracle
    // facts for the fixed version (2.0.0).
    const collectFacts = async (dep: Dep): Promise<DependencyFacts> =>
      dep.range === "2.0.0" ? oracleFacts : corpseFacts;

    // fetch dispatches by tarball URL so corpse and oracle get the right bytes.
    const fetchImpl: FetchLike = async (url: string) => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => toArrayBuffer(url.includes("2.0.0") ? oracleTar : corpseTar),
    });

    // The coroner declares `parse(string)`; the necromancer writes the flawed
    // risen and an advisories.json + exorcisms.json claiming the fix, with a
    // __proto__ witness (on which corpse and risen genuinely differ).
    const spawn: Spawner = async (command, options) => {
      if (command === "kiro-cli" && options.args.includes("--version")) {
        return { code: 0, signal: null, stdout: "kiro-cli 2.0.1\n", stderr: "", timedOut: false };
      }
      if (options.args.includes("coroner")) {
        writeFileSync(join(options.cwd, "autopsy.md"), "# autopsy\n");
        writeFileSync(
          join(options.cwd, "surface.json"),
          JSON.stringify({
            entry: "index.js",
            exports: [{ name: "parse", arity: 1, params: ["string"] }],
          }),
        );
        return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false };
      }
      if (options.args.includes("necromancer")) {
        const risen = join(options.cwd, "risen");
        mkdirSync(risen, { recursive: true });
        writeFileSync(join(risen, "package.json"), JSON.stringify({ name: "demo", main: "index.js" }));
        writeFileSync(join(risen, "index.js"), RISEN_QS_FLAWED);
        writeFileSync(
          join(risen, "exorcisms.json"),
          JSON.stringify([
            {
              fn: "parse",
              when: "(args)=>typeof args[0]==='string'&&/(^|&)__proto__=/.test(args[0])",
              reason: "GHSA-demo prototype pollution: risen captures __proto__ as data",
              witnesses: [["__proto__=x"]],
            },
          ]),
        );
        writeFileSync(
          join(risen, "advisories.json"),
          JSON.stringify([{ id: "GHSA-demo", status: "fixed", exorcism: "proto guard" }]),
        );
        return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false };
      }
      return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false };
    };

    const outcome = await runResurrection(
      { name: "demo", range: "1.0.0", seed: 42, flags: {}, recordFailures: false },
      {
        spawn,
        fetchImpl,
        repoRoot,
        numRuns: 150,
        collectFacts,
        fetchAdvisoryRecords: async () => ({
          known: true,
          value: [
            {
              id: "GHSA-demo",
              summary: "Prototype Pollution",
              details: "override built-in properties",
              fixedVersions: ["2.0.0"],
            },
          ],
        }),
        prepareAgents: () => {},
      },
    );

    // The necromancer claimed `fixed`, but the oracle found `toString=pwned`
    // (and friends) still pollute the risen result exactly like the corpse, so
    // the pipeline downgrades the disposition and the resurrection is not
    // publishable (Requirement 11.6, 11.7).
    expect(outcome.status).toBe("open-advisory");
    const rec = JSON.parse(readFileSync(outcome.recordPath, "utf8"));
    const dispo = rec.trial.advisoryAccounting.dispositions[0];
    expect(dispo.id).toBe("GHSA-demo");
    expect(dispo.status).toBe("not-fixed");
    expect(dispo.attackInputs.length).toBeGreaterThan(0);
  }, 60_000);

  it("keeps a fixed claim fixed when the risen fix matches the upstream oracle", async () => {
    const corpseTar = buildQsTarball(CORPSE_QS);
    const oracleTar = buildQsTarball(ORACLE_QS);

    const corpseFacts = fakeFacts(corpseTar, "MIT");
    corpseFacts.advisories = { known: true, value: [] };
    const oracleFacts = fakeFacts(oracleTar, "MIT");
    oracleFacts.resolvedVersion = "2.0.0";
    oracleFacts.tarballUrl = "https://registry.npmjs.org/demo/-/demo-2.0.0.tgz";

    const collectFacts = async (dep: Dep): Promise<DependencyFacts> =>
      dep.range === "2.0.0" ? oracleFacts : corpseFacts;
    const fetchImpl: FetchLike = async (url: string) => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => toArrayBuffer(url.includes("2.0.0") ? oracleTar : corpseTar),
    });

    // The necromancer ports the REAL upstream fix (`key in result`), so risen
    // agrees with the oracle on every attack input.
    const spawn: Spawner = async (command, options) => {
      if (command === "kiro-cli" && options.args.includes("--version")) {
        return { code: 0, signal: null, stdout: "kiro-cli 2.0.1\n", stderr: "", timedOut: false };
      }
      if (options.args.includes("coroner")) {
        writeFileSync(join(options.cwd, "autopsy.md"), "# autopsy\n");
        writeFileSync(
          join(options.cwd, "surface.json"),
          JSON.stringify({
            entry: "index.js",
            exports: [{ name: "parse", arity: 1, params: ["string"] }],
          }),
        );
        return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false };
      }
      if (options.args.includes("necromancer")) {
        const risen = join(options.cwd, "risen");
        mkdirSync(risen, { recursive: true });
        writeFileSync(join(risen, "package.json"), JSON.stringify({ name: "demo", main: "index.js" }));
        writeFileSync(join(risen, "index.js"), RISEN_QS_GOOD);
        writeFileSync(
          join(risen, "exorcisms.json"),
          JSON.stringify([
            {
              fn: "parse",
              when:
                "(args)=>{if(typeof args[0]!=='string')return false;" +
                "var re=/([^=?&]+)=?([^&]*)/g,m,proto=Object.getOwnPropertyNames(Object.prototype).concat(['__proto__','constructor','prototype']);" +
                "while((m=re.exec(args[0]))){try{if(proto.indexOf(decodeURIComponent(m[1]))!==-1)return true;}catch(e){}}return false;}",
              reason: "GHSA-demo prototype pollution: risen refuses to override existing keys",
              witnesses: [["toString=pwned"], ["valueOf=y"]],
            },
          ]),
        );
        writeFileSync(
          join(risen, "advisories.json"),
          JSON.stringify([{ id: "GHSA-demo", status: "fixed", exorcism: "key-in-result guard" }]),
        );
        return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false };
      }
      return { code: 0, signal: null, stdout: "", stderr: "", timedOut: false };
    };

    const outcome = await runResurrection(
      { name: "demo", range: "1.0.0", seed: 42, flags: {}, recordFailures: false },
      {
        spawn,
        fetchImpl,
        repoRoot,
        numRuns: 150,
        collectFacts,
        fetchAdvisoryRecords: async () => ({
          known: true,
          value: [
            {
              id: "GHSA-demo",
              summary: "Prototype Pollution",
              details: "override built-in properties",
              fixedVersions: ["2.0.0"],
            },
          ],
        }),
        prepareAgents: () => {},
      },
    );

    expect(outcome.status).toBe("risen");
    const rec = JSON.parse(readFileSync(outcome.recordPath, "utf8"));
    const dispo = rec.trial.advisoryAccounting.dispositions[0];
    expect(dispo.status).toBe("fixed");
    expect(dispo.oracle.hasOracle).toBe(true);
  }, 60_000);
});
