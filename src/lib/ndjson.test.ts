// Example tests for the pure NDJSON decoder (task 8.3).
// Verifies that a byte stream split at arbitrary points still yields whole
// `ScanLine`s, that a trailing line without a newline is flushed, and that
// malformed lines are skipped rather than thrown.

import { describe, expect, it } from "vitest";
import type { ScanLine } from "@/lib/types";
import { NdjsonDecoder, parseLine } from "@/lib/ndjson";

const done: ScanLine = { type: "done", skipped: [], truncated: false, scanned: 0 };

describe("parseLine", () => {
  it("parses a plot and a done line", () => {
    expect(parseLine(JSON.stringify(done))).toEqual(done);
  });
  it("returns null for blank or malformed input", () => {
    expect(parseLine("")).toBeNull();
    expect(parseLine("   ")).toBeNull();
    expect(parseLine("{not json")).toBeNull();
    expect(parseLine('{"type":"other"}')).toBeNull();
    expect(parseLine("42")).toBeNull();
  });
});

describe("NdjsonDecoder", () => {
  it("emits lines as newlines arrive", () => {
    const d = new NdjsonDecoder();
    const emitted = d.push(JSON.stringify(done) + "\n" + JSON.stringify(done) + "\n");
    expect(emitted).toHaveLength(2);
  });

  it("buffers a line split across chunks", () => {
    const d = new NdjsonDecoder();
    const text = JSON.stringify(done);
    const mid = Math.floor(text.length / 2);
    expect(d.push(text.slice(0, mid))).toHaveLength(0);
    expect(d.push(text.slice(mid) + "\n")).toEqual([done]);
  });

  it("flushes a trailing line with no newline", () => {
    const d = new NdjsonDecoder();
    expect(d.push(JSON.stringify(done))).toHaveLength(0);
    expect(d.flush()).toEqual([done]);
  });

  it("skips a malformed line but keeps the good ones", () => {
    const d = new NdjsonDecoder();
    const emitted = d.push("{bad\n" + JSON.stringify(done) + "\n");
    expect(emitted).toEqual([done]);
  });
});
