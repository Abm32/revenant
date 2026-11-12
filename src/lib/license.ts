// Pure license gate for Revenant.
// Contract: see .kiro/specs/revenant-core/design.md (`src/lib/license.ts`)
// and Requirement 5.1-5.2 in .kiro/specs/revenant-core/requirements.md.
//
// `licenseGate(license)` decides whether a corpse may be resurrected. It is a
// pure function of its single argument (no I/O, no clock); see
// .kiro/steering/testing.md, "What must be pure". The gate is closed by
// default: only an exact, case-insensitive match against the permissive
// allow-list is allowed. Everything else — missing, unrecognized, or an SPDX
// compound expression (`OR`/`AND`) — is refused, and the refusal states the
// license that was found (Requirement 5.2).

/** Permissive licenses Revenant may fork (Requirement 5.1). Stored in their
 *  canonical SPDX form; matching is case-insensitive. */
export const ALLOWED_LICENSES = [
  "MIT",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "0BSD",
  "Unlicense",
] as const;

export type AllowedLicense = (typeof ALLOWED_LICENSES)[number];

export interface LicenseGateResult {
  /** True only for an exact (case-insensitive) match against the allow-list. */
  allowed: boolean;
  /** The license value as reported to the caller, for the refusal message.
   *  `null`/empty input is reported as the literal string "none". */
  found: string;
}

/** Lower-cased allow-list for O(1) case-insensitive membership tests. */
const ALLOWED_LOWER = new Set<string>(ALLOWED_LICENSES.map((l) => l.toLowerCase()));

/** Marker used by callers/UI when no license was declared at all. */
const NONE = "none";

/**
 * Gate resurrection on a corpse's declared license.
 *
 * Allowed only when `license`, trimmed and lower-cased, exactly equals one of
 * `ALLOWED_LICENSES`. SPDX compound expressions such as `"MIT OR Apache-2.0"`
 * are refused in v1 (design.md): they are not exact single-token matches, so
 * they fall through to the refusal path like any other unrecognized value.
 *
 * @param license the declared license string, or `null` when none is declared.
 * @returns `{ allowed, found }`. `found` echoes the input (or `"none"`).
 */
export function licenseGate(license: string | null): LicenseGateResult {
  if (license === null) {
    return { allowed: false, found: NONE };
  }

  const trimmed = license.trim();
  if (trimmed === "") {
    return { allowed: false, found: NONE };
  }

  const allowed = ALLOWED_LOWER.has(trimmed.toLowerCase());
  return { allowed, found: trimmed };
}
