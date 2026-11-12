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

/** One advisory carried into the resurrection, from OSV (Requirement 10.1).
 *  `details` is the long OSV description; `fixedVersions` are the versions the
 *  advisory declares as fixed, so the necromancer knows the real fix. */
export interface AdvisoryRecord {
  id: string;
  summary: string;
  details: string;
  fixedVersions: string[];
}

/** The necromancer's disposition of one supplied advisory (Requirement 10.3).
 *  A `fixed` entry either names the exorcism that covers its behaviour change
 *  or states why the fix changes no observable behaviour; a `not-fixed` entry
 *  carries a reason. */
export type AdvisoryDisposition =
  | { id: string; status: "fixed"; exorcism?: string; rationale?: string }
  | { id: string; status: "not-fixed"; reason: string };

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
 * A resurrection is advisory-clear only when advisories are KNOWN and every
 * supplied advisory is `fixed` with the accounting complete. Any `not-fixed`
 * entry, an incomplete accounting, or unknown advisory data is NOT clear and
 * therefore never publishable (Property 12, Requirement 10.7). Pure.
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
 * The open advisories (not-fixed, or every supplied id when unknown) as short
 * text lines for the trial report and tombstone (Requirement 10.8, 10.6). No
 * advisory state is ever left to imagery alone. Pure.
 */
export function openAdvisoryLines(accounting: AdvisoryAccounting): string[] {
  if (!accounting.known) {
    return [`advisory data unavailable (${accounting.why}); advisories unknown`];
  }
  return accounting.dispositions
    .filter((d): d is Extract<AdvisoryDisposition, { status: "not-fixed" }> => d.status === "not-fixed")
    .map((d) => `${d.id}: not fixed — ${d.reason}`);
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
    return { id: o.id, status: "not-fixed", reason: o.reason };
  }
  throw new TypeError(`advisories[${i}].status must be 'fixed' or 'not-fixed'`);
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
