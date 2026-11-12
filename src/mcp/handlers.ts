// Tool handlers for the Revenant MCP server.
// Contract: see .kiro/specs/revenant-core/design.md (`src/mcp/server.ts`) and
// Requirements 9.1, 9.2, 9.3 in .kiro/specs/revenant-core/requirements.md.
//
// The handlers wrap the same pure library functions the web app uses
// (`collectFacts` + `verdict`, `parseInput` + `scanStream`) and convert any
// failure into an MCP *error result* — `{ content, isError: true }` — rather
// than throwing, so a bad tool call never terminates the server
// (Requirement 9.3).
//
// Everything that touches the network or the filesystem is injected as a seam
// so these handlers can be unit-tested without a server, the network, or real
// files (see .kiro/steering/testing.md, "Network": tests never hit the
// network).

import type { DependencyFacts, ScanLine, VerdictResult } from "@/lib/types";
import { parseInput } from "@/lib/manifest";
import { collectFacts as realCollectFacts } from "@/lib/sources";
import { scanStream as realScanStream } from "@/app/api/scan/scan-core";
import { verdict as realVerdict } from "@/lib/verdict";

/** Shape every handler returns: MCP tool result content plus the structured
 *  payload. The server turns `data` into `structuredContent` and `content`
 *  into the text block; a failure sets `isError`. Keeping this plain (not the
 *  SDK's `CallToolResult`) lets the handlers be tested without importing the
 *  SDK. */
export interface ToolResult {
  /** Human-readable summary, always present. */
  text: string;
  /** Structured payload for programmatic consumers, present on success. */
  data?: unknown;
  /** True when the tool failed (Requirement 9.3). */
  isError?: boolean;
}

// --- revenant_verdict ------------------------------------------------------

/** Structured success payload of `revenant_verdict` (Requirement 9.1). */
export interface VerdictToolData {
  name: string;
  range: string;
  resolvedVersion: string;
  verdict: VerdictResult["verdict"];
  reasons: VerdictResult["reasons"];
  facts: DependencyFacts;
}

export interface VerdictDeps {
  collectFacts?: typeof realCollectFacts;
  verdict?: typeof realVerdict;
  now?: Date;
}

/**
 * Return the verdict and reasons for one package name and version range
 * (Requirement 9.1). Collects facts from the public sources, then applies the
 * pure verdict engine. Any failure (an unexpected throw from the collector)
 * becomes an error result (Requirement 9.3).
 */
export async function runVerdictTool(
  args: { name: string; range: string },
  deps: VerdictDeps = {},
): Promise<ToolResult> {
  const collectFacts = deps.collectFacts ?? realCollectFacts;
  const verdict = deps.verdict ?? realVerdict;
  const now = deps.now ?? new Date();

  const name = typeof args.name === "string" ? args.name.trim() : "";
  const range = typeof args.range === "string" ? args.range.trim() : "";
  if (name === "") {
    return errorResult("`name` is required and must be a non-empty string.");
  }
  // An empty range means "any version"; normalize it to the wildcard so the
  // registry resolver has something valid to work with.
  const effectiveRange = range === "" ? "*" : range;

  try {
    const facts = await collectFacts({ name, range: effectiveRange }, now);
    const result = verdict(facts, now);
    const data: VerdictToolData = {
      name,
      range: effectiveRange,
      resolvedVersion: facts.resolvedVersion,
      verdict: result.verdict,
      reasons: result.reasons,
      facts,
    };
    const versionText = facts.resolvedVersion
      ? `${name}@${facts.resolvedVersion}`
      : `${name} (version unresolved)`;
    return {
      text: `${versionText}: ${result.verdict} — ${summarizeReasons(result)}`,
      data,
    };
  } catch (err) {
    return errorResult(`Could not determine a verdict for ${name}: ${messageOf(err)}`);
  }
}

// --- revenant_scan ---------------------------------------------------------

/** One plot in the structured scan payload. */
export interface ScanPlot {
  facts: DependencyFacts;
  verdict: VerdictResult;
}

/** Structured success payload of `revenant_scan` (Requirement 9.2). */
export interface ScanToolData {
  path: string;
  plots: ScanPlot[];
  skipped: Extract<ScanLine, { type: "done" }>["skipped"];
  truncated: boolean;
  scanned: number;
}

export interface ScanDeps {
  /** Read a manifest file's text. Injected so tests never touch the disk. */
  readFile?: (path: string) => Promise<string>;
  /** The scan generator; injected so tests never touch the network. */
  scanStream?: typeof realScanStream;
  now?: Date;
}

/**
 * Scan the `package.json` at `path` and return the graveyard as structured
 * data (Requirement 9.2). Reads the file, then drives the same `scanStream`
 * the web route uses, collecting every `plot` line and the terminal `done`.
 *
 * A missing file, an unreadable file, or input that is not a valid manifest
 * all become error results naming the problem (Requirement 9.3); the server
 * keeps running.
 */
export async function runScanTool(
  args: { path: string },
  deps: ScanDeps = {},
): Promise<ToolResult> {
  const readFile = deps.readFile ?? defaultReadFile;
  const scanStream = deps.scanStream ?? realScanStream;
  const now = deps.now ?? new Date();

  const path = typeof args.path === "string" ? args.path.trim() : "";
  if (path === "") {
    return errorResult("`path` is required and must be a non-empty string.");
  }

  let text: string;
  try {
    text = await readFile(path);
  } catch (err) {
    return errorResult(`Could not read ${path}: ${messageOf(err)}`);
  }

  // Validate before scanning so a non-manifest path fails fast with the same
  // expectation message the web app uses (Requirement 1.3 via parseInput).
  const parsed = parseInput(text);
  if (parsed.kind === "invalid") {
    return errorResult(`${path} is not a valid package.json: ${parsed.expected}`);
  }
  if (parsed.kind === "repo") {
    return errorResult(
      `${path} contained a GitHub URL, not package.json text. ` +
        "revenant_scan expects a local manifest file.",
    );
  }

  const plots: ScanPlot[] = [];
  let done: Extract<ScanLine, { type: "done" }> | null = null;
  try {
    for await (const line of scanStream(text, { now })) {
      if (line.type === "plot") {
        plots.push({ facts: line.facts, verdict: line.verdict });
      } else {
        done = line;
      }
    }
  } catch (err) {
    return errorResult(`Scan of ${path} failed: ${messageOf(err)}`);
  }

  const data: ScanToolData = {
    path,
    plots,
    skipped: done?.skipped ?? [],
    truncated: done?.truncated ?? false,
    scanned: done?.scanned ?? plots.length,
  };

  return { text: summarizeScan(data), data };
}

// --- shared helpers --------------------------------------------------------

async function defaultReadFile(path: string): Promise<string> {
  const { readFile } = await import("node:fs/promises");
  return readFile(path, "utf8");
}

function errorResult(text: string): ToolResult {
  return { text, isError: true };
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function summarizeReasons(result: VerdictResult): string {
  if (result.reasons.length === 0) {
    return "no notable facts";
  }
  return result.reasons.map((r) => r.note).join("; ");
}

function summarizeScan(data: ScanToolData): string {
  const counts = new Map<VerdictResult["verdict"], number>();
  for (const plot of data.plots) {
    counts.set(plot.verdict.verdict, (counts.get(plot.verdict.verdict) ?? 0) + 1);
  }
  const order: VerdictResult["verdict"][] = ["dead", "dying", "dormant", "alive"];
  const parts = order
    .filter((v) => (counts.get(v) ?? 0) > 0)
    .map((v) => `${counts.get(v)} ${v}`);
  const summary = parts.length > 0 ? parts.join(", ") : "no scannable dependencies";
  const extras: string[] = [];
  if (data.skipped.length > 0) extras.push(`${data.skipped.length} skipped`);
  if (data.truncated) extras.push("truncated at 200");
  const tail = extras.length > 0 ? ` (${extras.join(", ")})` : "";
  return `Scanned ${data.path}: ${summary}${tail}.`;
}
