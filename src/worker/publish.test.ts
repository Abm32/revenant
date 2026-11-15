// Example tests for the publish-risen pure core (revenant-hardening task 17.1).
// See .kiro/specs/revenant-hardening/requirements.md Requirement 16.
//
// These tests exercise every gate and helper with plain data. No test reaches
// the registry and no test runs `npm publish`; the orchestration test uses a
// fake spawner.

import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Spawner, SpawnResult } from "./types";
import {
  METADATA_FILES,
  outcomesAgree,
  packAllowed,
  parsePublishArgs,
  parseTarget,
  publishGates,
  publishRisen,
  resolveEntry,
  resolveScope,
  scopedName,
  scopedNameWithVersion,
  shippedFiles,
  smokeMismatches,
  stagedManifest,
  stagedReadme,
  type FileMap,
  type PublishGateInput,
  type PublishRecordView,
  type SmokeSample,
} from "./publish";

function record(overrides: Partial<PublishRecordView> = {}): PublishRecordView {
  return {
    corpse: { name: "querystringify", version: "0.0.4" },
    risen: { source: "crypt/querystringify@0.0.4/risen", publishedAs: null },
    status: "risen",
    trial: {
      functionsVerified: 2,
      functionsUnverified: 0,
      inputsRun: 400,
      possessions: [],
      exorcisms: [{ fn: "parse" }],
    },
    ...overrides,
  };
}

function gateInput(overrides: Partial<PublishGateInput> = {}): PublishGateInput {
  return {
    record: record(),
    corpseLicense: "MIT",
    licensePresent: true,
    ritualTotals: {
      functionsVerified: 2,
      functionsUnverified: 0,
      inputsRun: 400,
      possessions: 0,
      exorcisms: 1,
    },
    alreadyOnRegistry: false,
    ...overrides,
  };
}

describe("scopedName", () => {
  it("scopes an unscoped corpse name", () => {
    expect(scopedName("@abhimanyurb", "querystringify")).toBe("@abhimanyurb/querystringify");
  });
  it("strips an existing scope and re-scopes", () => {
    expect(scopedName("@me", "@old/pkg")).toBe("@me/pkg");
  });
  it("refuses an empty, unprefixed, or slashed scope", () => {
    expect(() => scopedName("", "p")).toThrow();
    expect(() => scopedName("me", "p")).toThrow();
    expect(() => scopedName("@me/x", "p")).toThrow();
  });
  it("never yields the unscoped corpse name", () => {
    const n = scopedName("@me", "querystringify");
    expect(n).not.toBe("querystringify");
    expect(n.startsWith("@me/")).toBe(true);
  });
  it("appends the version", () => {
    expect(scopedNameWithVersion("@me", "flatten", "1.0.3")).toBe("@me/flatten@1.0.3");
  });
});

describe("resolveScope", () => {
  it("prefers the flag", () => {
    expect(resolveScope("@flag", { NPM_SCOPE: "@env" })).toBe("@flag");
  });
  it("falls back to NPM_SCOPE", () => {
    expect(resolveScope(null, { NPM_SCOPE: "@env" })).toBe("@env");
  });
  it("is null when neither is set", () => {
    expect(resolveScope(null, {})).toBeNull();
    expect(resolveScope("  ", {})).toBeNull();
  });
});

describe("publishGates", () => {
  it("allows a clean risen record with every gate satisfied", () => {
    const r = publishGates(gateInput());
    expect(r.allowed).toBe(true);
    expect(r.refusals).toEqual([]);
  });

  it("refuses a possessed record", () => {
    const r = publishGates(gateInput({ record: record({ status: "possessed" }) }));
    expect(r.allowed).toBe(false);
    expect(r.refusals.join(" ")).toMatch(/possessed|not 'risen'|refuses/);
  });

  it("refuses an open-advisory record", () => {
    const r = publishGates(gateInput({ record: record({ status: "open-advisory" }) }));
    expect(r.allowed).toBe(false);
  });

  it("refuses a non-permissive license", () => {
    const r = publishGates(gateInput({ corpseLicense: "GPL-3.0" }));
    expect(r.allowed).toBe(false);
    expect(r.refusals.join(" ")).toMatch(/does not permit redistribution/);
  });

  it("refuses a missing LICENSE file", () => {
    const r = publishGates(gateInput({ licensePresent: false }));
    expect(r.allowed).toBe(false);
    expect(r.refusals.join(" ")).toMatch(/no LICENSE file/);
  });

  it("refuses when the ritual totals disagree with the record", () => {
    const r = publishGates(
      gateInput({
        ritualTotals: {
          functionsVerified: 2,
          functionsUnverified: 0,
          inputsRun: 999,
          possessions: 0,
          exorcisms: 1,
        },
      }),
    );
    expect(r.allowed).toBe(false);
    expect(r.refusals.join(" ")).toMatch(/ritual totals disagree/);
  });

  it("refuses a missing ritual log", () => {
    const r = publishGates(gateInput({ ritualTotals: null }));
    expect(r.allowed).toBe(false);
    expect(r.refusals.join(" ")).toMatch(/ritual.json is missing/);
  });

  it("refuses a record already published", () => {
    const r = publishGates(
      gateInput({ record: record({ risen: { source: "x", publishedAs: "@me/q@0.0.4" } }) }),
    );
    expect(r.allowed).toBe(false);
    expect(r.refusals.join(" ")).toMatch(/already published/);
  });

  it("refuses when the name is already on the registry", () => {
    const r = publishGates(gateInput({ alreadyOnRegistry: true }));
    expect(r.allowed).toBe(false);
    expect(r.refusals.join(" ")).toMatch(/already present on the registry/);
  });

  it("refuses when the registry could not be reached", () => {
    const r = publishGates(gateInput({ alreadyOnRegistry: null }));
    expect(r.allowed).toBe(false);
    expect(r.refusals.join(" ")).toMatch(/could not reach the registry/);
  });
});

describe("stagedManifest", () => {
  const manifest = stagedManifest(
    "@me",
    { name: "querystringify", version: "0.0.4" },
    { author: "Arnout Kazemier", license: "MIT", keywords: ["qs"], description: "d" },
    "git+https://github.com/Abm32/revenant.git",
    {
      corpse: { name: "querystringify", version: "0.0.4" },
      seed: 42,
      kiroCliVersion: "kiro-cli 2.0.1",
      inputsRun: 400,
      functionsVerified: 2,
      advisoriesFixed: 1,
      trialReportUrl: "https://example/trial",
    },
    ["index.js", "index.d.ts", "LICENSE", "README.md", "package.json"],
  );

  it("uses the scoped name and corpse version", () => {
    expect(manifest.name).toBe("@me/querystringify");
    expect(manifest.version).toBe("0.0.4");
  });
  it("preserves author, license, keywords, description", () => {
    expect(manifest.author).toBe("Arnout Kazemier");
    expect(manifest.license).toBe("MIT");
    expect(manifest.keywords).toEqual(["qs"]);
    expect(manifest.description).toBe("d");
  });
  it("points repository at this repo with the crypt directory", () => {
    expect(manifest.repository).toMatchObject({
      directory: "crypt/querystringify@0.0.4/risen",
    });
  });
  it("sets public publishConfig and a computed files set", () => {
    expect(manifest.publishConfig).toEqual({ access: "public" });
    expect(manifest.files).toContain("index.js");
    expect(manifest.files).toContain("index.d.ts");
    // package.json is always included by npm and dropped from the list.
    expect(manifest.files).not.toContain("package.json");
  });
  it("records provenance under revenant", () => {
    expect(manifest.revenant).toMatchObject({
      seed: 42,
      inputsRun: 400,
      functionsVerified: 2,
      advisoriesFixed: 1,
    });
  });
});

describe("stagedReadme", () => {
  const readme = stagedReadme({
    scope: "@me",
    corpse: { name: "querystringify", version: "0.0.4" },
    originalAuthor: "Arnout Kazemier",
    license: "MIT",
    inputsRun: 400,
    functionsVerified: 2,
    functionsUnverified: 0,
    advisoriesFixed: 1,
    advisoriesHow: "checked against the upstream fix",
    exorcisms: [{ fn: "parse", reason: "proto guard" }],
    ritualUrl: "https://example/ritual",
    trialReportUrl: "https://example/trial",
  });

  it("states it is not affiliated with the original authors", () => {
    expect(readme).toMatch(/not affiliated with the original authors/i);
  });
  it("credits the original author and license", () => {
    expect(readme).toContain("Arnout Kazemier");
    expect(readme).toContain("MIT");
  });
  it("shows the version-pinned overrides snippet", () => {
    expect(readme).toContain("npm:@me/querystringify@0.0.4");
  });
  it("lists the declared exorcisms and links", () => {
    expect(readme).toContain("proto guard");
    expect(readme).toContain("https://example/ritual");
    expect(readme).toContain("https://example/trial");
  });
});

describe("packAllowed", () => {
  const allowed = ["index.js", "index.d.ts", "package.json", "README.md", "LICENSE"];
  it("allows exactly the computed set", () => {
    const r = packAllowed(allowed.map((f) => `package/${f}`), allowed);
    expect(r.allowed).toBe(true);
    expect(r.offenders).toEqual([]);
  });
  it("refuses a file outside the computed set like test/index.js", () => {
    const r = packAllowed(["package/index.js", "package/test/index.js"], allowed);
    expect(r.allowed).toBe(false);
    expect(r.offenders).toContain("test/index.js");
  });
});

describe("shippedFiles / resolveEntry", () => {
  it("follows the entry's relative require closure (querystring crypt layout)", () => {
    // Built from the committed crypt/querystring@0.2.1/risen layout: index.js
    // requires ./decode and ./encode; each has a sibling .d.ts; test/ must be
    // excluded. This is exactly the case the fixed allowlist got wrong.
    const map: FileMap = {
      "index.js":
        "'use strict';\nexports.decode = require('./decode');\nexports.encode = require('./encode');\n",
      "decode.js": "module.exports = function decode() {};\n",
      "encode.js": "module.exports = function encode() {};\n",
      "index.d.ts": 'import d from "./decode";\nimport e from "./encode";\n',
      "decode.d.ts": "declare function decode(): void;\nexport = decode;\n",
      "encode.d.ts": "declare function encode(): void;\nexport = encode;\n",
      "package.json": "{}",
      "README.md": "# qs",
      "LICENSE": "MIT",
      "RESURRECTION.md": "risen",
      "advisories.json": "[]",
      "CHANGELOG.md": "changes",
      "test/index.js": "require('../index.js');\n",
      "test/querystring.test.js": "test();\n",
    };
    const files = shippedFiles(map, "index.js");
    expect(files).toEqual([
      "LICENSE",
      "README.md",
      "RESURRECTION.md",
      "advisories.json",
      "decode.d.ts",
      "decode.js",
      "encode.d.ts",
      "encode.js",
      "index.d.ts",
      "index.js",
      "package.json",
    ]);
    // The decode/encode local deps that the fixed allowlist dropped are shipped.
    expect(files).toContain("decode.js");
    expect(files).toContain("encode.js");
    // Nothing from the test tree, and not the non-metadata CHANGELOG.md.
    expect(files.some((f) => f.startsWith("test/"))).toBe(false);
    expect(files).not.toContain("CHANGELOG.md");
  });

  it("defaults main to index.js and resolves a directory index", () => {
    const map: FileMap = {
      "index.js": "require('./lib');\n",
      "lib/index.js": "module.exports = 1;\n",
      "package.json": "{}",
    };
    expect(resolveEntry(map, undefined)).toBe("index.js");
    expect(shippedFiles(map, undefined)).toEqual(["index.js", "lib/index.js", "package.json"]);
  });

  it("honours a non-default main and bundles only its closure", () => {
    const map: FileMap = {
      "dist/main.cjs": "const h = require('./helper');\n",
      "dist/helper.cjs": "module.exports = 1;\n",
      "index.js": "require('./orphan');\n",
      "orphan.js": "module.exports = 2;\n",
      "LICENSE": "MIT",
    };
    const files = shippedFiles(map, "dist/main.cjs");
    expect(files).toEqual(["LICENSE", "dist/helper.cjs", "dist/main.cjs"]);
    // index.js/orphan.js are not reachable from the chosen entry.
    expect(files).not.toContain("index.js");
    expect(files).not.toContain("orphan.js");
  });

  it("ignores bare specifiers and never ships node_modules or dotfiles", () => {
    const map: FileMap = {
      "index.js": "require('lodash');\nrequire('./local');\nrequire('fs');\n",
      "local.js": "module.exports = 1;\n",
      "node_modules/lodash/index.js": "module.exports = {};\n",
      ".secret.js": "module.exports = 'nope';\n",
      "package.json": "{}",
    };
    const files = shippedFiles(map, "index.js");
    expect(files).toEqual(["index.js", "local.js", "package.json"]);
    expect(files.some((f) => f.includes("node_modules"))).toBe(false);
    expect(files.some((f) => f.startsWith("."))).toBe(false);
  });

  it("never follows a require that escapes the root", () => {
    const map: FileMap = {
      "index.js": "require('../../etc/passwd');\nrequire('./ok');\n",
      "ok.js": "module.exports = 1;\n",
    };
    const files = shippedFiles(map, "index.js");
    expect(files).toEqual(["index.js", "ok.js"]);
  });

  it("returns only metadata when the entry does not resolve", () => {
    const map: FileMap = { "README.md": "# x", "LICENSE": "MIT" };
    expect(shippedFiles(map, "index.js")).toEqual(["LICENSE", "README.md"]);
  });

  it("exposes the fixed metadata set", () => {
    expect(METADATA_FILES).toContain("RESURRECTION.md");
    expect(METADATA_FILES).toContain("exorcisms.json");
  });
});

describe("outcomesAgree / smokeMismatches", () => {
  it("agrees on deeply-equal return values", () => {
    expect(outcomesAgree({ kind: "return", value: { a: 1 } }, { kind: "return", value: { a: 1 } })).toBe(true);
  });
  it("disagrees on different values or kinds", () => {
    expect(outcomesAgree({ kind: "return", value: 1 }, { kind: "return", value: 2 })).toBe(false);
    expect(outcomesAgree({ kind: "return", value: 1 }, { kind: "throw", errorClass: "E" })).toBe(false);
  });
  it("reports only the mismatching samples", () => {
    const samples: SmokeSample[] = [
      { fn: "a", input: [], recorded: { kind: "return", value: 1 }, observed: { kind: "return", value: 1 } },
      { fn: "b", input: [], recorded: { kind: "return", value: 1 }, observed: { kind: "return", value: 2 } },
    ];
    const bad = smokeMismatches(samples);
    expect(bad).toHaveLength(1);
    expect(bad[0]!.fn).toBe("b");
  });
});

describe("parseTarget / parsePublishArgs", () => {
  it("splits name@version on the last @", () => {
    expect(parseTarget("querystringify@0.0.4")).toEqual({ name: "querystringify", version: "0.0.4" });
    expect(parseTarget("@scope/pkg@1.2.3")).toEqual({ name: "@scope/pkg", version: "1.2.3" });
  });
  it("defaults to a dry run and reads --scope/--execute", () => {
    const a = parsePublishArgs(["flatten@1.0.3", "--scope", "@me"]);
    expect(a).toEqual({ target: "flatten@1.0.3", scope: "@me", execute: false });
    const b = parsePublishArgs(["flatten@1.0.3", "--scope=@me", "--execute"]);
    expect(b.execute).toBe(true);
    expect(b.scope).toBe("@me");
  });
  it("throws without a target", () => {
    expect(() => parsePublishArgs(["--scope", "@me"])).toThrow(/missing target/);
  });
});

describe("publishRisen orchestration (dry run, fake spawner)", () => {
  function ok(stdout = ""): SpawnResult {
    return { code: 0, signal: null, stdout, stderr: "", timedOut: false };
  }

  /** Build a minimal crypt fixture: record.json, ritual.json, risen/ dir. */
  function fixture(): { repoRoot: string; cryptDir: string } {
    const repoRoot = mkdtempSync(join(tmpdir(), "revenant-publish-"));
    const cryptDir = join(repoRoot, "crypt", "flatten@1.0.3");
    const risen = join(cryptDir, "risen");
    mkdirSync(risen, { recursive: true });
    writeFileSync(
      join(risen, "package.json"),
      JSON.stringify({ name: "flatten", version: "1.0.3", license: "MIT", main: "index.js", author: "Josh" }),
    );
    writeFileSync(join(risen, "index.js"), "module.exports = function () { return []; };\n");
    writeFileSync(join(risen, "LICENSE"), "MIT License\n");
    const trial = {
      seed: 42,
      isolation: "child-process",
      functionsVerified: 1,
      functionsUnverified: 0,
      inputsRun: 200,
      possessions: [],
      exorcisms: [],
      unverifiedSurface: [],
      groundTruthExports: [{ name: "default", arity: 1 }],
    };
    writeFileSync(
      join(cryptDir, "record.json"),
      JSON.stringify({
        corpse: { name: "flatten", version: "1.0.3" },
        risen: { source: "crypt/flatten@1.0.3/risen", publishedAs: null },
        status: "risen",
        stages: [],
        trial,
        kiroCliVersion: "kiro-cli 2.0.1",
      }),
    );
    writeFileSync(
      join(cryptDir, "ritual.json"),
      JSON.stringify([
        { type: "run-started", t: 0, corpse: { name: "flatten", version: "1.0.3" }, seed: 42 },
        {
          type: "trial-input",
          t: 1,
          fn: "default",
          index: 0,
          input: [[1, [2]]],
          corpse: { kind: "return", value: [1, 2] },
          risen: { kind: "return", value: [1, 2] },
          agree: true,
        },
        {
          type: "run-finished",
          t: 2,
          status: "risen",
          seed: 42,
          kiroCliVersion: "kiro-cli 2.0.1",
          sampled: false,
          totals: {
            functionsVerified: 1,
            functionsUnverified: 0,
            inputsRun: 200,
            possessions: 0,
            exorcisms: 0,
            advisories: 0,
          },
        },
      ]),
    );
    return { repoRoot, cryptDir };
  }

  /** A fake spawner: npm view -> 404 (not taken); pack --dry-run/pack -> an
   *  allowlisted file list; install -> ok; node smoke runner -> the recorded
   *  outcome; npm publish -> MUST NOT be called on a dry run. */
  function fakeSpawner(onPublish: () => void): Spawner {
    return async (command, options) => {
      if (command === "npm" && options.args[0] === "view") {
        return { code: 1, signal: null, stdout: "", stderr: "E404 not found", timedOut: false };
      }
      if (command === "npm" && options.args[0] === "pack" && options.args.includes("--dry-run")) {
        return ok(
          JSON.stringify([
            {
              size: 512,
              files: [{ path: "index.js" }, { path: "package.json" }, { path: "LICENSE" }],
            },
          ]),
        );
      }
      if (command === "npm" && options.args[0] === "pack") {
        return ok(JSON.stringify([{ filename: "flatten-1.0.3.tgz" }]));
      }
      if (command === "npm" && options.args[0] === "install") {
        return ok();
      }
      if (command === "node") {
        // The smoke runner reads calls on stdin; reply with the recorded risen
        // outcome for the one sampled input.
        return ok(JSON.stringify({ kind: "return", value: [1, 2] }) + "\n");
      }
      if (command === "npm" && options.args[0] === "publish") {
        onPublish();
        return ok();
      }
      return ok();
    };
  }

  it("passes every gate and writes nothing under crypt on a dry run", async () => {
    const { repoRoot, cryptDir } = fixture();
    try {
      let published = false;
      const lines: string[] = [];
      const outcome = await publishRisen(fakeSpawner(() => (published = true)), {
        target: "flatten@1.0.3",
        scope: "@me",
        execute: false,
        repoRoot,
        repoUrl: "git+https://github.com/Abm32/revenant.git",
        log: (l) => lines.push(l),
      });

      expect(outcome.gates.allowed).toBe(true);
      expect(outcome.published).toBe(false);
      expect(outcome.name).toBe("@me/flatten@1.0.3");
      expect(outcome.smokeFailures).toEqual([]);
      // Never ran npm publish on a dry run.
      expect(published).toBe(false);
      // The committed record is untouched: publishedAs still null.
      const record = JSON.parse(readFileSync(join(cryptDir, "record.json"), "utf8"));
      expect(record.risen.publishedAs).toBeNull();
      // No `published` event appended to the ritual.
      const log = JSON.parse(readFileSync(join(cryptDir, "ritual.json"), "utf8"));
      expect(log.some((e: { type: string }) => e.type === "published")).toBe(false);
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  it("refuses without a scope and never stages", async () => {
    const { repoRoot } = fixture();
    try {
      const outcome = await publishRisen(fakeSpawner(() => {}), {
        target: "flatten@1.0.3",
        scope: null,
        execute: false,
        repoRoot,
        repoUrl: "x",
        log: () => {},
      });
      expect(outcome.gates.allowed).toBe(false);
      expect(outcome.gates.refusals.join(" ")).toMatch(/no npm scope/);
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  it("refuses when the record is already published", async () => {
    const { repoRoot, cryptDir } = fixture();
    try {
      const record = JSON.parse(readFileSync(join(cryptDir, "record.json"), "utf8"));
      record.risen.publishedAs = "@me/flatten@1.0.3";
      writeFileSync(join(cryptDir, "record.json"), JSON.stringify(record));
      const outcome = await publishRisen(fakeSpawner(() => {}), {
        target: "flatten@1.0.3",
        scope: "@me",
        execute: false,
        repoRoot,
        repoUrl: "x",
        log: () => {},
      });
      expect(outcome.gates.allowed).toBe(false);
      expect(outcome.gates.refusals.join(" ")).toMatch(/already published/);
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  it("on --execute, publishes from staging and records publishedAs + published event", async () => {
    const { repoRoot, cryptDir } = fixture();
    try {
      let published = false;
      const outcome = await publishRisen(fakeSpawner(() => (published = true)), {
        target: "flatten@1.0.3",
        scope: "@me",
        execute: true,
        repoRoot,
        repoUrl: "x",
        log: () => {},
      });
      expect(published).toBe(true);
      expect(outcome.published).toBe(true);
      const record = JSON.parse(readFileSync(join(cryptDir, "record.json"), "utf8"));
      expect(record.risen.publishedAs).toBe("@me/flatten@1.0.3");
      const log = JSON.parse(readFileSync(join(cryptDir, "ritual.json"), "utf8"));
      const ev = log.find((e: { type: string }) => e.type === "published");
      expect(ev).toBeDefined();
      expect(ev.name).toBe("@me/flatten@1.0.3");
      expect(ev.url).toContain("npmjs.com/package/@me/flatten");
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  it("on --execute, attaches the terminal only to npm publish and no other call (Requirement 16.13)", async () => {
    const { repoRoot } = fixture();
    try {
      // Record the inheritStdio flag of every spawned call, keyed by a label.
      const calls: Array<{ label: string; inheritStdio: boolean }> = [];
      const recording: Spawner = async (command, options) => {
        const label = `${command} ${options.args[0] ?? ""}`.trim();
        calls.push({ label, inheritStdio: options.inheritStdio === true });
        return fakeSpawner(() => {})(command, options);
      };
      const outcome = await publishRisen(recording, {
        target: "flatten@1.0.3",
        scope: "@me",
        execute: true,
        repoRoot,
        repoUrl: "x",
        log: () => {},
      });
      expect(outcome.published).toBe(true);

      // Exactly the real `npm publish` call inherits the terminal.
      const publishCalls = calls.filter((c) => c.label === "npm publish");
      expect(publishCalls).toHaveLength(1);
      expect(publishCalls[0]!.inheritStdio).toBe(true);

      // Every other spawned call stays piped: the registry check, both packs,
      // the install, and the node smoke runner.
      const others = calls.filter((c) => c.label !== "npm publish");
      expect(others.length).toBeGreaterThan(0);
      expect(others.every((c) => c.inheritStdio === false)).toBe(true);
      // And the inheriting call set is a single call: no other call opts in.
      expect(calls.filter((c) => c.inheritStdio).length).toBe(1);
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  it("on a dry run no spawned call ever inherits the terminal", async () => {
    const { repoRoot } = fixture();
    try {
      const inheriting: string[] = [];
      const recording: Spawner = async (command, options) => {
        if (options.inheritStdio === true) inheriting.push(`${command} ${options.args[0] ?? ""}`);
        return fakeSpawner(() => {})(command, options);
      };
      await publishRisen(recording, {
        target: "flatten@1.0.3",
        scope: "@me",
        execute: false,
        repoRoot,
        repoUrl: "x",
        log: () => {},
      });
      expect(inheriting).toEqual([]);
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  it("refuses to publish when a non-allowlisted file would ship", async () => {
    const { repoRoot } = fixture();
    try {
      const spawn: Spawner = async (command, options) => {
        if (command === "npm" && options.args[0] === "view") {
          return { code: 1, signal: null, stdout: "", stderr: "E404", timedOut: false };
        }
        if (command === "npm" && options.args[0] === "pack" && options.args.includes("--dry-run")) {
          return ok(JSON.stringify([{ size: 1, files: [{ path: "index.js" }, { path: "test.js" }] }]));
        }
        return ok();
      };
      const outcome = await publishRisen(spawn, {
        target: "flatten@1.0.3",
        scope: "@me",
        execute: false,
        repoRoot,
        repoUrl: "x",
        log: () => {},
      });
      expect(outcome.gates.allowed).toBe(false);
      expect(outcome.gates.refusals.join(" ")).toMatch(/non-allowlisted files: test\.js/);
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  it("refuses to publish when the smoke test mismatches", async () => {
    const { repoRoot } = fixture();
    try {
      const spawn: Spawner = async (command, options) => {
        if (command === "npm" && options.args[0] === "view") {
          return { code: 1, signal: null, stdout: "", stderr: "E404", timedOut: false };
        }
        if (command === "npm" && options.args[0] === "pack" && options.args.includes("--dry-run")) {
          return ok(JSON.stringify([{ size: 1, files: [{ path: "index.js" }, { path: "package.json" }, { path: "LICENSE" }] }]));
        }
        if (command === "npm" && options.args[0] === "pack") return ok(JSON.stringify([{ filename: "f.tgz" }]));
        if (command === "npm" && options.args[0] === "install") return ok();
        // Return a DIFFERENT value than the recorded [1,2].
        if (command === "node") return ok(JSON.stringify({ kind: "return", value: [9, 9] }) + "\n");
        return ok();
      };
      const outcome = await publishRisen(spawn, {
        target: "flatten@1.0.3",
        scope: "@me",
        execute: false,
        repoRoot,
        repoUrl: "x",
        log: () => {},
      });
      expect(outcome.gates.allowed).toBe(false);
      expect(outcome.gates.refusals.join(" ")).toMatch(/smoke mismatch/);
      expect(existsSync(join(repoRoot, ".morgue"))).toBe(true);
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });
});
