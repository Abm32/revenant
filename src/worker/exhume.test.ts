// Example tests for exhume (task 10.2).
// Requirement 6.1, 6.5, 5.1, 5.2, 5.3.
//
// A tiny gzipped tar is built in-memory so the test needs no network and no
// fixture binary. `fetch` is injected (tech.md/testing.md: tests never hit the
// network). Integrity is a real sha512 computed over the built bytes.

import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { exhume, extractTarball, verifyIntegrity, type FetchLike } from "./exhume";

/** Build a single ustar entry (512-byte header + padded content). */
function tarEntry(name: string, content: string, typeFlag = "0"): Buffer {
  const header = Buffer.alloc(512, 0);
  header.write(name, 0, "ascii"); // name (0..100)
  header.write("0000644\0", 100, "ascii"); // mode
  header.write("0000000\0", 108, "ascii"); // uid
  header.write("0000000\0", 116, "ascii"); // gid
  const size = Buffer.byteLength(content);
  header.write(size.toString(8).padStart(11, "0") + "\0", 124, "ascii"); // size (octal)
  header.write("00000000000\0", 136, "ascii"); // mtime
  header.write(typeFlag, 156, "ascii"); // typeflag
  header.write("ustar\0", 257, "ascii");
  header.write("00", 263, "ascii");
  // Checksum: fill with spaces, sum, then write octal.
  header.write("        ", 148, "ascii");
  let sum = 0;
  for (const b of header) sum += b;
  header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "ascii");

  const body = Buffer.alloc(Math.ceil(size / 512) * 512, 0);
  Buffer.from(content, "utf8").copy(body);
  return Buffer.concat([header, body]);
}

/** Build a gzipped npm-style tarball (entries under `package/`) plus two
 *  zero blocks marking end of archive. */
function buildTarball(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  for (const [name, content] of Object.entries(files)) {
    parts.push(tarEntry(`package/${name}`, content));
  }
  parts.push(Buffer.alloc(1024, 0)); // end-of-archive
  return gzipSync(Buffer.concat(parts));
}

function sri(bytes: Buffer): string {
  return "sha512-" + createHash("sha512").update(bytes).digest("base64");
}

/** Copy a Buffer's bytes into a fresh, non-shared ArrayBuffer. With
 *  @types/node 26, `Buffer.buffer` is typed `ArrayBufferLike` (it may be a
 *  SharedArrayBuffer), so a plain `.slice()` no longer satisfies the
 *  `Promise<ArrayBuffer>` that `FetchLike.arrayBuffer` promises. */
function toArrayBuffer(bytes: Buffer): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

function fakeFetch(bytes: Buffer, ok = true, status = 200): FetchLike {
  return async () => ({
    ok,
    status,
    arrayBuffer: async () => toArrayBuffer(bytes),
  });
}

let scratch: string;
beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "revenant-exhume-test-"));
});
afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe("exhume: happy path (Requirement 6.1, 6.5, 5.1)", () => {
  it("downloads, verifies integrity, extracts, and allows a permissive license", async () => {
    const tarball = buildTarball({
      "index.js": "module.exports = 1;\n",
      "LICENSE": "MIT License ...\n",
      "lib/util.js": "exports.x = 2;\n",
    });
    const result = await exhume(
      {
        name: "left-pad",
        resolvedVersion: "1.3.0",
        tarballUrl: "https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz",
        integrity: sri(tarball),
        license: "MIT",
        scratchDir: scratch,
      },
      fakeFetch(tarball),
    );

    expect(result.license.allowed).toBe(true);
    expect(result.fileCount).toBe(3);
    expect(readFileSync(join(result.corpseDir, "index.js"), "utf8")).toContain("module.exports");
    // LICENSE preserved so copyright survives (Requirement 5.3).
    expect(readFileSync(join(result.corpseDir, "LICENSE"), "utf8")).toContain("MIT");
    // Nested path extracted under corpse/.
    expect(readFileSync(join(result.corpseDir, "lib/util.js"), "utf8")).toContain("exports.x");
  });
});

describe("exhume: license gate (Requirement 5.2)", () => {
  it("refuses a non-permissive license without downloading", async () => {
    let fetched = false;
    const fetchImpl: FetchLike = async () => {
      fetched = true;
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) };
    };
    await expect(
      exhume(
        {
          name: "gpl-pkg",
          resolvedVersion: "1.0.0",
          tarballUrl: "https://example/x.tgz",
          integrity: "sha512-abc",
          license: "GPL-3.0",
          scratchDir: scratch,
        },
        fetchImpl,
      ),
    ).rejects.toMatchObject({ name: "StageError", stage: "exhume" });
    expect(fetched).toBe(false);
  });
});

describe("exhume: integrity (Requirement 6.1)", () => {
  it("rejects a tarball whose hash does not match", async () => {
    const tarball = buildTarball({ "index.js": "1" });
    const wrong = "sha512-" + createHash("sha512").update("other").digest("base64");
    await expect(
      exhume(
        {
          name: "p",
          resolvedVersion: "1.0.0",
          tarballUrl: "https://example/x.tgz",
          integrity: wrong,
          license: "MIT",
          scratchDir: scratch,
        },
        fakeFetch(tarball),
      ),
    ).rejects.toThrow(/integrity check failed/);
  });

  it("accepts a matching legacy hex shasum", () => {
    const bytes = Buffer.from("hello");
    const sha1 = createHash("sha1").update(bytes).digest("hex");
    expect(() => verifyIntegrity(bytes, sha1)).not.toThrow();
  });
});

describe("extractTarball: path safety (security note)", () => {
  it("rejects an entry that escapes the destination directory", () => {
    // Build a tarball with an entry that climbs out via `..`.
    const evil = Buffer.concat([
      tarEntry("package/../../escape.js", "nope"),
      Buffer.alloc(1024, 0),
    ]);
    const dest = join(scratch, "corpse");
    expect(() => extractTarball(gzipSync(evil), dest)).toThrow(/escapes|unsafe/);
  });
});

describe("exhume: download failure (Requirement 6.4)", () => {
  it("fails the stage on a non-ok HTTP response", async () => {
    const tarball = buildTarball({ "index.js": "1" });
    await expect(
      exhume(
        {
          name: "p",
          resolvedVersion: "1.0.0",
          tarballUrl: "https://example/missing.tgz",
          integrity: sri(tarball),
          license: "MIT",
          scratchDir: scratch,
        },
        fakeFetch(tarball, false, 404),
      ),
    ).rejects.toThrow(/HTTP 404/);
  });
});
