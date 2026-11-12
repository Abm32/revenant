// exhume: download the corpse tarball, verify integrity, extract safely, and
// gate on license (task 10.2).
// Contract: see .kiro/specs/revenant-core/design.md ("Worker", exhume) and
// Requirement 6.1, 6.5, 5.1, 5.2, 5.3.
//
// Steps:
//   1. Download the registry tarball into the scratch directory.
//   2. Verify it against the registry `integrity` hash (SRI `sha512-…` or a
//      legacy hex shasum) before touching its contents (Requirement 6.1;
//      security note in design.md: verify before extraction).
//   3. Extract the gzipped tar into `corpse/`, rejecting any entry whose path
//      escapes the scratch directory (security note: reject path escapes).
//   4. Run `licenseGate` on the package's declared license; refuse a corpse we
//      have no right to fork (Requirement 5.1, 5.2). The original LICENSE file
//      is preserved by extraction so copyright notices survive (Requirement
//      5.3) — the necromancer is told not to touch it.
//
// `fetch` is injected (defaults to global fetch) so tests supply a fake and
// never hit the network (.kiro/steering/testing.md).

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, normalize, sep } from "node:path";
import { gunzipSync } from "node:zlib";
import { licenseGate, type LicenseGateResult } from "../lib/license";
import { StageError } from "./types";

/** Minimal fetch surface the exhume step needs (download bytes). Injectable. */
export type FetchLike = (url: string) => Promise<{
  ok: boolean;
  status: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
}>;

export interface ExhumeInput {
  name: string;
  resolvedVersion: string;
  tarballUrl: string;
  /** Registry integrity: an SRI string (`sha512-<base64>`) or a hex shasum. */
  integrity: string;
  /** Declared license from the registry (Requirement 5.1). */
  license: string | null;
  /** Scratch directory root, e.g. `.morgue/<name>@<version>`. */
  scratchDir: string;
}

export interface ExhumeResult {
  /** Directory the corpse source was extracted into (`<scratchDir>/corpse`). */
  corpseDir: string;
  /** The license gate decision (Requirement 5.2). */
  license: LicenseGateResult;
  /** Number of files written. */
  fileCount: number;
}

/**
 * Exhume the corpse: download, verify integrity, extract safely, gate license.
 *
 * Throws `StageError('exhume', …)` on download failure, integrity mismatch,
 * unsafe tar entry, or a refused license, so the pipeline stops and leaves the
 * corpse untouched (Requirement 6.4).
 */
export async function exhume(
  input: ExhumeInput,
  fetchImpl: FetchLike = globalThis.fetch as unknown as FetchLike,
): Promise<ExhumeResult> {
  // Gate the license first: there is no point downloading a corpse we may not
  // fork, and the decision is stated with the license found (Requirement 5.2).
  const license = licenseGate(input.license);
  if (!license.allowed) {
    throw new StageError(
      "exhume",
      `license not permissive: found ${license.found}`,
      `refused to resurrect ${input.name}@${input.resolvedVersion}: license ${license.found} is not on the allow-list`,
    );
  }

  const res = await fetchImpl(input.tarballUrl).catch((err: unknown) => {
    throw new StageError("exhume", String(err), `tarball download failed: ${String(err)}`);
  });
  if (!res.ok) {
    throw new StageError(
      "exhume",
      `HTTP ${res.status}`,
      `tarball download failed: HTTP ${res.status} for ${input.tarballUrl}`,
    );
  }
  const bytes = Buffer.from(await res.arrayBuffer());

  verifyIntegrity(bytes, input.integrity);

  const corpseDir = join(input.scratchDir, "corpse");
  mkdirSync(corpseDir, { recursive: true });
  const fileCount = extractTarball(bytes, corpseDir);

  return { corpseDir, license, fileCount };
}

/** Verify downloaded bytes against the registry integrity string. Accepts an
 *  SRI value (`<algo>-<base64>`, algo in sha512/sha384/sha256/sha1) or a bare
 *  hex shasum (legacy sha1). Throws `StageError` on mismatch (Requirement 6.1). */
export function verifyIntegrity(bytes: Buffer, integrity: string): void {
  const sri = /^(sha512|sha384|sha256|sha1)-(.+)$/.exec(integrity.trim());
  if (sri) {
    const algo = sri[1]!;
    const expected = sri[2]!;
    const actual = createHash(algo).update(bytes).digest("base64");
    if (actual !== expected) {
      throw new StageError(
        "exhume",
        `expected ${algo} ${expected}, got ${actual}`,
        "tarball integrity check failed",
      );
    }
    return;
  }
  // Legacy shasum: hex-encoded sha1.
  const hex = integrity.trim().toLowerCase();
  if (/^[0-9a-f]{40}$/.test(hex)) {
    const actual = createHash("sha1").update(bytes).digest("hex");
    if (actual !== hex) {
      throw new StageError(
        "exhume",
        `expected sha1 ${hex}, got ${actual}`,
        "tarball integrity check failed",
      );
    }
    return;
  }
  throw new StageError(
    "exhume",
    `unrecognized integrity format: ${integrity}`,
    "cannot verify tarball integrity",
  );
}

/**
 * Extract a gzipped npm tarball into `destDir`. npm tarballs wrap everything
 * under a top-level `package/` directory, which is stripped. Any entry whose
 * resolved path escapes `destDir` (via `..` or an absolute path) is rejected
 * with a `StageError` (security note: reject path escapes). Returns the number
 * of regular files written. Pure tar parsing, no external dependency.
 */
export function extractTarball(gzipped: Buffer, destDir: string): number {
  const tar = gunzipSync(gzipped);
  let offset = 0;
  let fileCount = 0;
  const destRoot = normalize(destDir + sep);

  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    offset += 512;

    // A block of all-zero bytes marks end of archive.
    if (header.every((b) => b === 0)) break;

    const rawName = readString(header, 0, 100);
    if (rawName === "") continue;

    const sizeStr = readString(header, 124, 12).trim();
    const size = parseInt(sizeStr || "0", 8) || 0;
    const typeFlag = String.fromCharCode(header[156] ?? 0);

    // Strip the leading `package/` segment that npm tarballs use.
    const stripped = rawName.replace(/^package\//, "");

    const contentStart = offset;
    // tar pads each entry to a 512-byte boundary.
    offset += Math.ceil(size / 512) * 512;

    // Directory (type '5'), or path with trailing slash: nothing to write.
    if (typeFlag === "5" || stripped === "" || stripped.endsWith("/")) continue;
    // Only regular files (type '0' or legacy '\0'). Skip symlinks/links/etc.,
    // which could point outside the tree.
    if (typeFlag !== "0" && typeFlag !== "\0" && typeFlag !== "") continue;

    const target = normalize(join(destDir, stripped));
    if (!target.startsWith(destRoot) && target !== normalize(destDir)) {
      throw new StageError(
        "exhume",
        `tar entry escapes scratch directory: ${rawName}`,
        "refused unsafe tarball entry",
      );
    }

    const content = tar.subarray(contentStart, contentStart + size);
    mkdirSync(dirnameOf(target), { recursive: true });
    writeFileSync(target, content);
    fileCount++;
  }

  return fileCount;
}

/** Read a NUL-terminated ASCII field from a tar header block. */
function readString(block: Buffer, start: number, length: number): string {
  const slice = block.subarray(start, start + length);
  const nul = slice.indexOf(0);
  return slice.subarray(0, nul === -1 ? length : nul).toString("ascii");
}

function dirnameOf(p: string): string {
  const i = p.lastIndexOf(sep);
  return i === -1 ? p : p.slice(0, i);
}
