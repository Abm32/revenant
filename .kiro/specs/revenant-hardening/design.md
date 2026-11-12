# Design: Revenant hardening

## Overview

This design hardens the `revenant-core` trial pipeline and graveyard UI. It changes as little as possible: the verdict engine, the data sources, the scan API, the MCP server, and the crypt location are untouched. The work concentrates in three places:

- the **autopsy stage** (`src/worker/autopsy.ts`) and a new ground-truth export probe, so the trial surface is authoritative;
- the **trial surface and arbitraries** (`src/lib/trial/surface.ts`, `arbitraries.ts`, `index.ts`, `types.ts`), so optional and structured parameters are exercised and purity is measured, with coverage reported per function and per parameter;
- the **graveyard components** (`src/components/Graveyard.tsx`, `Tombstone.tsx`, `src/lib/presentation.ts`), so the scene is a real graveyard whose visuals still carry data.

The guiding rules from `.kiro/steering` are preserved: every decision stays a pure function with property tests; no new runtime dependency is added unless unavoidable; untrusted corpse code runs only in a child process with a timeout; records are written by the worker, never by hand.

## Architecture

```mermaid
flowchart LR
  E[exhume] --> G[ground-truth probe\n(child process)]
  G --> A[autopsy: coroner agent]
  A --> RC[reconcile surface\nvs ground truth + schema]
  RC -->|mismatch, bounded retries| A
  RC -->|conforming surface| N[modernize: necromancer]
  N --> SA[self-agreement check\ncorpse vs corpse]
  SA --> T[trial: corpse vs risen]
  T --> COV[coverage totals\n(pure)]
  COV --> R[rise: crypt record]
```

The probe (G), reconciliation (RC), self-agreement (SA), and coverage (COV) are the new elements. Everything else keeps its `revenant-core` contract.

## Components

### Ground-truth export probe — `src/lib/trial/exports.ts` (new) + `src/lib/trial/probe-child.ts` (new)

A pure model plus one child entry point.

```ts
// exports.ts (pure)
export interface GroundTruthExport { name: string; arity: number }
export interface GroundTruth { entry: string; exports: GroundTruthExport[] }

/** Pure reconciliation of a coroner surface against ground truth. */
export interface Reconciliation {
  ok: boolean;
  missing: string[];      // in ground truth, absent from surface
  extra: string[];        // in surface, absent from ground truth
  arityMismatch: { name: string; surface: number; truth: number }[];
}
export function reconcile(surface: Surface, truth: GroundTruth): Reconciliation;
```

`probe-child.ts` is a child entry point (sibling of `child.ts`): it loads the resolved entry with the same CommonJS/ESM interop unwrap that `child.ts` uses, then reports `{ name, arity }` for each own enumerable export whose value is a function. It calls nothing. The parent (in `autopsy.ts`) forks it with a timeout and treats a non-zero exit or timeout as an autopsy-stage failure (Requirement 2.2, 2.3). The resolved entry is computed once and shared with the trial loader so both agree on "the corpse" (Requirement 2.5).

### Autopsy with reconciliation — `src/worker/autopsy.ts` (changed)

The autopsy stage gains a loop:

1. Compute ground truth by forking `probe-child.ts` against the resolved entry.
2. Run the coroner (unchanged prompt plus a line stating the ground-truth export list, so the coroner annotates only those exports — Requirement 3.6).
3. Parse `surface.json` with `parseSurface` (schema) then `reconcile(surface, truth)`.
4. On schema or reconciliation failure, re-run the coroner with the specific error text, up to `MAX_CORONER_ATTEMPTS` (a small constant, e.g. 3).
5. Record `{ attempts, finalReconciliation }` for the crypt record (Requirement 3.5).

`reconcile` and `parseSurface` stay pure; only the fork and the coroner spawn are I/O. The entry used for the probe is the entry `parseSurface` returns, so the two cannot drift.

### Richer parameter specs — `src/lib/trial/surface.ts` (changed)

`ParamKind` is extended into a `ParamSpec` while keeping the old flat kinds parseable (Requirement 7, backward compatibility):

```ts
export type ScalarKind = 'string' | 'number' | 'boolean' | 'array' | 'object' | 'unknown';

export interface ParamSpec {
  kind: ScalarKind;
  optional?: boolean;                 // may be omitted at call time
  keys?: { name: string; spec: ParamSpec }[];   // for kind 'object': known keys
  literals?: (string | number | boolean | null)[]; // small closed set of values
}
```

`parseSurface` accepts both the legacy `params: ParamKind[]` form (each string becomes `{ kind }`) and the new `params: ParamSpec[]` form, so old `surface.json` files and the existing property tests keep working. `partitionSurface` is replaced by a pure `planExport(exp): ExportPlan`:

```ts
export interface ExportPlan {
  name: string;
  verified: boolean;                       // all required params generatable
  exercised: ParamSpec[];                  // the params we will generate
  omitted: { index: number; reason: string }[]; // optional params we skip
  unverifiedReason?: string;               // set iff a required param is ungeneratable
}
export function planExport(exp: SurfaceExport): ExportPlan;
```

A required `unknown` param ⇒ `verified: false` with a reason (preserves `revenant-core` 7.6). An optional param the generator cannot produce ⇒ it is added to `omitted`, the function stays `verified` and is exercised with that argument absent (Requirement 4.2, 4.4). `planExport` is pure (Requirement 4.6).

### Arbitraries for optional/structured params — `src/lib/trial/arbitraries.ts` (changed)

- `literals` ⇒ `fc.constantFrom(...spec.literals)`.
- `object` with `keys` ⇒ `fc.record` over the known keys, each generated from its own spec; keys whose spec is optional use `fc.option`/`requiredKeys`.
- Optional params that *are* generatable are sometimes omitted (via `fc.option`) so both the present and absent cases are exercised; omitted-because-ungeneratable params are simply not placed in the argument tuple, and the tuple length varies accordingly.
- `argsArbitrary` builds a variable-length tuple from an `ExportPlan` (only the exercised params). All values remain JSON-serializable for the IPC boundary. Seeding behaviour (Property 12 in `revenant-core`) is unchanged.

### Self-agreement check — `src/lib/trial/index.ts` (changed)

Before the corpse-vs-risen loop, `runTrial` runs each verifiable export against **two corpse processes** (or the corpse process twice with the same inputs) and classifies with the existing `outcomesAgree`. Any export that disagrees with itself is moved into `unverifiedSurface` with reason `"non-deterministic: disagreed with itself"` and is not counted as verified (Requirement 5.2, 5.3). The same `classify`/`outcomesAgree` is reused so the self-check and the trial share one notion of agreement (Requirement 5.4). Per-export self-agreement status is carried into the report (Requirement 5.5).

### Coverage model — `src/lib/trial/coverage.ts` (new, pure)

```ts
export interface ParamCoverage { name: string; exercised: number[]; omitted: number[] }
export interface Coverage {
  perFunction: {
    name: string;
    verified: boolean;
    selfAgreed: boolean;
    params: ParamCoverage;
  }[];
  functionsVerified: number;
  functionsUnverified: number;
  fullyCovered: boolean;   // every function verified AND no param omitted
}
export function summarizeCoverage(plans: ExportPlan[], selfAgreed: Set<string>): Coverage;
```

`summarizeCoverage` is pure. `fullyCovered` is the only signal the UI/record may use to claim full equivalence (Requirement 6.3, 6.4). `functionsVerified + functionsUnverified` equals the number of ground-truth exports considered (Requirement 6.5).

### Trial result and crypt record — `src/lib/trial/types.ts`, `src/lib/crypt.ts` (changed, additive)

`TrialResult` gains optional fields so old records still parse (Requirement 6.6, 7):

```ts
export interface TrialResult {
  // …existing fields unchanged…
  coverage?: Coverage;                 // new; absent ⇒ unknown, treated as not-full
  coronerAttempts?: number;            // new
  groundTruthExports?: GroundTruthExport[]; // new
}
```

`isCryptRecord` keeps its current minimal checks; it does not require the new fields. A record without `coverage` is rendered as "coverage unknown", never as full equivalence (Requirement 6.6, 7.2). The crypt directory, file name, and existing required fields are unchanged (Requirement 7.3).

### Graveyard scene — `src/components/Graveyard.tsx`, `Tombstone.tsx`, `src/lib/presentation.ts` (changed)

- A tombstone silhouette is drawn with an inline SVG `path` (rounded-top stele) behind the existing content; no raster asset, no new dependency. The palette and layering match `docs/banner.svg` (night sky, ground line, mounds).
- Existing data encodings are preserved and keep their text equivalents: moss ↔ days since last publish, cracks ↔ advisory count, glow ↔ log weekly downloads, verdict ↔ text label (`revenant-core` 4.3). The new shape adds no encoding that carries no data (Requirement 9.6).
- Presentation helpers (`mossFor`, `cracksFor`, `glowFor`, and a new `sceneDepthFor` placing a plot in a front/back row) stay pure and keep their unit/property tests.
- Reduced motion: all animation stays behind `motion-safe:` (already the pattern). Keyboard operability and accessible names are unchanged.
- Responsive: the scene uses a fluid grid that collapses to a single column at phone width with no horizontal overflow (Requirement 9.5), verified by a component test asserting no fixed pixel widths force overflow.

### Dependency upgrade — root `package.json` (changed)

Upgrade `next`, `react`, `react-dom`, `typescript`, `vitest`, `fast-check`, `tailwindcss`, and the `@types/*` and lint packages to current stable releases; no new runtime dependency is introduced (Requirement 1.4). Verification is `npm audit` (zero high/critical), `npm test`, `tsc --noEmit`, and `npm run build` (Requirement 1.2, 1.3). This is task 1 so all later work builds on it.

## Correctness properties

Each property is one `fast-check` test tagged `Feature: revenant-hardening, Property N`, at least 100 runs, following `.kiro/steering/testing.md`.

1. **Ground truth is a superset of the trial surface.** For any reconciled surface accepted by the autopsy, every export the trial exercises is present in the ground-truth exports (`extra` is empty on an accepted surface). *Validates: Requirement 2.4, 3.2*
2. **Reconciliation is exact on arity.** For any surface and ground truth, `reconcile` reports `ok` iff `missing`, `extra`, and `arityMismatch` are all empty. *Validates: 3.2*
3. **Omitting an optional parameter never reduces the verified set.** For any surface, making a parameter optional and ungeneratable instead of required-and-ungeneratable never moves a function from verified to unverified, and never removes a function that was verifiable. *Validates: 4.2, 4.4*
4. **Coverage records every parameter exactly once.** For any export plan, each parameter index appears in exactly one of `exercised` or `omitted`. *Validates: 6.1, 4.3*
5. **A function that disagrees with itself is never verified.** For any surface and any export marked non-deterministic by the self-agreement check, that export is in `unverifiedSurface` and not in `functionsVerified`. *Validates: 5.2, 5.3*
6. **Self-agreement uses the trial's own agreement.** For any pair of outcomes, the decision the self-agreement check makes equals `outcomesAgree(a, b)`. *Validates: 5.4*
7. **Coverage totals add up.** For any set of export plans, `functionsVerified + functionsUnverified` equals the number of plans (i.e. the ground-truth exports considered), and `fullyCovered` is true iff every function is verified and no parameter was omitted. *Validates: 6.4, 6.5*
8. **Full equivalence requires full coverage.** For any coverage summary, the "full equivalence" claim is permitted only when `fullyCovered` is true; any unverified function or omitted parameter yields "partial". *Validates: 6.3, 6.4*
9. **Old crypt records still parse.** For any record in the pre-hardening shape (no `coverage`, `coronerAttempts`, or `groundTruthExports`), the loader parses it and reports coverage as unknown, never as full. *Validates: 6.6, 7.1, 7.2*
10. **Legacy surface files still parse.** For any `surface.json` in the flat `params: ParamKind[]` form, `parseSurface` yields the same export set as before, each flat kind becoming `{ kind }`. *Validates: 7 (backward compatibility), 3.1*

Properties 1–8 and 10 are new pure-function tests; Property 9 extends the crypt loader tests. The `revenant-core` properties (including Property 10 "a package agrees with itself") remain in force.

11. **Accounting is complete exactly when the id sets are equal.** For any set of supplied advisory ids and any `advisories.json`, `accountingComplete` is true iff the set of ids the accounting covers equals the set of supplied ids (no missing id, no extra id, each exactly once). *Validates: Requirement 10.4, 10.10*
12. **An open advisory is never publishable.** For any advisory accounting with at least one `not-fixed` entry or an `unknown` state, and any opt-in flags, the resurrection's advisory status is one that forbids publish and pull request. *Validates: Requirement 10.7, 10.10*
13. **A witness on which corpse and risen agree fails validation.** For any witness outcome pair where corpse and risen agree (by the trial's own `outcomesAgree`), witness validation fails; and for any pair that differs with the predicate matching, it passes. *Validates: Requirement 10.5, 10.10*
14. **Old records load with advisory accounting unknown.** For any crypt record written before this requirement (no `advisoryAccounting` field), the loader parses it and reports its advisory accounting as unknown, never as clear. *Validates: Requirement 10.9*

## Advisories carried through and accounted for (Requirement 10)

This closes the defect in `crypt/querystringify@0.0.4`: the known OSV advisory was never given to the necromancer, so it reasoned from memory and the record claimed `risen` while still vulnerable. The fix carries the real advisories through and makes the pipeline check they were handled.

### Advisory accounting model — `src/lib/advisories.ts` (new, pure)

```ts
/** One advisory carried into the resurrection, from OSV (Requirement 10.1). */
export interface AdvisoryRecord {
  id: string;
  summary: string;
  details: string;
  fixedVersions: string[];
}

/** The necromancer's disposition of one advisory (Requirement 10.3). */
export type AdvisoryDisposition =
  | { id: string; status: "fixed"; exorcism?: string; rationale?: string }
  | { id: string; status: "not-fixed"; reason: string };

/** The whole advisory accounting carried in the crypt record (Requirement
 *  10.7). `known: false` ⇒ OSV could not be reached (Requirement 10.6). */
export type AdvisoryAccounting =
  | { known: false; why: string }
  | { known: true; supplied: string[]; dispositions: AdvisoryDisposition[] };

/** True iff the accounted id set equals the supplied id set, each exactly once
 *  (Property 11). Pure. */
export function accountingComplete(supplied: string[], dispositions: AdvisoryDisposition[]): boolean;

/** A resurrection is advisory-clear only when advisories are known and every
 *  one is `fixed`. Any `not-fixed`, or unknown advisories, is NOT clear and so
 *  never publishable (Property 12). Pure. */
export function advisoriesClear(accounting: AdvisoryAccounting): boolean;

/** The open (not-fixed or unknown) advisories as short text lines for the UI
 *  (Requirement 10.8). Pure. */
export function openAdvisoryLines(accounting: AdvisoryAccounting): string[];
```

### Carrying advisories to the necromancer — `src/worker/resurrect.ts`, `modernize.ts` (changed)

The worker already has the corpse facts (`collectFacts`) including `advisories: Known<Advisory[]>`, but those carry only id/summary/severity. For the necromancer we need id, summary, details, and fixed versions, so a small source helper `fetchAdvisoryRecords(name, version)` in `src/lib/sources/osv.ts` fetches the full vuln detail (`details`, `affected[].ranges[].events[].fixed`). It returns `Known<AdvisoryRecord[]>` so an OSV failure degrades to unknown (Requirement 10.6), never to "none". The worker passes the result into `modernize`, which:

1. Writes the supplied advisories to `advisories-input.json` in the scratch dir (verbatim data the necromancer reads — Requirement 10.1). When advisories are unknown, it writes a sentinel the necromancer is told to treat as "advisory data unavailable".
2. Extends the necromancer prompt to state that `advisories-input.json` is the only source of truth about advisories and that it must write `risen/advisories.json` with exactly one entry per supplied id (Requirement 10.2, 10.3).
3. After the necromancer returns, reads and validates `risen/advisories.json` with the pure `parseAdvisoryAccounting` + `accountingComplete`, and cross-checks every `fixed` entry that names an exorcism against the parsed `exorcisms.json` (Requirement 10.4). A mismatch throws `StageError('modernize', …)`.

When advisories are unknown the necromancer is not required to produce a disposition file; the accounting is recorded as `{ known: false, why }` (Requirement 10.6).

### Exorcism witnesses — `src/lib/trial/types.ts`, `modernize.ts`, `src/lib/trial/index.ts` (changed)

`Exorcism` gains `witnesses: unknown[][]` — one or more argument arrays (Requirement 10.5). `parseExorcisms` requires a non-empty `witnesses` array of argument arrays. Backward compatibility: the existing fixture and the `querystring`/`flatten` exorcisms without witnesses are migrated; the parser rejects a witness-less exorcism so a claimed fix must always be demonstrable.

Before the main trial loop, `runTrial` runs a **witness check** for every declared exorcism: for each witness it calls corpse and risen and requires `predicate(witness)` true AND `!outcomesAgree(corpse, risen)` (reusing the trial's own `outcomesAgree`, so the witness check and the trial share one notion of agreement). A witness that agrees, or whose predicate does not match, fails the trial stage via a possession-like `witnessFailures` list that makes the resurrection non-publishable. The pure decision is `witnessValid(predicateMatched, corpse, risen)` (Property 13).

### Status and crypt record — `src/worker/rise.ts`, `src/lib/crypt.ts`, `TrialResult` (changed, additive)

`TrialResult` gains optional `advisoryAccounting?: AdvisoryAccounting` and `witnessFailures?: { fn: string; input: unknown[]; why: string }[]` (optional so old records still parse — Requirement 10.9). `CryptRecord.status` gains `"open-advisory"`: `resurrectionStatus` returns `"open-advisory"` when advisories are not clear (and not already `possessed`). `publishDecision`/`pullRequestDecision` already gate on `status === "risen"`, so `"open-advisory"` is automatically never publishable (Requirement 10.7); the new status is added to their type so the gate is explicit. `recordEquivalence` is unchanged; a new pure `recordAdvisoryState(record)` returns `clear | open | unknown` for the UI.

### UI — `TrialReport.tsx`, `Tombstone.tsx` (changed)

The trial report adds an "Open advisories" section listing `openAdvisoryLines(accounting)` as text; the tombstone shows the open-advisory count/text alongside the existing crack encoding, so advisory state has a text equivalent (Requirement 10.8). Old records (accounting unknown) show "advisory accounting unknown" rather than implying clear.

## Error handling


- The ground-truth probe is a child process; a crash or timeout is an autopsy-stage failure recorded in the stage log, never a parent crash (Requirement 2.2, 2.3).
- Surface schema and reconciliation failures are retried a bounded number of times; on exhaustion the autopsy stage fails with the final unmet checks recorded (Requirement 3.4).
- The self-agreement check runs corpse code only in child processes with per-call timeouts; a timeout is an outcome, as in `revenant-core`.
- The crypt loader skips unreadable records and treats missing new fields as unknown coverage; it never throws on an old record (Requirement 7.1, 7.2).

## Testing strategy

- Property tests for Properties 1–10 above (`*.property.test.ts`), each linked to the spec by comment.
- Example tests: `reconcile` on missing/extra/arity-mismatch cases; `planExport` on a required-unknown param, an optional-ungeneratable param, and an all-generatable function; `summarizeCoverage` on a fully-covered and a partially-covered set; the ground-truth probe against the two existing fixture packages in `src/lib/trial/__fixtures__/`.
- A regression example test derived from `querystring@0.2.1`: a surface where `encode`/`stringify` take an optional structured first argument must yield 4 verified functions, not 2.
- The three resurrections (Requirement 8) are run with the worker, not in the unit suite; their evidence is the committed crypt records.
- No network in any test (`.kiro/steering/testing.md`).

## Security considerations

- The ground-truth probe loads but never invokes exports, and runs only in a timed child process; it does not weaken the existing isolation (`revenant-core` security notes).
- No new runtime dependency is added, so the dependency upgrade reduces, not expands, the attack surface.
- No publish, push, or pull request is performed by this spec (Requirement 8.6; `.kiro/steering/git-conventions.md`).

## Deferred

- Inferring parameter specs automatically from TypeScript declaration files (`.d.ts`) shipped with a corpse.
- Generating callbacks, streams, or class instances for `unknown` parameters.
- Container-level sandboxing for the trial (still future work, as in `revenant-core`).
