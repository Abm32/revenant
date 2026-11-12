// Pure NDJSON stream decoding for the graveyard client (task 8.3).
// The scan endpoint streams newline-delimited JSON `ScanLine`s
// (see src/app/api/scan/route.ts). Parsing a chunked byte stream into whole
// lines is fiddly: a chunk can split a line in the middle. `NdjsonDecoder`
// buffers the tail and emits only complete `ScanLine`s, so the component logic
// stays simple. Kept pure (string in, parsed lines out) so it can be unit
// tested without a network or a DOM (see .kiro/steering/testing.md).

import type { ScanLine } from "@/lib/types";

/**
 * Incremental NDJSON decoder. Feed it decoded text chunks with `push`; it
 * returns the `ScanLine`s completed by that chunk. Call `flush` at end of
 * stream to parse any trailing line without a newline. Malformed lines are
 * skipped rather than thrown, so one bad line cannot break the render.
 */
export class NdjsonDecoder {
  private buffer = "";

  push(chunk: string): ScanLine[] {
    this.buffer += chunk;
    const lines: ScanLine[] = [];
    let newlineIndex = this.buffer.indexOf("\n");
    while (newlineIndex !== -1) {
      const raw = this.buffer.slice(0, newlineIndex);
      this.buffer = this.buffer.slice(newlineIndex + 1);
      const parsed = parseLine(raw);
      if (parsed) lines.push(parsed);
      newlineIndex = this.buffer.indexOf("\n");
    }
    return lines;
  }

  /** Parse any buffered tail (a final line with no trailing newline). */
  flush(): ScanLine[] {
    const raw = this.buffer;
    this.buffer = "";
    const parsed = parseLine(raw);
    return parsed ? [parsed] : [];
  }
}

/** Parse one NDJSON line into a `ScanLine`, or null for blank/malformed input.
 *  Only the two known shapes are accepted; anything else is ignored. */
export function parseLine(raw: string): ScanLine | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  let value: unknown;
  try {
    value = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const line = value as { type?: unknown };
  if (line.type === "plot" || line.type === "done") {
    return value as ScanLine;
  }
  return null;
}
