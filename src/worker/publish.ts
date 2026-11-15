// Publish only an already-verified risen build, from a staged copy, under a
// scope (revenant-hardening task 17, Requirement 16). Contract: see
// .kiro/specs/revenant-hardening/design.md ("Publish only an already-verified
// risen build") and Requirement 16.1-16.12.
//
// Publishing is a hard-to-reverse action, so this module splits sharply into:
//
//   - a PURE core — `scopedName`, `stagedManifest`, `stagedReadme`,
//     `packAllowed`, `smokeMismatches`, `publishGates` — decided from plain
//     data with no I/O and no clock, so every gate is property-testable
//     (Property 22); and
//   - one IMPURE orchestration, `publishRisen`, that reads the crypt, stages a
//     COPY under `.morgue/` (never the committed crypt), runs `npm pack`/the
//     smoke test through the injected `Spawner`, and — only on `--execute` and
//     only after every gate passes — performs the real `npm publish`.
//
// The command defaults to a DRY RUN: everything except the real publish, and a
// print of exactly what would be published. `crypt/` is written ONLY on a
// successful `--execute` publish, and then by the worker, never by a human
// (Requirement 16.9). No code path runs `npm publish` in the unstaged risen
// dir — the old `rise.ts` behaviour this requirement replaces.

import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { licenseGate } from "../lib/license";
import { publishDecision, type CryptRecord } from "./rise";
import type { Spawner } from "./types";

// --- pure core -----------------------------------------------------------

/** The fixed metadata files a risen tarball always ships when present
 *  (Requirement 16.7(c)). These are shipped in addition to the entry's local
 *  require/import closure (a) and the matching `.d.ts` files (b). */
export const METADATA_FILES = [
  "package.json",
  "README.md",
  "LICENSE",
  "RESURRECTION.md",
  "advisories.json",
  "exorcisms.json",
] as const;

/** A map of risen-directory-relative file paths (POSIX, no leading `./`) to
 *  their text contents. The whole shipped-set computation is a pure function of
 *  this map plus the `main` entry. */
export type FileMap = Record<string, string>;

const SHIPPABLE_CODE_EXT = [".js", ".cjs", ".mjs", ".json"] as const;

/** Normalise a relative path to POSIX form with no leading `./`, collapsing
 *  `.`/`..` segments. Returns `null` when the path climbs above the root
 *  (so the closure can never escape the risen directory, Requirement 16.7). */
function normalizeWithin(path: string): string | null {
  const parts = path.replace(/\\/g, "/").split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (out.length === 0) return null; // escapes the root
      out.pop();
      continue;
    }
    out.push(part);
  }
  return out.join("/");
}

/** The directory portion of a POSIX relative path (`""` for a top-level file). */
function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

/** Join a base directory and a relative specifier into a normalised path within
 *  the root, or `null` when it escapes. */
function resolveFrom(baseDir: string, spec: string): string | null {
  return normalizeWithin(baseDir === "" ? spec : `${baseDir}/${spec}`);
}

/** A path segment that must never be shipped: `node_modules`, a dotfile/dotdir,
 *  or a test file/dir. The metadata set is checked separately and is exempt. */
function isForbiddenSegment(path: string): boolean {
  return path.split("/").some(
    (seg) =>
      seg === "node_modules" ||
      seg.startsWith(".") ||
      seg === "test" ||
      seg === "tests" ||
      seg === "__tests__" ||
      /\.(test|spec)\.[cm]?[jt]s$/.test(seg),
  );
}

/**
 * Resolve a relative module specifier against a base directory to an existing
 * shippable file in the map (Requirement 16.7(a)). Tries the specifier as-is,
 * then with each code extension, then as a directory with an `index.*`. Returns
 * the normalised path, or `null` when nothing resolves, the path escapes the
 * root, or the resolved path is forbidden. Pure.
 */
function resolveLocalModule(fileMap: FileMap, baseDir: string, spec: string): string | null {
  const base = resolveFrom(baseDir, spec);
  if (base === null) return null;
  const candidates: string[] = [];
  // Exact path (only when it already names a shippable file).
  if (SHIPPABLE_CODE_EXT.some((ext) => base.endsWith(ext))) candidates.push(base);
  for (const ext of SHIPPABLE_CODE_EXT) candidates.push(`${base}${ext}`);
  for (const ext of SHIPPABLE_CODE_EXT) candidates.push(`${base}/index${ext}`);
  for (const cand of candidates) {
    if (cand in fileMap && !isForbiddenSegment(cand)) return cand;
  }
  return null;
}

/** Extract the relative module specifiers (leading `.`) of a source file's
 *  `require(...)`, `import ... from "..."`, and `import("...")` forms. Bare
 *  specifiers are ignored: they name a dependency, not a shipped file. */
function relativeSpecifiers(source: string): string[] {
  const specs: string[] = [];
  const patterns = [
    /\brequire\(\s*(['"])([^'"]+)\1\s*\)/g,
    /\bimport\s+(?:[^'"]*?\bfrom\s*)?(['"])([^'"]+)\1/g,
    /\bimport\(\s*(['"])([^'"]+)\1\s*\)/g,
    /\bexport\s+(?:[^'"]*?\bfrom\s*)(['"])([^'"]+)\1/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(source)) !== null) {
      const spec = m[2]!;
      if (spec.startsWith(".")) specs.push(spec);
    }
  }
  return specs;
}

/** The normalised resolved entry path from a `main` field, defaulting to
 *  `index.js`. Returns the resolved shippable path, or `null` when `main` does
 *  not resolve to a shippable file in the map. */
export function resolveEntry(fileMap: FileMap, main: string | null | undefined): string | null {
  const spec = (main ?? "index.js").trim() || "index.js";
  const asRelative = spec.startsWith(".") ? spec : `./${spec}`;
  return resolveLocalModule(fileMap, "", asRelative);
}

/**
 * The exact set of risen-directory files a tarball may ship (Requirement 16.7),
 * computed purely from the risen file map and the `main` entry. It is the union
 * of (a) the entry plus the transitive closure of its RELATIVE local
 * require/import specifiers resolving to `.js/.cjs/.mjs/.json` files inside the
 * root, (b) the sibling `.d.ts` of each shipped code module when present, and
 * (c) the fixed metadata files that exist in the map. The closure never follows
 * a path outside the root and never includes `node_modules`, test files, or
 * dotfiles. Returns a sorted, de-duplicated list. Pure, total, and idempotent
 * (Property 23).
 */
export function shippedFiles(fileMap: FileMap, main: string | null | undefined): string[] {
  const shipped = new Set<string>();

  // (a) entry + transitive local closure.
  const entry = resolveEntry(fileMap, main);
  if (entry !== null) {
    const queue = [entry];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (shipped.has(current)) continue;
      shipped.add(current);
      // JSON modules have no requires to follow.
      if (current.endsWith(".json")) continue;
      const source = fileMap[current];
      if (source === undefined) continue;
      const baseDir = dirOf(current);
      for (const spec of relativeSpecifiers(source)) {
        const resolved = resolveLocalModule(fileMap, baseDir, spec);
        if (resolved !== null && !shipped.has(resolved)) queue.push(resolved);
      }
    }
  }

  // (b) matching `.d.ts` for each shipped code module.
  for (const path of [...shipped]) {
    const m = path.match(/^(.*)\.[cm]?js$/);
    if (!m) continue;
    const dts = `${m[1]}.d.ts`;
    if (dts in fileMap && !isForbiddenSegment(dts)) shipped.add(dts);
  }

  // (c) fixed metadata set, when present.
  for (const meta of METADATA_FILES) {
    if (meta in fileMap) shipped.add(meta);
  }

  return [...shipped].sort();
}

/** Decide whether a packed file list ships only files in the computed shipped
 *  set (Requirement 16.7). Pure. `offenders` is empty exactly when `allowed`.
 *  npm prefixes packed paths with `package/`; that prefix is stripped first. */
export function packAllowed(
  fileList: readonly string[],
  allowed: readonly string[],
): {
  allowed: boolean;
  offenders: string[];
} {
  const allow = new Set<string>(allowed);
  const offenders = fileList
    .map((f) => f.replace(/^package\//, "").trim())
    .filter((f) => f.length > 0)
    .filter((f) => !allow.has(f));
  return { allowed: offenders.length === 0, offenders };
}

/**
 * The scoped published name `<scope>/<basename>`, where `<basename>` is the
 * corpse name with any existing scope stripped (Requirement 16.2). Throws on an
 * empty or malformed scope so a publish can never fall back to the corpse's own
 * unscoped name. Pure.
 */
export function scopedName(scope: string, corpseName: string): string {
  const s = scope.trim();
  if (s === "" || !s.startsWith("@") || s.includes("/")) {
    throw new Error(
      `invalid npm scope ${JSON.stringify(scope)}: expected a form like "@your-scope"`,
    );
  }
  const basename = corpseName.replace(/^@[^/]+\//, "");
  if (basename === "") throw new Error(`cannot derive a basename from ${corpseName}`);
  return `${s}/${basename}`;
}

/** `<scope>/<basename>@<version>` — the value stored in `record.risen.publishedAs`
 *  and shown in the overrides snippet (Requirement 16.9). Pure. */
export function scopedNameWithVersion(scope: string, corpseName: string, version: string): string {
  return `${scopedName(scope, corpseName)}@${version}`;
}

/** A ground-truth export of the corpse as stored in the record. */
export interface SurfaceExport {
  name: string;
  arity: number;
}

/** The subset of a crypt record `publishGates` reads. Typed structurally so
 *  tests can supply a minimal literal. */
export interface PublishRecordView {
  corpse: { name: string; version: string };
  risen: { source: string; publishedAs: string | null };
  status: CryptRecord["status"];
  trial: {
    functionsVerified: number;
    functionsUnverified: number;
    inputsRun: number;
    possessions: readonly unknown[];
    exorcisms: readonly unknown[];
  };
}

/** The ritual totals a record's trial should match (Requirement 16.4). */
export interface PublishRitualTotals {
  functionsVerified: number;
  functionsUnverified: number;
  inputsRun: number;
  possessions: number;
  exorcisms: number;
}

/** Everything `publishGates` needs, all plain data. The impure caller gathers
 *  the filesystem/registry facts (`licensePresent`, `ritualTotals`,
 *  `alreadyOnRegistry`) and passes them in. */
export interface PublishGateInput {
  record: PublishRecordView;
  /** The corpse's declared license (from the committed corpse/risen manifest). */
  corpseLicense: string | null;
  /** Whether a `LICENSE` file is present in the committed risen dir. */
  licensePresent: boolean;
  /** The run-finished totals read from `ritual.json`, or `null` when the log is
   *  missing or malformed. */
  ritualTotals: PublishRitualTotals | null;
  /** Whether the scoped name@version is already published on the registry
   *  (from `npm view`). `null` when the registry could not be reached. */
  alreadyOnRegistry: boolean | null;
}

export interface PublishGateResult {
  allowed: boolean;
  /** One line per failed gate; empty exactly when `allowed` is true. */
  refusals: string[];
}

/**
 * Decide whether the risen build may be published. Pure (Property 22). The
 * decision is `allowed` iff every gate in Requirement 16.4 holds; otherwise
 * `refusals` names each failed gate. No I/O, no clock.
 */
export function publishGates(input: PublishGateInput): PublishGateResult {
  const { record, corpseLicense, licensePresent, ritualTotals, alreadyOnRegistry } = input;
  const refusals: string[] = [];

  if (record.status !== "risen") {
    refusals.push(`record status is '${record.status}', not 'risen'`);
  }
  // Reuse the existing pure publish decision (Property 13): a possessed,
  // open-advisory, or failed record is never publishable, whatever flags.
  if (!publishDecision(record.status, { publish: true })) {
    refusals.push("publishDecision refuses this record (not a clean risen build)");
  }

  const gate = licenseGate(corpseLicense);
  if (!gate.allowed) {
    refusals.push(`license '${gate.found}' does not permit redistribution`);
  }
  if (!licensePresent) {
    refusals.push("no LICENSE file is present in the risen directory");
  }

  if (ritualTotals === null) {
    refusals.push("ritual.json is missing or malformed; cannot confirm the run totals");
  } else {
    const t = record.trial;
    const mism: string[] = [];
    if (ritualTotals.functionsVerified !== t.functionsVerified) mism.push("functionsVerified");
    if (ritualTotals.functionsUnverified !== t.functionsUnverified) mism.push("functionsUnverified");
    if (ritualTotals.inputsRun !== t.inputsRun) mism.push("inputsRun");
    if (ritualTotals.possessions !== t.possessions.length) mism.push("possessions");
    if (ritualTotals.exorcisms !== t.exorcisms.length) mism.push("exorcisms");
    if (mism.length > 0) {
      refusals.push(`ritual totals disagree with the record on: ${mism.join(", ")}`);
    }
  }

  if (record.risen.publishedAs !== null) {
    refusals.push(`already published as '${record.risen.publishedAs}'; never publish twice`);
  }

  if (alreadyOnRegistry === null) {
    refusals.push("could not reach the registry to check whether the name is already taken");
  } else if (alreadyOnRegistry) {
    refusals.push("the scoped name@version is already present on the registry");
  }

  return { allowed: refusals.length === 0, refusals };
}

/** The provenance block written into the staged manifest (Requirement 16.5). */
export interface RevenantProvenance {
  corpse: { name: string; version: string };
  seed: number;
  kiroCliVersion: string;
  inputsRun: number;
  functionsVerified: number;
  advisoriesFixed: number;
  trialReportUrl: string;
}

/** The fields of the original corpse manifest the staged manifest preserves. */
export interface OriginalManifest {
  author?: unknown;
  contributors?: unknown;
  license?: string;
  keywords?: unknown;
  description?: string;
  homepage?: string;
}

/**
 * Build the published `package.json` object for the staging dir
 * (Requirement 16.5). The name is scoped, the version is the corpse version,
 * author/license/keywords/description are preserved, `repository` points at
 * THIS repo with the crypt directory, `publishConfig.access` is public, the
 * `files` field is the computed shipped file set (Requirement 16.7 — the
 * entry's local closure, matching `.d.ts` files, and the fixed metadata set,
 * never the whole risen tree), and a `revenant` provenance block records what
 * was proven. Pure.
 */
export function stagedManifest(
  scope: string,
  corpse: { name: string; version: string },
  original: OriginalManifest,
  repoUrl: string,
  provenance: RevenantProvenance,
  files: readonly string[],
): Record<string, unknown> {
  const manifest: Record<string, unknown> = {
    name: scopedName(scope, corpse.name),
    version: corpse.version,
    description: original.description,
    author: original.author,
    contributors: original.contributors,
    license: original.license,
    keywords: original.keywords,
    homepage: original.homepage,
    repository: {
      type: "git",
      url: repoUrl,
      directory: `crypt/${corpse.name}@${corpse.version}/risen`,
    },
    main: "index.js",
    // Ship exactly the computed shipped file set (Requirement 16.7); the entry
    // and its local require closure, matching .d.ts files, and metadata. The
    // whole risen `test/` tree and any other file is excluded. `package.json`
    // itself is always included by npm, so it is dropped from the list.
    files: files.filter((f) => f !== "package.json"),
    publishConfig: { access: "public" },
    engines: { node: ">=22" },
    revenant: {
      corpse: provenance.corpse,
      seed: provenance.seed,
      kiroCliVersion: provenance.kiroCliVersion,
      inputsRun: provenance.inputsRun,
      functionsVerified: provenance.functionsVerified,
      advisoriesFixed: provenance.advisoriesFixed,
      trialReport: provenance.trialReportUrl,
    },
  };
  // Drop undefined fields so the manifest is clean JSON.
  for (const key of Object.keys(manifest)) {
    if (manifest[key] === undefined) delete manifest[key];
  }
  return manifest;
}

/** One declared exorcism, as the README lists it. */
export interface ReadmeExorcism {
  fn: string;
  reason: string;
}

export interface StagedReadmeInput {
  scope: string;
  corpse: { name: string; version: string };
  originalAuthor: string;
  license: string;
  inputsRun: number;
  functionsVerified: number;
  functionsUnverified: number;
  advisoriesFixed: number;
  advisoriesHow: string;
  exorcisms: ReadmeExorcism[];
  ritualUrl: string;
  trialReportUrl: string;
}

/**
 * The README text for the staging dir (Requirement 16.6). States this is a
 * Revenant resurrection not affiliated with the original authors, credits the
 * author and license, states exactly what was proven and its limits, lists the
 * declared exorcisms, shows the overrides snippet, and links the ritual and
 * trial pages. Pure.
 */
export function stagedReadme(input: StagedReadmeInput): string {
  const name = scopedName(input.scope, input.corpse.name);
  const pinned = `${name}@${input.corpse.version}`;
  const override = JSON.stringify(
    { overrides: { [input.corpse.name]: `npm:${pinned}` } },
    null,
    2,
  );
  const exorcismLines =
    input.exorcisms.length === 0
      ? "- None declared.\n"
      : input.exorcisms
          .map((e) => `- \`${e.fn}\`: ${e.reason}`)
          .join("\n") + "\n";
  const coverage =
    input.functionsUnverified === 0
      ? `all ${input.functionsVerified} exported functions`
      : `${input.functionsVerified} of ${input.functionsVerified + input.functionsUnverified} exported functions (partial coverage)`;

  return `# ${name}

A **Revenant resurrection** of \`${input.corpse.name}@${input.corpse.version}\`.
This fork is produced and maintained by the Revenant project.
It is not affiliated with the original authors of \`${input.corpse.name}\`.

## Credit

Original package \`${input.corpse.name}\` by ${input.originalAuthor}, licensed ${input.license}.
This resurrection keeps the original \`LICENSE\` unchanged.

## What was proven

Revenant put the risen build on trial against the original with property-based
testing and recorded the result:

- **${input.inputsRun} generated inputs** run through corpse and risen side by side.
- **${coverage}** verified to behave identically to the original.
- **${input.advisoriesFixed} advisory/advisories fixed**, ${input.advisoriesHow}.

Equivalence is only claimed for the API surface the trial could exercise; see the
trial report for per-function coverage and any unverified surface.

## Declared differences (exorcisms)

A risen package behaves like the corpse **except** where an advisory forces a
difference. Those intended differences are:

${exorcismLines}
## How to use it

Point your \`package.json\` \`overrides\` at this build:

\`\`\`json
${override}
\`\`\`

## Evidence

- Ritual replay: ${input.ritualUrl}
- Trial report: ${input.trialReportUrl}
`;
}

/** A call outcome as it crosses the IPC boundary (loose; matches the trial's
 *  serializable `Outcome` and the ritual log's permissive outcome schema). */
export type LooseOutcome =
  | { kind: "return"; value: unknown }
  | { kind: "throw"; errorClass?: string; message?: string }
  | { kind: "timeout" }
  | { kind: "crash"; message?: string };

/** One smoke-test sample: a surface function, one input, and the outcome the
 *  trial recorded for the risen build on that input. */
export interface SmokeSample {
  fn: string;
  input: unknown[];
  recorded: LooseOutcome;
  /** The outcome produced by requiring the freshly installed tarball and
   *  calling `fn` with `input` in a child process. */
  observed: LooseOutcome;
}

/**
 * The trial's own notion of agreement, duplicated here so `publish.ts` carries
 * no dependency on the trial's internals and the smoke comparison stays pure
 * (Requirement 16.8). A value return matches by deep equality; a throw matches
 * by error class; a timeout/crash matches its own kind.
 */
export function outcomesAgree(a: LooseOutcome, b: LooseOutcome): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "return":
      return isDeepStrictEqual(a.value, (b as Extract<LooseOutcome, { kind: "return" }>).value);
    case "throw":
      return a.errorClass === (b as Extract<LooseOutcome, { kind: "throw" }>).errorClass;
    default:
      return true;
  }
}

/**
 * The smoke samples on which the freshly installed build DISAGREES with the
 * recorded risen outcome (Requirement 16.8). Empty exactly when the smoke test
 * passes. Pure.
 */
export function smokeMismatches(samples: readonly SmokeSample[]): SmokeSample[] {
  return samples.filter((s) => !outcomesAgree(s.recorded, s.observed));
}

// --- impure orchestration ------------------------------------------------

/** Flags for one publish-risen invocation. */
export interface PublishFlags {
  /** Target `name@version` of the committed crypt record to publish. */
  target: string;
  /** The npm scope, from `--scope` or `NPM_SCOPE`. */
  scope: string | null;
  /** When true, perform the real `npm publish`; default is a dry run. */
  execute: boolean;
}

export interface PublishInput extends PublishFlags {
  repoRoot: string;
  /** The repository URL written into the staged manifest; the caller resolves
   *  it from the root package.json or the git remote. */
  repoUrl: string;
  /** Injected clock for the `published` ritual event timestamp. */
  now?: () => Date;
  /** Where lines of progress are written (defaults to process.stdout). */
  log?: (line: string) => void;
}

export interface PublishOutcome {
  /** True when the real publish ran AND succeeded. Always false on a dry run. */
  published: boolean;
  /** The scoped name@version that was (or would be) published. */
  name: string;
  /** The gate result; `allowed: false` means the command refused before any
   *  staging. */
  gates: PublishGateResult;
  /** The packed file list and size, when staging got that far. */
  packFiles?: string[];
  packSizeBytes?: number;
  /** Smoke-test mismatches, when the smoke test ran. */
  smokeFailures?: SmokeSample[];
}

/** Parse `<name>@<version>` into its parts, supporting scoped corpse names. */
export function parseTarget(target: string): { name: string; version: string } {
  const at = target.lastIndexOf("@");
  if (at <= 0) throw new Error(`target must be <name>@<version>, got ${JSON.stringify(target)}`);
  return { name: target.slice(0, at), version: target.slice(at + 1) };
}

/** Resolve the npm scope from the flag or the environment (Requirement 16.2). */
export function resolveScope(
  flagScope: string | null,
  env: { NPM_SCOPE?: string | undefined },
): string | null {
  const s = (flagScope ?? env.NPM_SCOPE ?? "").trim();
  return s === "" ? null : s;
}

/**
 * Publish an already-verified risen build, from a staged copy, under a scope.
 * Defaults to a dry run; performs the real publish only on `--execute` after
 * every gate and the smoke test pass. Writes under `crypt/` ONLY on a
 * successful `--execute` publish. All external processes go through `spawn`.
 */
export async function publishRisen(spawn: Spawner, input: PublishInput): Promise<PublishOutcome> {
  const log = input.log ?? ((line: string) => process.stdout.write(line + "\n"));

  const corpse = parseTarget(input.target);
  const scope = resolveScope(input.scope, { NPM_SCOPE: process.env.NPM_SCOPE });
  if (scope === null) {
    const gates: PublishGateResult = {
      allowed: false,
      refusals: ["no npm scope supplied: pass --scope @your-scope or set NPM_SCOPE"],
    };
    printRefusals(log, gates);
    return { published: false, name: corpse.name, gates };
  }

  const name = scopedNameWithVersion(scope, corpse.name, corpse.version);
  const cryptDir = join(input.repoRoot, "crypt", `${corpse.name}@${corpse.version}`);
  const recordPath = join(cryptDir, "record.json");
  const risenDir = join(cryptDir, "risen");

  if (!existsSync(recordPath)) {
    const gates: PublishGateResult = {
      allowed: false,
      refusals: [`no crypt record at ${recordPath}`],
    };
    printRefusals(log, gates);
    return { published: false, name, gates };
  }

  const record = JSON.parse(readFileSync(recordPath, "utf8")) as CryptRecord;
  const risenManifestPath = join(risenDir, "package.json");
  const risenManifest = existsSync(risenManifestPath)
    ? (JSON.parse(readFileSync(risenManifestPath, "utf8")) as Record<string, unknown>)
    : {};
  const corpseLicense =
    typeof risenManifest.license === "string" ? (risenManifest.license as string) : null;
  const licensePresent = existsSync(join(risenDir, "LICENSE"));
  const ritualTotals = readRitualTotals(cryptDir);
  const alreadyOnRegistry = await registryHas(spawn, name, input.repoRoot);

  const gates = publishGates({
    record,
    corpseLicense,
    licensePresent,
    ritualTotals,
    alreadyOnRegistry,
  });

  log(`publish-risen: ${corpse.name}@${corpse.version} -> ${name}`);
  log(input.execute ? "mode: EXECUTE (real publish)" : "mode: DRY RUN (no publish)");

  if (!gates.allowed) {
    printRefusals(log, gates);
    return { published: false, name, gates };
  }
  log("gates: all passed");

  // --- stage a copy under .morgue (never the committed crypt) --------------
  const stagingRoot = join(input.repoRoot, ".morgue");
  mkdirSync(stagingRoot, { recursive: true });
  const staging = mkdtempSync(join(stagingRoot, `publish-${corpse.name.replace(/[/@]/g, "_")}-`));
  try {
    cpSync(risenDir, staging, { recursive: true });

    // Read the committed risen tree into a file map and compute the exact
    // shipped file set (Requirement 16.7): the entry's local require closure,
    // matching .d.ts files, and the fixed metadata set. Anything else (for
    // example the risen `test/` tree) is excluded from `files` and refused by
    // the pack check.
    const risenFiles = readRisenFileMap(risenDir);
    const mainEntry =
      typeof risenManifest.main === "string" ? (risenManifest.main as string) : "index.js";
    const shipped = shippedFiles(risenFiles, mainEntry);

    const provenance: RevenantProvenance = {
      corpse,
      seed: record.trial.seed,
      kiroCliVersion: record.kiroCliVersion,
      inputsRun: record.trial.inputsRun,
      functionsVerified: record.trial.functionsVerified,
      advisoriesFixed: countAdvisoriesFixed(record),
      trialReportUrl: trialUrl(corpse),
    };
    const manifest = stagedManifest(scope, corpse, risenManifest, input.repoUrl, provenance, shipped);
    writeFileSync(
      join(staging, "package.json"),
      JSON.stringify(manifest, null, 2) + "\n",
      "utf8",
    );
    writeFileSync(
      join(staging, "README.md"),
      stagedReadme({
        scope,
        corpse,
        originalAuthor: authorOf(risenManifest),
        license: corpseLicense ?? "unknown",
        inputsRun: record.trial.inputsRun,
        functionsVerified: record.trial.functionsVerified,
        functionsUnverified: record.trial.functionsUnverified,
        advisoriesFixed: provenance.advisoriesFixed,
        advisoriesHow: advisoriesHow(record),
        exorcisms: record.trial.exorcisms.map((e) => ({
          fn: String((e as { fn?: unknown }).fn ?? ""),
          reason: String((e as { reason?: unknown }).reason ?? ""),
        })),
        ritualUrl: ritualUrl(corpse),
        trialReportUrl: trialUrl(corpse),
      }),
      "utf8",
    );

    // --- npm pack --dry-run + allowlist ------------------------------------
    const packList = await packDryRun(spawn, staging);
    log(`staged tarball: ${packList.files.length} files, ${packList.sizeBytes} bytes`);
    for (const f of packList.files) log(`  ${f}`);
    // The pack-allowed set is the computed shipped set plus the fixed metadata
    // set: staging always writes `package.json` and `README.md` (and npm
    // force-includes `README`, `LICENSE`, `package.json`, and the main file
    // regardless of `files`), so those metadata names must be allowed even when
    // the committed risen dir did not contain them.
    const packAllowedSet = [...new Set([...shipped, ...METADATA_FILES])];
    const allow = packAllowed(packList.files, packAllowedSet);
    if (!allow.allowed) {
      const gates2: PublishGateResult = {
        allowed: false,
        refusals: [`pack would ship non-allowlisted files: ${allow.offenders.join(", ")}`],
      };
      printRefusals(log, gates2);
      return {
        published: false,
        name,
        gates: gates2,
        packFiles: packList.files,
        packSizeBytes: packList.sizeBytes,
      };
    }
    log("allowlist: passed");

    // --- smoke test the real tarball ---------------------------------------
    const samples = await smokeTest(spawn, staging, name, corpse, record, cryptDir);
    const failures = smokeMismatches(samples);
    if (failures.length > 0) {
      const gates3: PublishGateResult = {
        allowed: false,
        refusals: failures.map(
          (f) => `smoke mismatch on ${f.fn}(${JSON.stringify(f.input)})`,
        ),
      };
      printRefusals(log, gates3);
      return {
        published: false,
        name,
        gates: gates3,
        packFiles: packList.files,
        packSizeBytes: packList.sizeBytes,
        smokeFailures: failures,
      };
    }
    log(`smoke test: ${samples.length} calls, all match the recorded risen outcome`);

    if (!input.execute) {
      log("dry run complete: nothing published, nothing written under crypt/");
      return {
        published: false,
        name,
        gates,
        packFiles: packList.files,
        packSizeBytes: packList.sizeBytes,
        smokeFailures: [],
      };
    }

    // --- execute: real publish from staging, then update crypt -------------
    // Attach to the user's terminal (stdin/stdout/stderr inherited) so npm can
    // show and read its interactive auth prompt — notably two-factor web auth,
    // which fails with EOTP when npm has no TTY (Requirement 16.13). This is the
    // only spawn that inherits stdio; every other call above stays piped.
    const result = await spawn("npm", {
      args: ["publish", "--access", "public"],
      cwd: staging,
      // Ten minutes: a human may need to complete browser two-factor approval.
      timeoutMs: 600_000,
      inheritStdio: true,
    });
    if (result.code !== 0) {
      log(`npm publish failed (exit ${result.code}); crypt/ left unchanged`);
      log(result.stderr);
      // With inherited stdio npm printed its own error straight to the
      // terminal; if there is no TTY it could not prompt for auth (EOTP), so
      // hint the fix.
      if (!terminalAttached()) {
        log("hint: rerun this command in an interactive terminal so npm can prompt for authentication");
      }
      return {
        published: false,
        name,
        gates,
        packFiles: packList.files,
        packSizeBytes: packList.sizeBytes,
      };
    }

    const url = `https://www.npmjs.com/package/${scopedName(scope, corpse.name)}`;
    recordPublished(cryptDir, name, url);
    log(`published ${name}; recorded publishedAs in crypt/`);
    return {
      published: true,
      name,
      gates,
      packFiles: packList.files,
      packSizeBytes: packList.sizeBytes,
      smokeFailures: [],
    };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

function printRefusals(log: (line: string) => void, gates: PublishGateResult): void {
  log("REFUSED to publish:");
  for (const r of gates.refusals) log(`  - ${r}`);
}

/** Whether a terminal (TTY) is attached to this process, so an inherited-stdio
 *  child like `npm publish` could prompt the user for authentication. When no
 *  terminal is attached, npm's two-factor web auth cannot run and fails with
 *  EOTP (Requirement 16.13). */
function terminalAttached(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

/** Read the committed risen tree into a `FileMap` (POSIX relative paths to text
 *  contents) for `shippedFiles`. `node_modules` and dotfiles/dotdirs are
 *  skipped during the walk; they can never enter the shipped set anyway, and
 *  skipping them keeps the map small. The risen dir is trusted committed data,
 *  not untrusted corpse code. */
function readRisenFileMap(risenDir: string): FileMap {
  const map: FileMap = {};
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      const abs = join(dir, entry);
      const st = statSync(abs);
      if (st.isDirectory()) {
        walk(abs);
      } else if (st.isFile()) {
        const rel = relative(risenDir, abs).split(sep).join("/");
        map[rel] = readFileSync(abs, "utf8");
      }
    }
  };
  if (existsSync(risenDir)) walk(risenDir);
  return map;
}

/** Read the run-finished totals from `ritual.json`, or `null` when absent or
 *  malformed. Only the fields `publishGates` compares are returned. */
function readRitualTotals(cryptDir: string): PublishRitualTotals | null {
  const path = join(cryptDir, "ritual.json");
  if (!existsSync(path)) return null;
  try {
    const log = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!Array.isArray(log)) return null;
    const finished = log.find(
      (e): e is { totals: PublishRitualTotals } =>
        typeof e === "object" && e !== null && (e as { type?: unknown }).type === "run-finished",
    );
    if (!finished || typeof finished.totals !== "object") return null;
    const tot = finished.totals;
    return {
      functionsVerified: tot.functionsVerified,
      functionsUnverified: tot.functionsUnverified,
      inputsRun: tot.inputsRun,
      possessions: tot.possessions,
      exorcisms: tot.exorcisms,
    };
  } catch {
    return null;
  }
}

/** Whether `name@version` is already on the registry. Returns `null` when the
 *  registry could not be reached (distinct from "not present"). `npm view`
 *  exits non-zero with an E404 when the package does not exist. */
async function registryHas(spawn: Spawner, name: string, cwd: string): Promise<boolean | null> {
  const result = await spawn("npm", {
    args: ["view", name, "version", "--json"],
    cwd,
    timeoutMs: 60_000,
  });
  if (result.timedOut) return null;
  if (result.code === 0 && result.stdout.trim() !== "") return true;
  const combined = `${result.stdout}\n${result.stderr}`;
  if (/E404|not found|is not in this registry/i.test(combined)) return false;
  // Any other failure (auth, network) is "unknown", never a false "clear".
  return null;
}

interface PackList {
  files: string[];
  sizeBytes: number;
}

/** Run `npm pack --dry-run --json` in `dir` and parse the packed file list and
 *  unpacked size. */
async function packDryRun(spawn: Spawner, dir: string): Promise<PackList> {
  const result = await spawn("npm", {
    args: ["pack", "--dry-run", "--json"],
    cwd: dir,
    timeoutMs: 120_000,
  });
  try {
    const parsed = JSON.parse(result.stdout) as Array<{
      files?: Array<{ path: string }>;
      size?: number;
      unpackedSize?: number;
    }>;
    const entry = parsed[0] ?? {};
    const files = (entry.files ?? []).map((f) => f.path);
    const sizeBytes = entry.size ?? entry.unpackedSize ?? 0;
    return { files, sizeBytes };
  } catch {
    return { files: [], sizeBytes: 0 };
  }
}

/**
 * Pack the staging dir, install the tarball into a temp project, and call each
 * surface function once with a sampled input, comparing against the recorded
 * risen outcome. Returns the samples (with observed outcomes) for
 * `smokeMismatches` to judge.
 */
async function smokeTest(
  spawn: Spawner,
  staging: string,
  name: string,
  corpse: { name: string; version: string },
  record: CryptRecord,
  cryptDir: string,
): Promise<SmokeSample[]> {
  // Build the sample set from the record's ground-truth surface and the ritual
  // log's recorded risen outcomes (one input per function).
  const samplesIn = buildSmokeSamples(record, cryptDir);
  if (samplesIn.length === 0) return [];

  // Pack a real tarball.
  const packResult = await spawn("npm", {
    args: ["pack", "--json"],
    cwd: staging,
    timeoutMs: 120_000,
  });
  let tarball = "";
  try {
    const parsed = JSON.parse(packResult.stdout) as Array<{ filename?: string }>;
    tarball = parsed[0]?.filename ?? "";
  } catch {
    tarball = "";
  }
  if (tarball === "") return samplesIn.map((s) => ({ ...s, observed: crash("npm pack produced no tarball") }));

  // Install into a temp project under the OS temp dir.
  const projectDir = mkdtempSync(join(tmpdir(), "revenant-smoke-"));
  try {
    writeFileSync(
      join(projectDir, "package.json"),
      JSON.stringify({ name: "revenant-smoke", private: true, version: "0.0.0" }) + "\n",
      "utf8",
    );
    const install = await spawn("npm", {
      args: ["install", "--no-save", "--no-audit", "--no-fund", join(staging, tarball)],
      cwd: projectDir,
      timeoutMs: 180_000,
    });
    if (install.code !== 0) {
      return samplesIn.map((s) => ({ ...s, observed: crash(`install failed: ${install.stderr}`) }));
    }

    // Require under the scoped name and call each function in a child process.
    const runnerPath = join(projectDir, "smoke-runner.mjs");
    const scopedBare = name.replace(/@[^/@]+$/, ""); // strip trailing @version
    writeFileSync(runnerPath, smokeRunnerSource(scopedBare), "utf8");
    const calls = samplesIn.map((s) => ({ fn: s.fn, input: s.input }));
    const run = await spawn("node", {
      args: [runnerPath],
      cwd: projectDir,
      timeoutMs: 60_000,
      input: JSON.stringify(calls),
    });
    const observed = parseSmokeOutput(run.stdout, samplesIn.length);
    return samplesIn.map((s, i) => ({ ...s, observed: observed[i] ?? crash("no observed outcome") }));
  } finally {
    rmSync(projectDir, { recursive: true, force: true });
  }
}

function crash(message: string): LooseOutcome {
  return { kind: "crash", message };
}

/** Read one sampled input + recorded risen outcome per surface function from
 *  the ritual log. */
function buildSmokeSamples(
  record: CryptRecord,
  cryptDir: string,
): Array<Omit<SmokeSample, "observed">> {
  const surface = record.trial.groundTruthExports ?? [];
  const path = join(cryptDir, "ritual.json");
  if (!existsSync(path)) return [];
  let events: unknown[];
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!Array.isArray(parsed)) return [];
    events = parsed;
  } catch {
    return [];
  }
  const samples: Array<Omit<SmokeSample, "observed">> = [];
  for (const exp of surface) {
    const ev = events.find(
      (e): e is { fn: string; input: unknown[]; risen: LooseOutcome } =>
        typeof e === "object" &&
        e !== null &&
        (e as { type?: unknown }).type === "trial-input" &&
        (e as { fn?: unknown }).fn === exp.name,
    );
    if (!ev || !Array.isArray(ev.input)) continue;
    samples.push({ fn: exp.name, input: ev.input, recorded: ev.risen });
  }
  return samples;
}

/** The source of the child process that requires the installed package and
 *  calls each function, printing one JSON outcome per line. */
function smokeRunnerSource(packageName: string): string {
  return `
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let mod;
try { mod = require(${JSON.stringify(packageName)}); }
catch (e) { process.stdout.write(JSON.stringify({ kind: "crash", message: String(e && e.message || e) }) + "\\n"); process.exit(0); }
const api = (mod && mod.default && typeof mod.default === "object") ? { ...mod.default, ...mod } : mod;
let input = "";
process.stdin.on("data", (d) => { input += d; });
process.stdin.on("end", () => {
  let calls = [];
  try { calls = JSON.parse(input); } catch {}
  for (const call of calls) {
    try {
      const fn = api[call.fn] ?? (call.fn === "default" ? api : undefined) ?? (call.fn === "module.exports" ? api : undefined);
      if (typeof fn !== "function") { process.stdout.write(JSON.stringify({ kind: "crash", message: "not a function: " + call.fn }) + "\\n"); continue; }
      const value = fn(...call.input);
      process.stdout.write(JSON.stringify({ kind: "return", value }) + "\\n");
    } catch (e) {
      process.stdout.write(JSON.stringify({ kind: "throw", errorClass: (e && e.constructor && e.constructor.name) || "Error", message: String(e && e.message || e) }) + "\\n");
    }
  }
});
`;
}

/** Parse the runner's line-delimited JSON outcomes. */
function parseSmokeOutput(stdout: string, expected: number): LooseOutcome[] {
  const lines = stdout.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
  const out: LooseOutcome[] = [];
  for (const line of lines) {
    try {
      out.push(JSON.parse(line) as LooseOutcome);
    } catch {
      out.push(crash(`unparseable runner output: ${line}`));
    }
  }
  while (out.length < expected) out.push(crash("runner produced too few outcomes"));
  return out;
}

/** Count advisories the record marks `fixed`. */
function countAdvisoriesFixed(record: CryptRecord): number {
  const acc = record.trial.advisoryAccounting;
  if (!acc || !acc.known) return 0;
  return acc.dispositions.filter((d) => d.status === "fixed").length;
}

function advisoriesHow(record: CryptRecord): string {
  const n = countAdvisoriesFixed(record);
  return n === 0
    ? "no advisories required a fix"
    : "each checked against the upstream fixed version the advisory names (oracle)";
}

function authorOf(manifest: Record<string, unknown>): string {
  const a = manifest.author;
  if (typeof a === "string") return a;
  if (a && typeof a === "object" && typeof (a as { name?: unknown }).name === "string") {
    return (a as { name: string }).name;
  }
  return "the original author";
}

function trialUrl(corpse: { name: string; version: string }): string {
  return `https://revenant-fawn.vercel.app/trial/${corpse.name}/${corpse.version}`;
}

function ritualUrl(corpse: { name: string; version: string }): string {
  return `https://revenant-fawn.vercel.app/ritual/${corpse.name}/${corpse.version}`;
}

/**
 * On a successful execute publish only: set `record.risen.publishedAs` and
 * append a `published` ritual event (Requirement 16.9). The worker writes these
 * — never a human — and only after a real publish.
 */
function recordPublished(
  cryptDir: string,
  name: string,
  url: string,
): void {
  const recordPath = join(cryptDir, "record.json");
  const record = JSON.parse(readFileSync(recordPath, "utf8")) as CryptRecord;
  record.risen.publishedAs = name;
  writeFileSync(recordPath, JSON.stringify(record, null, 2) + "\n", "utf8");

  const ritualPath = join(cryptDir, "ritual.json");
  if (existsSync(ritualPath)) {
    const log = JSON.parse(readFileSync(ritualPath, "utf8")) as unknown[];
    if (Array.isArray(log)) {
      // The `published` event's `t` is milliseconds since run start. We append
      // after the final event, so use its `t` + 1 to keep the log's time order
      // non-decreasing (a validated invariant).
      const last = log[log.length - 1] as { t?: number } | undefined;
      const t = typeof last?.t === "number" ? last.t + 1 : 0;
      log.push({ type: "published", t, name, url });
      writeFileSync(ritualPath, JSON.stringify(log, null, 2) + "\n", "utf8");
    }
  }
}

const USAGE = `Usage: npm run publish-risen -- <name>@<version> [--scope @x] [--execute]

Publishes an already-verified risen build from crypt/<name>@<version>/risen,
staged under a scoped name. Defaults to a DRY RUN; pass --execute to publish.
Scope comes from --scope or NPM_SCOPE.`;

/** Parse argv into publish flags. */
export function parsePublishArgs(argv: string[]): PublishFlags {
  let target: string | null = null;
  let scope: string | null = null;
  let execute = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--execute") execute = true;
    else if (a === "--scope") scope = argv[++i] ?? null;
    else if (a.startsWith("--scope=")) scope = a.slice("--scope=".length);
    else if (!a.startsWith("-")) target = a;
  }
  if (target === null) throw new Error(`missing target\n\n${USAGE}`);
  return { target, scope, execute };
}

/** CLI main: parse argv, run publishRisen, set exit code. Bundled and run by
 *  `scripts/publish-risen.mjs` exactly as `resurrect.ts` is. */
export async function main(argv: string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  let flags: PublishFlags;
  try {
    flags = parsePublishArgs(argv);
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    return 2;
  }
  const { nodeSpawner } = await import("./spawn");
  const repoRoot = process.cwd();
  const repoUrl = resolveRepoUrl(repoRoot);
  const outcome = await publishRisen(nodeSpawner, { ...flags, repoRoot, repoUrl });
  if (!outcome.gates.allowed) return 1;
  if (flags.execute && !outcome.published) return 1;
  return 0;
}

/** Resolve the repository URL for the staged manifest from the root
 *  package.json `repository` field or the git remote. Falls back to the known
 *  project URL. */
function resolveRepoUrl(repoRoot: string): string {
  const pkgPath = join(repoRoot, "package.json");
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { repository?: unknown };
    const repo = pkg.repository;
    if (typeof repo === "string") return repo;
    if (repo && typeof repo === "object" && typeof (repo as { url?: unknown }).url === "string") {
      return (repo as { url: string }).url;
    }
  } catch {
    // fall through
  }
  // Read the git remote without spawning: parse .git/config.
  try {
    const cfg = readFileSync(join(repoRoot, ".git", "config"), "utf8");
    const m = cfg.match(/\[remote "origin"\][^[]*?url\s*=\s*(\S+)/);
    if (m) return `git+${m[1]}`;
  } catch {
    // fall through
  }
  return "git+https://github.com/Abm32/revenant.git";
}
