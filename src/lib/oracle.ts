// Advisory-fix oracle: judge every claimed `fixed` disposition against the
// upstream fixed version the advisory itself names (revenant-hardening task 12,
// Requirement 11).
// Contract: see .kiro/specs/revenant-hardening/design.md ("Advisory-fix
// oracle") and Requirement 11.3, 11.6, 11.7, 11.8, 11.9, 11.11.
//
// This module is pure: it takes plain data (booleans the trial computed with
// its own `outcomesAgree`) and returns plain data, reads no clock and performs
// no I/O, so every decision here is property-testable (Properties 15-18). The
// trial gathers the oracle evidence by running the corpse, risen, and upstream
// child processes; this module only decides what that evidence means.

/**
 * How the risen package compares to the upstream fixed version on one witness
 * input (Requirement 11.4). `risenAgreesWithUpstream` is the trial's own
 * `outcomesAgree(risen, upstream)` for that input. Agreement is only ever
 * required on the witnesses and attack inputs, never across the whole API.
 */
export interface UpstreamComparison {
  input: unknown[];
  risenAgreesWithUpstream: boolean;
}

/**
 * One attack input and what happened on it (Requirement 11.5, 11.6). An attack
 * input is an input on which the corpse and the upstream fixed version differ,
 * i.e. a demonstration of the vulnerability. `risenEqualsCorpse` — the trial's
 * own `outcomesAgree(risen, corpse)` — is the dangerous case: the fix changed
 * nothing there, so the advisory is still open on this input.
 */
export interface AttackInput {
  input: unknown[];
  risenEqualsCorpse: boolean;
}

/**
 * The oracle evidence gathered for one advisory the necromancer claimed
 * `fixed`, or the recorded absence of an oracle (Requirement 11.3).
 *
 *  - `hasOracle: false` means the advisory named no fixed version, or the named
 *    fixed version could not be fetched or exhumed, or it did not expose the
 *    affected export — never treated as evidence that the fix is correct.
 *  - `hasOracle: true` carries the upstream version, the affected export, the
 *    per-witness upstream comparisons, and the attack inputs found.
 */
export type OracleResult =
  | { id: string; hasOracle: false; why: string }
  | {
      id: string;
      hasOracle: true;
      upstreamVersion: string;
      export: string;
      witnesses: UpstreamComparison[];
      attackInputs: AttackInput[];
    };

/**
 * The disposition the pipeline computes from oracle evidence, overriding the
 * necromancer's self-declared claim (Requirement 11.7, 11.8, 11.9):
 *  - `"fixed"`                  checked against an oracle and genuinely fixed;
 *  - `"open"`                   an attack input or witness still fails;
 *  - `"fix-claimed-unverified"` no oracle was available to check the claim.
 */
export type CheckedStatus = "fixed" | "open" | "fix-claimed-unverified";

/**
 * The checked disposition for one advisory the necromancer claimed `fixed`,
 * decided purely from oracle evidence (Properties 15-17). This function never
 * reads the necromancer's self-declared status; it reads only behaviour
 * measured against the upstream fix.
 *
 *  - no oracle                                  ⇒ `"fix-claimed-unverified"`;
 *  - any attack input with `risenEqualsCorpse`  ⇒ `"open"` (fix incomplete);
 *  - any witness where risen diverges upstream  ⇒ `"open"` (fix wrong where
 *                                                  the necromancer declared it);
 *  - oracle present, every attack input risen≠corpse, every witness agrees
 *                                               ⇒ `"fixed"`.
 *
 * The ONLY path to `"fixed"` requires `hasOracle: true`, so with no oracle the
 * result is never `"fixed"` (Property 17). Adding an attack input on which
 * risen equals corpse can only move a `"fixed"` to `"open"`, never the reverse
 * (Property 16). Pure.
 */
export function checkedStatus(result: OracleResult): CheckedStatus {
  if (!result.hasOracle) return "fix-claimed-unverified";
  const attackSurvived = result.attackInputs.some((a) => a.risenEqualsCorpse);
  if (attackSurvived) return "open";
  const witnessDiverged = result.witnesses.some((w) => !w.risenAgreesWithUpstream);
  if (witnessDiverged) return "open";
  return "fixed";
}

/**
 * The attack inputs on which the fix failed (the risen package still behaves
 * like the corpse), for the crypt record and the trial report (Requirement
 * 11.6, 11.7, 11.9). Empty when there is no oracle or every attack input was
 * genuinely fixed. Pure.
 */
export function survivingAttackInputs(result: OracleResult): unknown[][] {
  if (!result.hasOracle) return [];
  return result.attackInputs.filter((a) => a.risenEqualsCorpse).map((a) => a.input);
}

/**
 * Pick the oracle target version from an advisory's declared fixed versions:
 * the lowest fixed version by semver (the first release in which the advisory
 * declares itself fixed — Requirement 11.1 glossary). Returns `null` when the
 * list is empty, i.e. the advisory names no fixed version and so has no oracle
 * (Requirement 11.3). Pure: a total order over plain version strings, no I/O.
 *
 * Versions that do not parse as `major.minor.patch` sort after those that do,
 * so a malformed entry never masks a usable one.
 */
export function firstFixedVersion(fixedVersions: readonly string[]): string | null {
  const parsed = fixedVersions
    .map((v) => ({ v, key: parseSemver(v) }))
    .filter((p): p is { v: string; key: [number, number, number] } => p.key !== null);
  if (parsed.length === 0) return null;
  parsed.sort((a, b) => compareSemver(a.key, b.key));
  return parsed[0]!.v;
}

/** Parse a bare `major.minor.patch` into a numeric tuple, or `null`. Only the
 *  release triple is considered; pre-release/build suffixes are ignored for
 *  ordering, which is enough to pick the lowest fixed release. */
function parseSemver(version: string): [number, number, number] | null {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function compareSemver(a: [number, number, number], b: [number, number, number]): number {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  }
  return 0;
}

/**
 * The oracle evidence attached to one `fixed` disposition, or `null` when none
 * is present (Requirement 11.10). A crypt record written before Requirement 11
 * has no `oracle` field on its dispositions, so this reports the oracle result
 * as absent — never as a passed oracle check. Pure.
 */
export function dispositionOracleResult(
  disposition: { status: string; oracle?: OracleResult },
): OracleResult | null {
  return disposition.status === "fixed" && disposition.oracle ? disposition.oracle : null;
}

/**
 * Whether a `fixed` disposition was actually checked against an oracle
 * (Requirement 11.10). `false` for a record written before Requirement 11 (no
 * `oracle` field): its claim was never oracle-checked, so it must never be
 * presented as a passed check. Pure.
 */
export function wasOracleChecked(
  disposition: { status: string; oracle?: OracleResult },
): boolean {
  const oracle = dispositionOracleResult(disposition);
  return oracle !== null && oracle.hasOracle === true;
}

/** One line of plain-words oracle disposition for the trial report
 *  (Requirement 11.9). Never prints "fixed" for a claim with no oracle. Pure. */
export function oracleDispositionLine(result: OracleResult): string {
  const status = checkedStatus(result);
  if (!result.hasOracle) {
    return `${result.id}: fix claimed but unverified — no upstream fixed version available (${result.why})`;
  }
  if (status === "open") {
    const survivors = survivingAttackInputs(result);
    if (survivors.length > 0) {
      return `${result.id}: open — still vulnerable on ${survivors.length} input(s): ${survivors
        .map((s) => JSON.stringify(s))
        .join(", ")}`;
    }
    return `${result.id}: open — risen diverges from the upstream fix on a declared witness`;
  }
  return `${result.id}: fixed (checked against upstream ${result.upstreamVersion})`;
}
