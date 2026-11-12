// Advisory accounting: carry the scan's advisories through the resurrection
// and account for each one (revenant-hardening task 11, Requirement 10).
// Contract: see .kiro/specs/revenant-hardening/design.md ("Advisories carried
// through and accounted for") and Requirement 10.3, 10.4, 10.6, 10.7, 10.10.
//
// This module is pure: it takes plain data and returns plain data, reads no
// clock and performs no I/O, so every decision here is property-testable
// (.kiro/steering/testing.md, Properties 11-13). The worker calls these over
// data it read from `risen/advisories.json` and from OSV; the web app calls
// `openAdvisoryLines` / `recordAdvisoryState` to show advisory state as text.

import type { OracleResult } from "./oracle";
import { checkedStatus, survivingAttackInputs } from "./oracle";

/** One advisory carried into the resurrection, from OSV (Requirement 10.1).
 *  `details` is the long OSV description; `fixedVersions` are the versions the
 *  advisory declares as fixed, so the necromancer knows the real fix. */
export interface AdvisoryRecord {
  id: string;
  summary: string;
  details: string;
  fixedVersions: string[];
}

/** The necromancer's disposition of one supplied advisory (Requirement 10.3),
 *  as refined by the upstream-oracle check (Requirement 11.7, 11.8).
 *
 *  - `fixed`: the fix was checked against the upstream oracle and holds. The
 *    optional `oracle` carries the evidence (set by the pipeline, not the
 *    necromancer).
 *  - `not-fixed`: the advisory is not fixed; the `reason` may be the
 *    necromancer's own, or — when the oracle downgraded a `fixed` claim — the
 *    surviving attack inputs on which the risen package still behaves like the
 *    corpse (Requirement 11.7).
 *  - `fix-claimed-unverified`: the necromancer claimed `fixed` but no upstream
 *    oracle was available to check it, so the claim is recorded unverified and
 *    is never publishable (Requirement 11.8). */
export type AdvisoryDisposition =
  | { id: string; status: "fixed"; exorcism?: string; rationale?: string; oracle?: OracleResult }
  | { id: string; status: "not-fixed"; reason: string; attackInputs?: unknown[][] }
  | { id: string; status: "fix-claimed-unverified"; reason: string };

/** The advisory accounting carried in the crypt record (Requirement 10.7).
 *  `known: false` means OSV could not be reached, so the advisories are
 *  unknown — never recorded as "none" (Requirement 10.6). */
export type AdvisoryAccounting =
  | { known: false; why: string }
  | { known: true; supplied: string[]; dispositions: AdvisoryDisposition[] };

/** The UI/record classification of a resurrection's advisory state:
 *   - `clear`   advisories known and every one fixed;
 *   - `open`    advisories known but at least one not-fixed;
 *   - `unknown` advisory data could not be fetched. */
export type AdvisoryState = "clear" | "open" | "unknown";

/**
 * True iff the set of accounted advisory ids equals the set of supplied ids,
 * each appearing exactly once (Property 11, Requirement 10.4). An id missing
 * from the dispositions, an extra id not supplied, or a duplicate id all make
 * the accounting incomplete. Pure.
 */
export function accountingComplete(
  supplied: readonly string[],
  dispositions: readonly AdvisoryDisposition[],
): boolean {
  const suppliedSet = new Set(supplied);
  if (suppliedSet.size !== supplied.length) {
    // Duplicate supplied ids: the supplied list itself is ill-formed.
    return false;
  }
  const seen = new Set<string>();
  for (const d of dispositions) {
    if (!suppliedSet.has(d.id)) return false; // extra id not supplied
    if (seen.has(d.id)) return false; // duplicate disposition
    seen.add(d.id);
  }
  return seen.size === suppliedSet.size; // every supplied id accounted for
}

/**
 * A resurrection is advisory-clear only when advisories are KNOWN, the
 * accounting is complete, and every supplied advisory is `fixed` — checked
 * against the upstream oracle (Requirement 11.7). Any `not-fixed` entry, any
 * `fix-claimed-unverified` entry (a claim no oracle could check — Requirement
 * 11.8), an incomplete accounting, or unknown advisory data is NOT clear and
 * therefore never publishable (Property 12, Property 17, Requirement 10.7).
 * Pure.
 */
export function advisoriesClear(accounting: AdvisoryAccounting): boolean {
  if (!accounting.known) return false;
  if (!accountingComplete(accounting.supplied, accounting.dispositions)) return false;
  return accounting.dispositions.every((d) => d.status === "fixed");
}

/** The advisory state of a resurrection, derived purely from its accounting. */
export function advisoryState(accounting: AdvisoryAccounting): AdvisoryState {
  if (!accounting.known) return "unknown";
  return advisoriesClear(accounting) ? "clear" : "open";
}

/**
 * The open advisories as short text lines for the trial report and tombstone
 * (Requirement 10.8, 10.6, 11.9). No advisory state is ever left to imagery
 * alone. An unknown accounting lists one line; otherwise every disposition
 * that is not a checked `fixed` is listed: `not-fixed` entries (including a
 * `fixed` claim the oracle downgraded, which carries the surviving attack
 * inputs) and `fix-claimed-unverified` entries (a claim no oracle could
 * check). Pure.
 */
export function openAdvisoryLines(accounting: AdvisoryAccounting): string[] {
  if (!accounting.known) {
    return [`advisory data unavailable (${accounting.why}); advisories unknown`];
  }
  const lines: string[] = [];
  for (const d of accounting.dispositions) {
    if (d.status === "not-fixed") {
      lines.push(`${d.id}: not fixed — ${d.reason}`);
    } else if (d.status === "fix-claimed-unverified") {
      lines.push(`${d.id}: fix claimed but unverified — ${d.reason}`);
    }
  }
  return lines;
}

// --- parsing -------------------------------------------------------------

/** The names of exorcisms a `fixed` disposition may legitimately reference,
 *  used by the caller to cross-check against declared exorcisms. Pure. */
export function referencedExorcisms(dispositions: readonly AdvisoryDisposition[]): string[] {
  const names: string[] = [];
  for (const d of dispositions) {
    if (d.status === "fixed" && typeof d.exorcism === "string" && d.exorcism.length > 0) {
      names.push(d.exorcism);
    }
  }
  return names;
}

/**
 * Validate a parsed `risen/advisories.json` value into `AdvisoryDisposition[]`.
 * Throws `TypeError` with a specific message on any shape error so the caller
 * can fail the modernize stage with a clear reason (Requirement 10.4). Pure
 * validation of already-read JSON — no I/O.
 */
export function parseAdvisoryAccounting(raw: unknown): AdvisoryDisposition[] {
  if (!Array.isArray(raw)) {
    throw new TypeError("advisories.json must be an array");
  }
  return raw.map((e, i) => parseDisposition(e, i));
}

function parseDisposition(e: unknown, i: number): AdvisoryDisposition {
  if (typeof e !== "object" || e === null || Array.isArray(e)) {
    throw new TypeError(`advisories[${i}] must be an object`);
  }
  const o = e as Record<string, unknown>;
  if (typeof o.id !== "string" || o.id.length === 0) {
    throw new TypeError(`advisories[${i}].id must be a non-empty string`);
  }
  if (o.status === "fixed") {
    const exorcism =
      typeof o.exorcism === "string" && o.exorcism.length > 0 ? o.exorcism : undefined;
    const rationale =
      typeof o.rationale === "string" && o.rationale.length > 0 ? o.rationale : undefined;
    if (exorcism === undefined && rationale === undefined) {
      throw new TypeError(
        `advisories[${i}] is 'fixed' but names neither an exorcism nor a rationale for why no behaviour changed`,
      );
    }
    return { id: o.id, status: "fixed", ...(exorcism ? { exorcism } : {}), ...(rationale ? { rationale } : {}) };
  }
  if (o.status === "not-fixed") {
    if (typeof o.reason !== "string" || o.reason.length === 0) {
      throw new TypeError(`advisories[${i}] is 'not-fixed' but carries no reason`);
    }
    const attackInputs = Array.isArray(o.attackInputs)
      ? (o.attackInputs as unknown[][])
      : undefined;
    return { id: o.id, status: "not-fixed", reason: o.reason, ...(attackInputs ? { attackInputs } : {}) };
  }
  if (o.status === "fix-claimed-unverified") {
    // The pipeline, not the necromancer, writes this status (Requirement
    // 11.8): a `fixed` claim with no upstream oracle to check it. We accept it
    // here so a committed record round-trips through the parser.
    if (typeof o.reason !== "string" || o.reason.length === 0) {
      throw new TypeError(`advisories[${i}] is 'fix-claimed-unverified' but carries no reason`);
    }
    return { id: o.id, status: "fix-claimed-unverified", reason: o.reason };
  }
  throw new TypeError(`advisories[${i}].status must be 'fixed', 'not-fixed', or 'fix-claimed-unverified'`);
}

// --- witness validation (Requirement 10.5, Property 13) ------------------

/**
 * Decide whether one exorcism witness is valid: the exorcism's predicate must
 * match the witness AND the corpse and risen must really differ on it
 * (`agreed === false`). A witness that agrees, or whose predicate does not
 * match, is invalid: a claimed fix that changes nothing observable is not a
 * real fix (Requirement 10.5). Pure — the caller supplies whether the
 * predicate matched and whether the two outcomes agreed (both decided with the
 * trial's own `outcomesAgree`).
 */
export function witnessValid(predicateMatched: boolean, outcomesAgreed: boolean): boolean {
  return predicateMatched && !outcomesAgreed;
}

// --- oracle-driven disposition rewrite (Requirement 11.7-11.9) -----------

/**
 * Rewrite the necromancer's self-declared dispositions into the dispositions
 * the pipeline computes from the upstream-oracle evidence (Requirement 11.7,
 * 11.8). For each advisory the necromancer marked `fixed` that has an oracle
 * result:
 *
 *  - `checkedStatus === "fixed"`  ⇒ keep it `fixed`, attaching the oracle
 *    evidence so the record shows the claim was checked;
 *  - `checkedStatus === "open"`   ⇒ turn it into `not-fixed`, carrying the
 *    surviving attack inputs so `advisoriesClear` treats it as open;
 *  - `checkedStatus === "fix-claimed-unverified"` (no oracle) ⇒ record that
 *    status, which `advisoriesClear` also treats as not clear.
 *
 * A `not-fixed` disposition the necromancer already declared is left untouched
 * (it was never a claim of safety). An advisory with no matching oracle result
 * (for example a `fixed` claim the pipeline could not build an oracle for) is
 * downgraded to `fix-claimed-unverified`. Pure: no I/O, no clock.
 */
export function applyOracleResults(
  dispositions: readonly AdvisoryDisposition[],
  oracleResults: readonly OracleResult[],
): AdvisoryDisposition[] {
  const byId = new Map(oracleResults.map((r) => [r.id, r]));
  return dispositions.map((d) => {
    if (d.status !== "fixed") return d;
    const result = byId.get(d.id);
    if (!result) {
      // A `fixed` claim with no oracle evidence at all: never a passed check.
      return {
        id: d.id,
        status: "fix-claimed-unverified",
        reason: "no upstream oracle was available to check this fix claim",
      };
    }
    const status = checkedStatus(result);
    if (status === "fixed") {
      return { ...d, oracle: result };
    }
    if (status === "fix-claimed-unverified") {
      // checkedStatus only returns this when the oracle was absent.
      return {
        id: d.id,
        status: "fix-claimed-unverified",
        reason: result.hasOracle
          ? "no upstream oracle result"
          : `no upstream fixed version available: ${result.why}`,
      };
    }
    // "open": the fix is incomplete — list the surviving attack inputs.
    const survivors = survivingAttackInputs(result);
    const reason =
      survivors.length > 0
        ? `oracle found the fix incomplete: risen still behaves like the corpse on ${survivors
            .map((s) => JSON.stringify(s))
            .join(", ")}`
        : "oracle found the risen package diverges from the upstream fix on a declared witness";
    return { id: d.id, status: "not-fixed", reason, attackInputs: survivors };
  });
}
