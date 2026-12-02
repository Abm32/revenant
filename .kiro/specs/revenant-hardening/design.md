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

15. **A checked disposition is never `fixed` with a surviving attack input.** For any oracle result, if any attack input has the risen package behaving like the corpse (risen agrees with corpse there), the pipeline's checked disposition for that advisory is not `fixed`. *Validates: Requirement 11.6, 11.7, 11.11*
16. **Downgrading is monotonic.** For any oracle result classified `fixed`, adding an attack input on which risen equals corpse never leaves the checked disposition at `fixed` (it moves to `open`); adding an attack input on which risen and corpse differ never changes a `fixed` to anything worse. *Validates: Requirement 11.7, 11.11*
17. **No oracle is never `fixed`.** For any advisory the necromancer marked `fixed` with no available oracle, the checked disposition is `fix-claimed-unverified`, never `fixed`; and a resurrection carrying any `fix-claimed-unverified` disposition is never publishable. *Validates: Requirement 11.3, 11.8, 11.11*
18. **Old records load with oracle result absent.** For any crypt record written before Requirement 11 (no oracle fields on its dispositions), the loader parses it and reports every disposition's oracle result as absent, never as a passed oracle check. *Validates: Requirement 11.10*

19. **A death mark is produced iff the verdict is in the allowed set.** For every verdict and every facts value, `deathMarkFor(verdict, facts)` yields a death mark exactly when the verdict is `dead` or `dying`, and never for `alive` (and never for `dormant`). *Validates: Requirement 12.1, 12.2, 12.6*

20. **An exorcism is justified only by an applicable advisory.** For any divergence, any `predicateMatched` flag, and any `corpseVulnerable` flag, `classifyDivergence(predicateMatched, corpseVulnerable)` is `"exorcised"` iff both are true, and `"possession"` otherwise — so a predicate match on an input where the corpse is not advisory-vulnerable is always a possession (drift), never an exorcism. *Validates: Requirement 13.1, 13.3, 13.7*

## Exorcism justified only by an applicable advisory (Requirement 13)

This closes the third defect in `crypt/querystringify@0.0.4`: the risen `parse` ported the real prototype-pollution fix but *also* carried the unrelated `'+'`-to-space change the upstream 2.0.0 `decode` helper bundled, and a broad, circular exorcism predicate ("inputs on which corpse and risen differ") legalised it. The fix makes the trial — not the necromancer's declaration — decide whether a divergence is a justified exorcism or drift, and feeds drift back to the necromancer for bounded repair.

### Advisory-vulnerability witness — `src/lib/oracle.ts` (changed, pure)

The advisory's vulnerability class is observable from the corpse's own outcome. A pure predicate decides whether the corpse is *advisory-vulnerable* on one input from the outcome the trial already captured, with no I/O and no clock:

```ts
/** The security-relevant own-property names whose presence on a parsed result
 *  demonstrates a built-in-override / prototype-pollution vulnerability: the
 *  own names of `Object.prototype` plus `__proto__`, `constructor`,
 *  `prototype` (the same set `securityStrings()` uses). */
export function securityPropertyNames(): Set<string>;

/** True iff the corpse's outcome on an input exhibits the advisory's
 *  vulnerability class: a returned object carrying an own security-relevant
 *  property, or whose prototype was polluted (not `Object.prototype`). A throw,
 *  timeout, crash, or a plain object with only ordinary keys is NOT vulnerable.
 *  Pure. */
export function corpseVulnerable(corpse: Outcome): boolean;
```

`corpseVulnerable` reads only the plain `Outcome` value (which already crossed the IPC boundary as JSON), so it is a pure function and is reused by the trial for every divergent input.

### Justification decision — `src/lib/oracle.ts` (changed, pure)

```ts
/** Classify one corpse-vs-risen divergence (Requirement 13.1, 13.7). A
 *  divergence is `"exorcised"` IFF a declared exorcism's predicate matched the
 *  input AND the corpse is advisory-vulnerable on it; otherwise it is a
 *  `"possession"` (drift). Pure. */
export function classifyDivergence(
  predicateMatched: boolean,
  corpseVulnerable: boolean,
): "exorcised" | "possession";
```

This is the single pure gate Property 20 exercises. It never consults the necromancer's self-declared exorcism reason — only the behavioural facts the trial measured.

### Trial wiring — `src/lib/trial/index.ts` (changed)

`runExport` already finds the matching exorcism for a divergent input and asks `classify` to label it. The change: when an exorcism matches, the trial additionally computes `corpseVulnerable(corpseOutcome)` and passes `classifyDivergence(matched, vulnerable)` as the verdict. A match on a non-vulnerable input (the `'+'`-to-space drift on `a=b+c`) is therefore a possession, shrunk and reported like any other, and the resurrection is not publishable. The same rule runs in `shrinkPossession`, so the shrunk counterexample is a real drift input. No new notion of agreement is introduced: `outcomesAgree` still decides whether there is a divergence at all; `classifyDivergence` only decides whether an existing divergence is justified.

### Repair rounds — `src/worker/modernize.ts`, `src/worker/resurrect.ts` (changed)

The necromancer currently runs once. A bounded repair loop is added around the modernize-plus-trial pair: after the trial, when its possessions include drift (a divergence an exorcism predicate matched but the corpse was not vulnerable on), the worker re-runs the necromancer with a `repair-input.json` listing the drift counterexamples and the instruction to restore corpse behaviour on exactly those inputs while keeping the security fix, then re-runs the trial. At most `MAX_REPAIR_ROUNDS` (a small constant, e.g. 2) extra rounds run. If drift remains after the budget, the resurrection is recorded truthfully as possessed (Requirement 13.5); nothing is relabelled. The loop reuses the existing `modernize`/`trial` stage functions and the existing stage log rather than adding a parallel retry mechanism (Requirement 13.4).

### Necromancer prompt — `.kiro/agents/necromancer.json` (changed)

A rule is added: port the *minimal* security fix only; never import unrelated upstream behaviour changes, features, or refactors, even when the upstream release that carries the fix bundles them (for example a `'+'`-to-space decode change bundled with a prototype-pollution guard). An exorcism may cover only the inputs the advisory makes the corpse vulnerable on; every other input must stay byte-for-byte identical to the corpse.

### Error handling and security

`corpseVulnerable` and `classifyDivergence` are pure and run in the trial parent, over plain data the child processes already returned; no untrusted code runs in the parent. The repair loop spawns the necromancer exactly as the first modernize does (same trust tools, same timeout, same child isolation). No test hits the network or the real kiro-cli; the drift-detection and justification logic are covered by pure property and example tests.

### Oracle must not force risen to adopt upstream drift

The upstream fixed version the advisory names may itself bundle an unrelated behaviour change (the querystringify 2.0.0 fix also switched duplicate-key handling from last-wins to first-wins). A faithful *minimal* risen therefore diverges from upstream on a witness that mixes the advisory concern with that unrelated change — for example `a=1&toString=2&a=3`, where the corpse yields `{ a: '3', toString: '2' }`, the minimal risen yields `{ a: '3' }` (built-in blocked, last-wins kept), and upstream yields `{ a: '1' }` (built-in blocked, first-wins). Requiring risen to match upstream here would force it to import the very drift Requirement 13 forbids. So `UpstreamComparison` additionally records `risenEqualsCorpse`, and `checkedStatus` treats a witness divergence from upstream as a failure ONLY when risen still behaves like the corpse there (the advisory is genuinely unfixed on that witness). When risen matches neither the corpse nor upstream, it fixed the advisory while correctly declining upstream's drift, and the witness passes. A witness with no recorded `risenEqualsCorpse` keeps the earlier conservative behaviour, so older oracle results are unaffected.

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

## Advisory-fix oracle (Requirement 11)

This closes the second defect in `crypt/querystringify@0.0.4`: Requirement 10 made the necromancer *declare* `fixed` and supply a witness, but the witness only had to show corpse and risen differ *somewhere*, so a fix that only guards `__proto__` passed while `parse('toString=pwned').toString === 'pwned'` still holds. The fix is to judge every `fixed` claim against the upstream fixed version the advisory itself names, and to let the pipeline — not the necromancer — decide the final disposition.

The guiding rules are unchanged: the oracle is exhumed with the same integrity check and safe extraction as the corpse and runs only inside a trial child process; the disposition decision is a pure function; no test hits the network or the real kiro-cli; no existing test, the trial, or the license gate is weakened.

### Oracle model — `src/lib/oracle.ts` (new, pure)

```ts
import type { Outcome } from "./trial/types";

/** How the risen package compares to the upstream fixed version on one input
 *  (Requirement 11.4): risen agrees with the upstream fix, or diverges. */
export interface UpstreamComparison {
  input: unknown[];
  risenAgreesWithUpstream: boolean; // outcomesAgree(risen, upstream)
}

/** One attack input and what happened on it (Requirement 11.5, 11.6).
 *  `risenEqualsCorpse` is the dangerous case: the fix changed nothing there. */
export interface AttackInput {
  input: unknown[];
  risenEqualsCorpse: boolean; // outcomesAgree(risen, corpse)
}

/** The oracle evidence gathered for one advisory, or its absence
 *  (Requirement 11.3). `hasOracle: false` ⇒ no fixed version, or it could not
 *  be fetched / exhumed / did not expose the affected export. */
export type OracleResult =
  | { hasOracle: false; why: string }
  | {
      hasOracle: true;
      upstreamVersion: string;
      export: string;                 // affected export the oracle exposes
      witnesses: UpstreamComparison[]; // Requirement 11.4
      attackInputs: AttackInput[];     // Requirement 11.5, 11.6
    };

/** The disposition the pipeline computes from oracle evidence, overriding the
 *  necromancer's claim (Requirement 11.7, 11.8, 11.9). */
export type CheckedStatus = "fixed" | "open" | "fix-claimed-unverified";

/**
 * The checked disposition for one advisory the necromancer claimed `fixed`.
 * Pure (Properties 15-17):
 *  - no oracle                        ⇒ "fix-claimed-unverified";
 *  - any attack input risen==corpse   ⇒ "open" (fix incomplete);
 *  - any witness risen diverges       ⇒ "open" (fix wrong where declared);
 *  - oracle present, every attack input risen!=corpse, every witness agrees
 *                                     ⇒ "fixed".
 */
export function checkedStatus(result: OracleResult): CheckedStatus;

/** The attack inputs on which the fix failed (risen still equals corpse), for
 *  the record and the report (Requirement 11.6, 11.7, 11.9). Pure. */
export function survivingAttackInputs(result: OracleResult): unknown[][];
```

`checkedStatus` is the single pure decision all three properties test. It never reads the necromancer's self-declared status; it reads only oracle behaviour. The only value that can produce `"fixed"` is an `OracleResult` with `hasOracle: true`, no surviving attack input, and every witness agreeing with upstream.

### Carrying the oracle version — `src/lib/sources/osv.ts`, `src/worker/exhume.ts`, `resurrect.ts`, `modernize.ts` (changed)

`AdvisoryRecord.fixedVersions` is already parsed from OSV. A small pure helper `firstFixedVersion(fixedVersions)` (in `oracle.ts`) picks the lowest fixed version by semver as the oracle target; when the list is empty there is no oracle (Requirement 11.3). The worker resolves that exact version through the existing `collectFacts`/registry path to get its tarball URL and integrity, then calls the *existing* `exhume` into a sibling scratch subdirectory `oracle/<name>@<fixed>` — same integrity check, same safe extraction, same license gate skipped only because the oracle is never published (it is read for comparison only, never forked). The oracle source is additionally written where the necromancer can read it (`oracle-source/`), and the necromancer prompt is extended to say that `advisories-input.json` now carries, per advisory, the corpse source path and the upstream fixed source path so it can port the real fix (Requirement 11.2). A fetch or exhume failure degrades to "no oracle" and is recorded (Requirement 11.3), never to a passed check.

### Oracle check in the trial — `src/lib/trial/index.ts`, `runner.ts`, `arbitraries.ts` (changed)

The trial already starts corpse and risen child processes with `withPackagePair`. For the oracle check it additionally starts a third child for the upstream fixed version (same `PackageProcess`, same isolation) *only when* an oracle was exhumed and exposes the affected export (checked against the ground-truth exports of the oracle). Then, per advisory the necromancer marked `fixed`:

1. **Witnesses (Requirement 11.4).** Run each of that advisory's exorcism witnesses against corpse, risen, and upstream; record `risenAgreesWithUpstream = outcomesAgree(risen, upstream)`. Witness-level only; no whole-API equivalence with upstream is demanded.
2. **Attack-input search (Requirement 11.5, 11.6).** Generate inputs for the affected export with the existing arbitraries, augmented by a new `securityStrings` set — `Object.getOwnPropertyNames(Object.prototype)` plus `'__proto__'`, `'constructor'`, `'prototype'` — injected into generated strings and object keys. For each input, call corpse and upstream; when they differ, the input is an attack input, and we additionally record `risenEqualsCorpse = outcomesAgree(risen, corpse)`. A surviving attack input is one with `risenEqualsCorpse === true` (Requirement 11.6).

The security-string injection lives in `arbitraries.ts` as a pure `securityStrings()` constant and an `attackStringArb` that mixes them into the existing `stringArb`; the attack-input generation stays seeded and reproducible like every other generator (Property 12 unchanged). The upstream child runs untrusted code only in the child process, as the corpse and risen already do.

The trial produces, per claimed-`fixed` advisory, an `OracleResult`, attaches them to the `TrialResult`, and runs them through `checkedStatus` to compute the final per-advisory disposition. A `not-fixed` necromancer disposition is left as-is (it was never a claim of safety). The resulting accounting is what `rise.ts` stores and what `advisoriesClear` reads.

### Status and crypt record — `src/lib/advisories.ts`, `src/worker/rise.ts`, `src/lib/crypt.ts`, `TrialResult` (changed, additive)

`AdvisoryDisposition`'s `fixed` variant gains an optional `oracle?: OracleResult` and the pipeline rewrites each `fixed` disposition's effective status to the `checkedStatus`:
- `"fixed"` stays `fixed`;
- `"open"` becomes a `not-fixed` disposition carrying the surviving attack inputs as its reason, so `advisoriesClear` already treats it as open (Requirement 11.7) with no new status needed;
- `"fix-claimed-unverified"` becomes a new disposition status `"fix-claimed-unverified"`, which `advisoriesClear` treats as *not clear* (Requirement 11.8), so the resurrection is `open-advisory` and never publishable.

`advisoriesClear` therefore becomes: known, complete, and **every disposition is `fixed`** — a `fix-claimed-unverified` or `not-fixed` disposition is not clear. This keeps the existing `open-advisory` status doing the non-publishable work (Requirement 11.8) rather than inventing a parallel gate. `TrialResult` gains an optional `oracleResults?: OracleResult[]` for the report; old records without it parse unchanged and show the oracle as absent (Requirement 11.10). `recordAdvisoryState` and `recordPublishable` are unchanged in signature; `fix-claimed-unverified` flows through them as "open / not publishable".

### UI — `TrialReport.tsx` (changed)

The trial report's advisory section states, per advisory, one of three plain-words lines (Requirement 11.9): "fixed (checked against upstream `<name>@<fixed>`)", "open — still vulnerable on N input(s): …", or "fix claimed but unverified (no upstream fixed version available)". It never prints "fixed" for a `fix-claimed-unverified` disposition.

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

## Death mark only for dead or dying (Requirement 12)

This closes the untruthful-engraving defect in the graveyard UI: `Tombstone.tsx` carved `† <year>` (or `† year unknown`) on the arch of *every* stone, so an `alive` package such as `react` read `react † 2024`. The death mark is a visual encoding and, by the `.kiro/steering/product.md` theme rule, it must carry a true datum: *this package has died*. Only `dead` and `dying` carry that meaning. `alive` does not, and `dormant` (inactive, not confirmed dead) does not either, so the allowed set is exactly `{ dead, dying }` — the same set `isTombstone` already recognises.

### Death-mark decision — `src/lib/presentation.ts` (changed, pure)

A single pure helper decides the mark from the verdict and the facts, so the UI never inlines the rule:

```ts
export interface DeathMark {
  /** The engraved line for the arch, e.g. "† 2024" or "† year unknown". */
  text: string;
  /** The four-digit death year, or null when the resolved date is unknown. */
  year: number | null;
}

/** A death mark is produced IFF the verdict is in the allowed set
 *  { dead, dying } (Requirement 12.1, 12.2); never for alive or dormant.
 *  Pure: reuses the existing pure `deathYear(facts)` and reads no clock
 *  (Requirement 12.6). When the verdict is in the set but the resolved year is
 *  unknown, the mark still bears the cross and "year unknown" (Requirement
 *  12.3). Returns null when no mark should appear. */
export function deathMarkFor(verdict: Verdict, facts: DependencyFacts): DeathMark | null;
```

`DEATH_MARK_VERDICTS` is the exported allowed set (`dead`, `dying`) so the rule has a single source of truth shared with `isTombstone`. The helper reuses `deathYear(facts)` for the year, so the engraving stays tied to the resolved version (the earlier `uuid@3.4.0` fix), not the latest release.

### Tombstone arch and living treatment — `src/components/Tombstone.tsx` (changed)

- The arch renders the death mark only when `deathMarkFor` returns one. An `alive` (or `dormant`) stone shows no cross and no death year; its publish dates remain the existing plain, labelled fact rows (Requirement 12.4), unchanged.
- An `alive` stone receives a distinct *living treatment* drawn from the banner palette (the risen-green family already used for the glow and the risen badge): a soft living-green stele edge and a faint top vignette, with no funereal cross. This is a restyle only — the layout (arch zone, verdict label below, fact list, moss gauge) is not restructured (Requirement 12.4). The living treatment is redundant with the existing `Alive` text label, so it carries no information the text does not already state (theme rule).
- A risen stone keeps its existing green glow and its "Risen — view trial report" link untouched (Requirement 12.5).

This is a pure-helper + presentational change: no data source, verdict engine, trial, crypt, or license-gate code is touched.

## A striking graveyard interface with truthful motion (Requirement 14)

This section redesigns the web interface to look premium and move with purpose, while keeping the theme rule: every animated or styled element carries a true datum. It touches only presentation (`src/app/*`, `src/components/*`, `src/lib/presentation.ts`) and adds no change to the verdict engine, scan API, trial, or crypt records. All motion is `transform`/`opacity` only, respects `prefers-reduced-motion`, and keeps keyboard operation, AA contrast, and text equivalents.

### Dependencies and component source

Community components are installed through the shadcn CLI. The project is first initialised for shadcn (a `components.json`, a `cn` helper at `src/lib/utils.ts`, Tailwind v4 / React 19 / Next 16). Each component is attempted first from 21st.dev (`npx shadcn@latest add "https://21st.dev/r/<author>/<component>"`); 21st.dev answers HTTP 403 to automated clients, so the same component is installed instead from its original author's public registry. The `motion` package (the framer-motion successor) provides animation. Only dependencies actually used are added.

| Component | Author | Installed from | Used for |
|---|---|---|---|
| particles | Magic UI | `https://magicui.design/r/particles.json` | drifting embers/particles in the hero background (paused off-screen) |
| text-animate | Magic UI | `https://magicui.design/r/text-animate.json` | animated reveal of the "Your package.json is haunted." tagline |
| number-ticker | Magic UI | `https://magicui.design/r/number-ticker.json` | live scan counters, summary strip, and trial-report counts |
| border-beam | Magic UI | `https://magicui.design/r/border-beam.json` | green beam on a risen tombstone and the animated idle border beam on the hero scan card |
| magic-card | Magic UI | `https://magicui.design/r/magic-card.json` | pointer-following spotlight/glare on tombstone and stat cards |
| bento-grid | Magic UI | `https://magicui.design/r/bento-grid.json` | bento layout for the verdict-count summary strip |
| spotlight-new | Aceternity UI | `https://ui.aceternity.com/registry/spotlight-new.json` | faint moonlight spotlight sweeping the hero |

Each attempt to `npx shadcn@latest add "https://21st.dev/r/<author>/<component>"` is made first and, on the 403 the registry returns to automated clients, is replaced by the author-registry URL above (both author registries verified reachable). No attempt is made to bypass the 403. The motion-depth refinement of this redesign (full-bleed hero, parallax fog, letter title, breathing/wisp effects on risen stones, the ground strip, the verdict seal, the comparison connector, the summary-strip icons and share bars, and the per-function coverage bars) reuses these installed components together with hand-written `transform`/`opacity` CSS keyframes and inline SVG, so no new registry component was required.

### Design tokens, fonts, and layout — `src/app/globals.css`, `src/app/layout.tsx` (changed)

`globals.css` declares the banner palette as CSS custom properties exposed to Tailwind v4 through `@theme inline` (night sky `#0b0f1a`/`#0d1322`/`#141b2e`, stone `#2a3142`/`#1b2130`, edges dead `#6b2b33` / risen-green `#2b6b4b` / neutral `#39425a`, moonlight `#eef3ff`, ember `#f0a35e`), plus radius and shadow tokens, and a set of `transform`/`opacity`-only keyframes (`fog-drift`, `risen-breathe`, `spirit-rise`, `progress-shimmer`, `title-letter`) each neutralised by the reduced-motion backstop so nothing starts hidden. Exactly one display font and one mono font are loaded through `next/font` (self-hosted) and bound to CSS variables on `<html>`; the interface is dark-only. `layout.tsx` sets a base body text size of 15–16px (`text-[15px] sm:text-base`) with `overflow-x-hidden` as a horizontal-overflow guard, and wraps every page in the shared `SiteHeader`/`SiteFooter` (Requirement 14.13). Pages lay out in a fluid `max-w-7xl` container with wider padding on large screens rather than a single narrow column (Requirement 14.6).

### Site chrome — `src/components/SiteChrome.tsx` (new)

A slim sticky header (REVENANT wordmark, a link to the GitHub repository, and a link to `docs/KIRO_USAGE.md`) and a footer naming the public data sources the verdicts rest on (npm registry and downloads API, deps.dev, OSV.dev). Static server-safe markup; every link keyboard operable with a visible focus ring, all meaning in text (Requirement 14.13, 14.8).

### Pure presentation logic — `src/lib/presentation.ts` (changed, pure, tested)

New pure helpers so the redesign adds no untested impure branching (Requirement 14.12):

```ts
export interface VerdictTally { scanned: number; dead: number; dying: number; dormant: number; alive: number }
/** Count plots per verdict for the live scan counters and the summary strip.
 *  Pure: reads only the plots' verdicts. */
export function tallyVerdicts(plots: readonly { verdict: { verdict: Verdict } }[]): VerdictTally;

export interface AdvisorySummary { name: string; version: string; advisories: number }
/** The worst (most-advisory) dependencies for the summary strip, descending by
 *  advisory count then name, at most `limit`. Pure: no clock, no I/O; unknown
 *  advisory counts are treated as zero so a figure is never invented. */
export function worstAdvisories(
  plots: readonly { facts: DependencyFacts }[],
  limit?: number,
): AdvisorySummary[];
```

Both are total, deterministic, and covered by example tests (empty list, unknown advisories, ties, limit). The existing `mossFor`/`cracksFor`/`glowFor`/`deathMarkFor`/`sceneDepthFor`/`trialCoverage` helpers are unchanged.

### Hero — `src/components/Hero.tsx` (new), `src/app/page.tsx` (changed)

A client hero renders full-bleed and at least ~85vh on first load (no outer border): the `spotlight-new` moonlight, `particles` embers, slow parallax `fog-drift` layers, and an inline-SVG silhouette graveyard horizon (hills, tombstone and dead-tree shapes, and a soft-glow moon) span the whole viewport width (all `aria-hidden`, purely scene-setting, paused when off screen via an `IntersectionObserver` — Requirement 14.9). The title `REVENANT` is clamped to roughly 5–9rem and revealed letter by letter (`title-letter`, each letter `aria-hidden` while the `<h1>` carries an `aria-label`) with a faint text-glow; the tagline is revealed through `text-animate`. The scan input lives in a wide glass `magic-card` (backdrop blur) with a `border-beam` tracing its edge while idle, a pulsing primary button, example chips, and a spinner on the button while scanning. When a scan starts the hero collapses to a compact header (a `compact` prop drives a `min-height`/`padding` transition) and the parent scrolls the page to the graveyard. Under `prefers-reduced-motion` the title, tagline, fog, spotlight, and border beam fall back to a static, fully-visible state (Requirement 14.7).

### Scan progress and summary strip — `src/components/Graveyard.tsx`, `src/components/SummaryStrip.tsx` (new)

While plots stream, each tombstone enters rising from below the ground line with a staggered spring (`motion`'s layout + initial/animate, transform/opacity only) and a thin `progress-shimmer` runs under the status line. The old inline counter row was removed: the verdict counts now appear once only, in the summary strip, so no figure is duplicated (Requirement 14.2, 14.4). `SummaryStrip` lays out `bento-grid` stat cards — one per verdict plus the scanned total — each with its verdict colour, an inline-SVG icon (skull / hourglass / moon / leaf / search), a `number-ticker`, and a proportional bar of that verdict's share of the scanned total (all from `tallyVerdicts`); a Worst-advisories card renders `worstAdvisories` as severity-coloured buttons that, via an `onFocusStone` callback, scroll to and briefly highlight the matching tombstone (the parent keeps a ref registry keyed by `name@version`). The grid uses `motion`'s layout animation so filtering by verdict re-flows smoothly, grows 1→2→3→4→5 columns with width, and sits on a grass/earth ground strip so stones do not float. Reduced motion disables the spring and the ticker shows the final figure immediately.

### Tombstone depth — `src/components/Tombstone.tsx` (changed)

The existing silhouette, every `revenant-core` 4.2 fact row, the death-mark rule (Requirement 12), and the risen green glow + trial link are kept exactly; the name moves to the display font and the verdict badge is enlarged, and fact rows render at 13px (Requirement 14.6). Added depth: `magic-card` gives a clearly visible pointer-following glare (larger gradient, higher opacity); a transform-only hover tilt of ±11°; `border-beam` traces a risen stone's edge in green, with a slow `risen-breathe` glow and a few subtle `spirit-rise` wisps (transform/opacity only); a dead stone gets a restrained red/ember aura (redundant with the "Dead" label). The former stray dark corner squares are replaced by an intentional full-width base plinth the stele stands on. The card root is focusable (`tabIndex={-1}`) and registers its element with the parent so the worst-advisories panel can target it; a transient `highlighted` ring is a cue only and carries no datum. The verdict reasons stay a keyboard-operable `<details>` that animates open. All encodings keep their text equivalents.

### Trial report — `src/components/TrialReport.tsx` (changed), `src/app/trial/[name]/[version]/page.tsx` (changed)

The report owns its own full-bleed sky/fog header (the package name large; a verdict seal — `RISEN` / `POSSESSED` / `UNPUBLISHABLE` / `FAILED` taken verbatim from the record's status — that stamps in with a scale/opacity spring). The page route now renders `TrialReport` directly (the component provides the `max-w-5xl` main). The counts (functions verified, inputs run, possessions, exorcisms, advisories) animate with `number-ticker` in wide stat cards each with an inline-SVG icon; the corpse-vs-risen comparison is two facing cards joined by an animated connector carrying the true agreement count (inputs that ran and agreed); advisory lines render as status-coloured cards; per-function coverage is a card grid, each with a filled bar of the parameters exercised over the function's total (true numbers only) and the self-agreement result. A clear "Back to the graveyard" link closes the page. All existing honesty is preserved: partial coverage is never labelled full equivalence; open advisories and per-advisory oracle dispositions are shown as text. Reduced motion shows every figure, seal, and panel immediately.

### Correctness properties

No new correctness property is required: the redesign is presentation-only and its one piece of new logic (`tallyVerdicts`, `worstAdvisories`) is covered by example tests per Requirement 14.12. The existing properties (including the death-mark Property 19 and the trial honesty gates) remain in force and must keep passing.

### Accessibility, performance, and responsiveness

- Motion is `transform`/`opacity` only; no animation drives layout, so there is no thrash (Requirement 14.9). Particle/spotlight canvases pause off-screen.
- Every interactive element keeps a visible focus ring and an accessible name; nothing conveys meaning by colour alone (Requirement 14.8).
- `prefers-reduced-motion` short-circuits every entrance and ticker to the final, fully-visible state (Requirement 14.7).
- Layout is verified at 375 / 768 / 1440 px with no horizontal overflow and no text escaping its card (Requirement 14.10).

### Security

No data source, verdict, trial, crypt, or license-gate code is touched; untrusted corpse/risen code still runs only in the worker's child processes. The added community components are presentational client components with no network calls of their own.

## Record a truthful run log and replay it as evidence (Requirement 15)

This section turns a resurrection from a static crypt record into watchable, auditable evidence. It touches only the worker (to *emit* a log as it runs) and the web layer (to *replay* it); no verdict, trial, license-gate, or crypt datum changes.

### Ritual event model — `src/lib/ritual.ts` (new, pure)

A Zod schema defines a discriminated union of ritual events, all carrying `t` (milliseconds since run start, a non-negative integer). The variants:

- `run-started` `{ t, corpse: { name, version }, seed }`
- `stage-started` / `stage-finished` `{ t, stage, durationMs? }` for `exhume | autopsy | modernize | trial | rise`
- `coroner-surface` `{ t, functions: { name, params: ParamSpec-as-plain }[] }`
- `reconciliation` `{ t, round, corrected: { kind: "missing" | "extra" | "arityMismatch", name, detail }[] }`
- `necromancer-round` `{ t, round, kind: "modernize" | "repair" }`
- `trial-input` `{ t, fn, index, input, corpse: Outcome, risen: Outcome, agree, sampledEvery? }` — a sampled input, not every input
- `possession` `{ t, fn, input, corpse, risen, repairedInRound: number | null }` — every possession ever seen, with the repair round that fixed it (or null if unrepaired)
- `advisory-attack` `{ t, id, input, corpse, upstream, risen }`
- `exorcism` `{ t, fn, reason, advisoryId: string | null }`
- `run-finished` `{ t, status, seed, kiroCliVersion, sampled, totals: { functionsVerified, functionsUnverified, inputsRun, possessions, exorcisms, advisories } }`

`totals` are the **true** counts of the whole run, carried out of the trial result, independent of how many `trial-input` events the sample kept. `sampled` is `true` when any function had more inputs than the sample kept.

The module is pure: `parseRitualLog(unknown): RitualLog | null` (Zod `safeParse`; returns `null`, never throws, on malformed input — Requirement 15.5) and `validateRitualLog(events): { ok: true } | { ok: false; errors: string[] }` which checks the structural invariants the schema cannot: non-decreasing `t`, every `stage-finished` preceded by a matching `stage-started`, and a single trailing `run-finished` whose `totals` match the counts the worker computed for the whole run. No I/O, no clock.

The worker builds the log through a tiny `RitualRecorder` (`push(event)`, `elapsed()` using an injected clock, `toJSON()`), passed into `runTrial` so sampled `trial-input`, `possession`, `advisory-attack`, and `exorcism` events are emitted *as the trial runs* (not reconstructed). Sampling rule: keep the first `RITUAL_SAMPLE_HEAD = 12` inputs per function, then every `RITUAL_SAMPLE_EVERY = 25`th. The recorder tracks a byte budget (`RITUAL_MAX_BYTES ≈ 300 KB`); once exceeded it stops appending `trial-input` events but keeps structural and possession/advisory events, and the final `sampled` flag is set. The worker writes `ritual.json` next to `record.json` in the rise stage via `src/lib/crypt.ts` (`writeRitualLog`) and reads it back with a pure loader (`loadRitualLog`) the web app uses.

### Corpse source for the diff — `src/worker/rise.ts`, `src/lib/license.ts` (reused)

The risen source is already copied to `crypt/<name>@<version>/risen`. When `licenseGate` already passed (the resurrection only proceeds on a permissive license), the rise stage also copies the corpse's exhumed entry sources into `crypt/<name>@<version>/corpse/` so the trial report can show a real diff. The gate is the existing one, reused, not a second copy of the rule; when it does not permit redistribution no corpse source is written and the UI shows the risen source alone.

### Replay and evidence — web layer

- `/ritual/[name]/[version]/page.tsx` (server component, prerendered via `generateStaticParams` from `loadCryptRecords`, read at build time) loads the record and the ritual log and renders `Ritual.tsx` (client) with the parsed events, or a "no replay available" panel when the log is missing or malformed (Requirement 15.5, 15.7). The page also reads, at build time, the committed facts the replay engraves — the corpse `package.json` license and the record's wall-clock start date — and the real corpse-vs-risen diff (`loadSourceDiff` + `diffLines`), and passes them as plain data; a fact absent from the log/record (publish date, weekly downloads, tarball integrity hash) is omitted, never invented.
- `buildReplay` (`src/lib/ritual-replay.ts`, pure) groups the log into the five acts. A detail event is filed under its *owning* act via a fixed `type → act` map (`coroner-surface`/`reconciliation → autopsy`, `necromancer-round → modernize`, `trial-input`/`possession`/`advisory-attack`/`exorcism → trial`), not merely the stage that happens to be open. The worker emits some detail events just outside their stage bracket (a `necromancer-round` immediately before `stage-started modernize`; the `exorcism` immediately after `stage-finished trial`), so assigning by the open stage alone would silently drop them; the map keeps them. Each act's events are then re-sorted by `t` (non-decreasing `t` is a validated log invariant, so this only tidies the orphan-before-start case).
- `Ritual.tsx` plays the five acts as a staged, one-viewport-per-act experience (not a column of log boxes): a persistent top rail names the acts and labels the run as a replay with its seed, `kiro-cli` version, recorded date, and real duration; a fixed bottom transport bar gives play/pause, step, speed 1x/2x/4x, restart, and skip with visible keyboard shortcuts (space, ← →, R); acts cross-fade behind a short title card. Act I Exhume engraves the recorded facts on a rising coffin; Act II Autopsy reveals the coroner's per-function findings and the ground-truth probe stamp; Act III Modernize shows the real side-by-side diff with changed lines lighting up, the necromancer round(s), and the exorcism notice; Act IV Trial runs equivalence (facing CORPSE/RISEN altars, a counter climbing to the true `inputsRun`, per-function bars) then the attack (the advisory id, each attack input large with corpse marked VULNERABLE, the upstream fix, and risen marked FIXED only when it equals upstream — an attack where risen diverges from upstream is shown honestly and *not* stamped fixed), stopping on a possession when the log records one; Act V Rise stamps the record's verdict seal and a plaque of the true totals plus the publish state. "Skip animation — show everything" and `prefers-reduced-motion` both render the full static document (every sampled input and every attack in tables). Motion is transform/opacity only.
- `TrialReport.tsx` gains the ritual link, the collapsible corpse-vs-risen diff (a pure `diffLines` helper plus plain-CSS syntax colouring, no new dependency), the per-advisory attack table, the sampled-input table, every possession with its resolution, and exorcisms with justification (15.11). Its banner is a `<section>`, not a `<header>`, so the shared site `<header>` from the layout is the one header on the page.
- The shared site chrome (`SiteHeader`/`SiteFooter`) is rendered once, by the root `layout.tsx`. Page components (`/crypt`, the ritual replay, the "no replay" panel) do not render their own copy, so every page has exactly one `<header>`.
- `/crypt/page.tsx` lists every record (15.13) with a verdict seal and the true totals (functions verified, inputs run, possessions, exorcisms, advisories fixed), in the same stamp language as the ritual Rise act; `Tombstone.tsx`/`Graveyard.tsx` route risen stones to the ritual and show the local-command panel for an uncrypted dead/dying stone (15.12); the home hero's "Watch a resurrection" entry is a seal-stamped card carrying the featured record's true totals, fed from the server page; a pure `overridesSnippet(record)` in `src/lib/presentation.ts` returns the `overrides` snippet only when `record.risen.publishedAs` is set, else a "not published yet" marker (15.14).


### Correctness property

21. **A ritual log is valid exactly when it is well-formed and its totals are true.** For any generated valid ritual log (events in non-decreasing time order, every `stage-finished` matched by an earlier `stage-started`, a single trailing `run-finished` whose `totals` equal the counts the full run produced), `validateRitualLog` returns `ok`; and for any log that violates one of these — times out of order, an unmatched `finished`, or a `run-finished` whose totals are taken from the kept sample instead of the true run totals — `validateRitualLog` returns `not ok` naming the violation, and `parseRitualLog` of malformed input returns `null` without throwing. *Validates: Requirement 15.1, 15.3, 15.4, 15.5*

This is the single new pure gate. The replay and the evidence views add no correctness property: like the Requirement 14 redesign they are presentation-only and read their figures straight from the validated log and the crypt record. The existing properties remain in force.

### Publish only an already-verified risen build — `src/worker/publish.ts` (new), `src/worker/rise.ts`, `scripts/publish-risen.mjs` (new)

The old `publishRisen` in `rise.ts` ran `npm publish --access public` inside the committed `crypt/<name>@<version>/risen`, whose `package.json` still names the original unscoped package. That path is removed. Publishing now has one home: a dedicated `src/worker/publish.ts` module, bundled and run by `scripts/publish-risen.mjs` exactly as `resurrect.ts` is run by `scripts/resurrect.mjs` (esbuild, `packages: "external"`, output under `.morgue/.build`), wired as `npm run publish-risen`.

The command is `npm run publish-risen -- <name>@<version> [--scope @x] [--execute]`. Its default is a **dry run**: every gate, the staging, `npm pack --dry-run`, and the smoke test run, and the command prints what would be published, but no `npm publish` is performed. `--execute` is the only switch that performs the real publish, and only after every gate and the smoke test pass. The scope comes from `--scope` or `NPM_SCOPE`; without one the command refuses before touching anything.

**Pure core (tested, no I/O, no clock).** The decision whether a record may be published is a pure function `publishGates(input): { allowed: boolean; refusals: string[] }` over plain data: the record (status, trial, `risen.publishedAs`), the corpse license, whether a `LICENSE` file is present in the risen dir, whether `ritual.json` exists and its `run-finished` totals equal the record's trial totals, and whether the scoped name@version is already on the registry (a boolean the impure caller fetched with `npm view`). It reuses the existing pure `publishDecision(status, { publish: true })` (Property 13) and `licenseGate`, adding only the new gates. Supporting pure helpers, each with tests: `scopedName(scope, corpseName)` → `<scope>/<basename>` (strips any existing scope, refuses an empty scope); `stagedManifest(record, corpse, originalManifest, scope, repoUrl)` → the published `package.json` object (scoped name, corpse version, preserved author/license/keywords/description, `repository` with `directory`, `publishConfig`, a `files` field set to the computed shipped file set, and the `revenant` provenance field); `stagedReadme(...)` → the README string; `shippedFiles(fileMap, main)` → the sorted set of relative paths the tarball may ship, and `packAllowed(fileList, allowed)` → `{ allowed, offenders }` against that computed set (see below); and `smokeMismatches(record, samples)` → the list of exported-function calls whose freshly-installed outcome disagrees (by the trial's own `outcomesAgree`) with the outcome recorded in `ritual.json`. The sampled inputs and recorded risen outcomes are read from the `trial-input` events of `ritual.json` (one per exported function, matched to the record's ground-truth surface).

**The shipped file set is computed, not fixed (Requirement 16.7).** An earlier draft used a fixed allowlist `{ index.js, index.d.ts, package.json, README.md, LICENSE, RESURRECTION.md, advisories.json, exorcisms.json }`. That was a mistake: a risen entry such as `querystring`'s `index.js` requires `./decode` and `./encode`, so the fixed list staged a tarball whose entry could not resolve its own dependencies, and the smoke test correctly refused it. The shipped set is instead derived by a pure function `shippedFiles(fileMap, main)` over a map of the risen directory's relative file paths to their contents:

- **(a) entry + local closure.** Start from `main` (defaulting to `index.js`), resolve it in the map, then walk the transitive closure of its RELATIVE `require("./x")` / `import ... from "./x"` / `import("./x")` specifiers, resolving each to a `.js`, `.cjs`, `.mjs`, or `.json` file that exists in the map (trying the specifier itself, then the `.js/.cjs/.mjs/.json` extensions, then an `index.*` under a directory specifier). Bare specifiers (no leading `.`) are ignored — a dependency, not a shipped file. The walk NEVER follows a path that escapes the risen root (any `..` that climbs above the root is dropped), and NEVER enters `node_modules`, test files, or dotfiles.
- **(b) type declarations.** For each shipped `.js/.cjs/.mjs` module, the sibling `.d.ts` of the same base name is added when it exists in the map.
- **(c) fixed metadata.** The members of `{ package.json, README.md, LICENSE, RESURRECTION.md, advisories.json, exorcisms.json }` that exist in the map.

`shippedFiles` is pure (a map in, a sorted array out), total, idempotent on its own output, always contains the entry, and never returns a path outside the root (Property 23). `packAllowed(fileList, allowed)` then refuses any packed path (after stripping the `package/` prefix) that is not in that computed `allowed` set, so an unexpected file such as a stray `test/index.js` is still refused. The impure caller passes `shippedFiles(...) ∪ { package.json, README.md, LICENSE, RESURRECTION.md, advisories.json, exorcisms.json }` as the `allowed` set, because staging always writes `package.json` and `README.md` and npm force-includes `README`, `LICENSE`, `package.json`, and the main file regardless of the `files` field; those metadata names are therefore always permitted even when the committed risen directory did not contain them.

**Impure orchestration (one function, injected `Spawner` and clock).** `publishRisen(spawn, input)`:

1. Loads the record and ritual log from the crypt, resolves the scope, and evaluates `publishGates`. On any refusal it prints every reason and exits non-zero without staging.
2. Copies `crypt/<name>@<version>/risen` to a fresh staging dir under `.morgue/publish-<name>@<version>-<rand>/`, writes the staged `package.json` and `README.md` there, and leaves the original `LICENSE` untouched. The committed crypt tree is never written to.
3. Reads the committed `risen/` tree into a file map, computes the shipped file set with `shippedFiles`, writes it as the staged manifest `files`, runs `npm pack --dry-run` in staging, prints the file list and size, and refuses via `packAllowed` if any packed path is outside that computed set.
4. Runs `npm pack` in staging, installs the tarball into a temp project under `.morgue/`, requires it under the scoped name in a child process, calls each surface function once with a sampled input, and refuses on any `smokeMismatches`.
5. On `--execute` only: runs `npm publish --access public` **in the staging dir** (never the crypt), and on success (exit 0) has the worker update `crypt/<name>@<version>/record.json` `risen.publishedAs` to `<scope>/<basename>@<version>` and append a `published` ritual event (timestamp + registry URL) to `ritual.json`. On a dry run nothing under `crypt/` is written.

The `rise.ts` in-run `--publish` flag is removed: the resurrection worker no longer publishes. `publishDecision`/`pullRequestDecision` stay (the PR path is unchanged); the dead `publishRisen` helper in `rise.ts` is deleted so no code path can `npm publish` in the unstaged risen dir. `RiseFlags.publish`/`npmScope` are dropped from the rise stage and documented as moved to `publish-risen`.

**Ritual schema extension.** A `published` event `{ type: "published", t, name: "<scope>/<basename>@<version>", url }` is added to the `ritualEventSchema` discriminated union and to `validateRitualLog` (it carries no stage and no totals, so the existing invariants are unaffected; it may appear only after `run-finished`, which the validator now allows as the sole event type permitted to follow the final event). Old logs without it still parse (it is simply an additional variant). Tests cover a log with and without the event.

**UI.** Every place that already reads `record.risen.publishedAs` — `TrialReport.tsx` ("Published as"), `Ritual.tsx` (Rise act), `/crypt`, and the tombstone — renders, when it is set, the published name as an npm link (`https://www.npmjs.com/package/<scoped-name>`) and the `overridesSnippet(record)` block. `overridesSnippet` already emits `"<name>": "npm:<scope>/<basename>@<version>"` when `publishedAs` is set; the only change is to pass the corpse version through so the snippet pins the version rather than `@latest`.

### Correctness property

22. **A publish is allowed exactly when every gate holds.** For an arbitrary crypt record and publish context, `publishGates` returns `allowed: true` if and only if all of these hold: the record status is `risen`; `publishDecision(status, { publish: true })` is true; the corpse license passes `licenseGate` and a `LICENSE` file is present; the ritual totals equal the record's trial totals; `record.risen.publishedAs` is `null`; and the scoped name@version is not already on the registry. In particular a record with any possession, any open or `fix-claimed-unverified` advisory, a non-permissive license, or a non-null `publishedAs` is **never** `allowed`, for any value of the other fields; and when `allowed` is false the refusal list names at least one failed gate. *Validates: Requirement 16.4, 16.12*

This is the single new pure gate for this requirement. The staging, pack-allowlist, smoke test, and `published`-event append read their figures from the validated record and ritual log and add no further correctness property beyond `packAllowed` and `smokeMismatches`, which are covered by example and property tests. All existing properties remain in force; the publish path never runs `npm publish` in tests (a fake spawner is injected) and never reaches the registry.

23. **The shipped file set is a bounded, idempotent closure that always contains the entry (Requirement 16.7).** For an arbitrary file map and `main`, `shippedFiles(fileMap, main)` returns a set of relative paths such that: every returned path exists in the map; no returned path escapes the root (none resolves above the root, none enters `node_modules`, none is a dotfile, none is a test file outside the metadata set); the resolved entry is always present when it exists in the map; and the function is idempotent in the sense that every member of the output, treated as an entry over the same map, is itself shipped (the closure is closed under the local-require relation). *Validates: Requirement 16.7*

## Bound the modernize run and kill the whole kiro-cli process tree on timeout (Requirement 17)

Two real failures on `minimist@0.0.8` and `deep-extend@0.4.2` motivate this section. Both died with `kiro-cli timed out after 1200000ms`, and the diagnosis is structural rather than a tuning problem.

### Process-group kill — `src/worker/spawn.ts` (changed)

`nodeSpawner` already pipes output and kills the child on timeout, but it kills only the direct child. `kiro-cli` spawns its own model and tool subprocesses; a `child.kill("SIGKILL")` on the leader does not reach them, so after the timeout the descendants ran on for hours spending credits. The fix is to make the captured child the leader of its own process group and, on timeout, signal the whole group:

- On the **piped** path (the default, used by every `kiro-cli` stage) the child is spawned with `detached: true`. On POSIX this makes the child a process-group leader whose group id equals its pid, so `process.kill(-child.pid, "SIGKILL")` reaches the child and every descendant at once. The child's stdio stays piped exactly as before, so capture and the `timedOut` flag are unchanged.
- On the **`inheritStdio`** path (used only by the real `npm publish`, Requirement 16.13) nothing changes: the child stays attached to the parent's terminal, is NOT detached, and is killed as before. Detaching an interactive child would break its controlling-terminal prompts, which is exactly what Requirement 16.13 needs.
- The timeout handler calls a small `killTree(child)` helper: when the child was detached and has a pid it calls `process.kill(-pid, "SIGKILL")`; if that throws (for example `ESRCH`, the group already gone) it falls back to `child.kill("SIGKILL")` and swallows the error. The spawner still resolves, never rejects (Requirement 17.4). `detached: true` also means the parent should not keep the child reference alive beyond the kill; the existing `close`/`error` settling is unchanged.

No new `SpawnOptions` field is needed: the process-group behaviour is implied by `inheritStdio` (off ⇒ detached + group kill; on ⇒ unchanged). This keeps the `Spawner` contract and every injected fake untouched.

### Modernize budget and the `--modernize-timeout-min` option — `src/worker/modernize.ts`, `src/worker/resurrect.ts` (changed)

`DEFAULT_MODERNIZE_TIMEOUT_MS` rises from `20 * 60_000` to `30 * 60_000` (Requirement 17.5). The resurrect CLI gains a `--modernize-timeout-min N` flag parsed by the existing pure `parseArgs`: `N` must be a finite number greater than zero, else `parseArgs` throws and `main` exits 2 before any stage runs (the same validation shape as `--seed`). The parsed minutes are carried on `ResurrectArgs` as an optional `modernizeTimeoutMs` (minutes × 60 000) and passed into every `modernize(...)` call in the repair loop via its existing `options.timeoutMs`. When the flag is absent the modernize stage keeps using `DEFAULT_MODERNIZE_TIMEOUT_MS`. Parser coverage is an example test on `parseArgs` (valid N, missing value, non-numeric, zero, negative).

### Necromancer scope — `.kiro/agents/necromancer.json` (changed)

The agent prompt gains two sentences and no deletions: a stated time budget, and a rule that the necromancer may run only a small sanity check — a handful of representative calls and the corpse's own test suite (rule 6 already keeps those tests) — and must NOT write or run large differential fuzzers or equivalence harnesses, because an automated trial is the sole equivalence judge (rule 1 already announces that trial). Every existing rule — behaviour-is-sacred, minimal-fix, the exorcism rules, the advisory-accounting rules, preserve-license, keep-the-tests, and do-not-publish/push — stays exactly as written.

### Correctness property

24. **A timed-out captured child leaves no live descendant.** When the spawner runs a captured (piped) child that itself spawns a grandchild and the child exceeds its `timeoutMs`, after the spawner resolves the grandchild process is no longer alive. The test starts a tiny Node script (no network) that forks a grandchild which writes its pid to a file and then sleeps far longer than the timeout; after the spawner reports `timedOut`, the grandchild pid is dead (`process.kill(pid, 0)` throws `ESRCH`). The `inheritStdio` path is unaffected: its existing example test still passes. *Validates: Requirement 17.1, 17.2, 17.4*

This is the single new correctness-bearing test for this requirement; it is an example test over real child processes (not a pure `fast-check` property, because it exercises OS process-group behaviour), kept beside `spawn.test.ts`. The budget change and the necromancer-scope change are covered by the `parseArgs` parser test and by the unchanged agent-wiring tests respectively; no existing property is weakened.

## Observe side effects on built-in prototypes (Requirement 18)

The trial records only the return value or thrown error of a call (`Outcome` in `src/lib/trial/types.ts`), so a call that mutates a shared built-in prototype — the whole mechanism of a prototype-pollution attack — produces an outcome that looks identical to a pure call that returned the same value. On `minimist@0.0.8` and `deep-extend@0.4.2` the risen package correctly stopped polluting `Object.prototype`, but because both corpse and risen *returned* the same value, `outcomesAgree` reported agreement; the witness check then failed the (correct) exorcism as "changes nothing observable", and the attack-input search found nothing. The fix makes the side effect part of the observed outcome, so the one thing that differs is finally visible.

### The side-effect model — `src/lib/trial/types.ts` (changed, additive)

```ts
/** The built-in prototypes a prototype-pollution / built-in-override attack
 *  mutates. The `Object` constructor itself is included because `Object.foo = …`
 *  is cheap to snapshot and is a real built-in override. */
export const WATCHED_PROTOTYPES = [
  "Object.prototype", "Array.prototype", "Function.prototype",
  "String.prototype", "Object",
] as const;
export type WatchedPrototype = (typeof WATCHED_PROTOTYPES)[number];

/** One change a call made to a built-in prototype. `value` is present for
 *  `added`/`changed` and is the new value serialised the same way a returned
 *  value is (JSON, with the same fallback for non-JSON values). Absent for
 *  `removed`. */
export interface SideEffect {
  proto: WatchedPrototype;
  key: string;
  change: "added" | "removed" | "changed";
  value?: unknown;
}
```

`Outcome`'s `return` and `throw` variants gain an optional `sideEffects?: SideEffect[]`. Optional, so (a) outcomes recorded before this requirement and committed ritual logs still parse, and (b) an outcome with no side effects is written without the field. The absence of the field and an empty array are equal in meaning (Requirement 18.3); `outcomesAgree` normalises both to `[]`.

### Snapshot, diff, restore — `src/lib/trial/side-effects.ts` (new, pure)

Three pure functions plus one capture helper that reads the live prototypes. The pure core takes plain data so Property 25 exercises it directly, no child process needed.

```ts
/** A snapshot of one prototype's own enumerable+non-enumerable string-keyed
 *  property descriptors, captured as a sorted, serialisable map so two
 *  snapshots can be diffed and compared deterministically. */
export type ProtoSnapshot = Record<string, DescriptorRecord>; // key -> descriptor
export type Snapshot = Record<WatchedPrototype, ProtoSnapshot>;

/** Capture the current own-property descriptors of every watched prototype.
 *  Impure (reads the live built-ins); called only inside the trial child. */
export function captureSnapshot(): Snapshot;

/** Pure diff: the side effects that turn `before` into `after`, sorted by
 *  (proto, key). A key present only in `after` is `added`; only in `before` is
 *  `removed`; present in both with a different descriptor is `changed`. */
export function diffSnapshots(before: Snapshot, after: Snapshot): SideEffect[];

/** Impure restore: re-add removed keys, remove added keys, and restore changed
 *  descriptors so each watched prototype equals `before` again. Called inside
 *  the child after every call (Requirement 18.4). */
export function restoreSnapshot(before: Snapshot): void;

/** Pure: two side-effect lists are equal when they are equal as sorted lists
 *  (same proto, key, change, and serialised value). */
export function sideEffectsEqual(a: SideEffect[] | undefined, b: SideEffect[] | undefined): boolean;
```

Only own **string** keys of the watched prototypes are tracked (symbol keys and the prototype chain are out of scope; pollution attacks set string keys). A descriptor is recorded as `{ value?, get?: boolean, set?: boolean, writable, enumerable, configurable }` where the `value` is serialised like a return value; a getter/setter is recorded by presence so a corpse that installs an accessor is still seen as a change. Restoration uses `Object.defineProperty` with the saved descriptor and `delete` for added keys; it is best-effort for non-configurable built-ins (which cannot be polluted anyway) and never throws.

### Child integration — `src/lib/trial/child.ts` (changed)

Around the one place a call is dispatched (`fn(...args)`), the child now:

1. captures `before = captureSnapshot()`,
2. runs the call (return or throw as today),
3. captures `after = captureSnapshot()` and computes `sideEffects = diffSnapshots(before, after)`,
4. calls `restoreSnapshot(before)` so the next input starts clean,
5. attaches `sideEffects` to the `return`/`throw` outcome (omitted when empty).

The snapshot/diff/restore wraps both the success and the throw path, so a call that pollutes and then throws is still recorded. The predicate-evaluation path is unchanged (predicates read args, they do not run the package).

**`__proto__` transfer (Requirement 18.7).** Node's `child_process` IPC uses structured-clone-like serialisation that preserves an own `__proto__` key, but the child's message handler must not reconstruct args through a path that collapses `__proto__` into the object's prototype. The child already receives `msg.args` directly from the IPC message and spreads them into the call, which preserves an own `__proto__` key; a test asserts that an input `[{ ["__proto__"]: { polluted: 1 } }]` arrives in the child with an own `__proto__` property (checked via `Object.getOwnPropertyNames`), so the attack input the generator produces is the attack input the function receives. No JSON round-trip is introduced on the args path (JSON.parse would drop `__proto__`); the IPC structured path is kept.

### Outcome equality — `src/lib/trial/diff.ts` (changed)

`outcomesAgree` gains the side-effect comparison as a conjunct:

```ts
case "return":
  return isDeepStrictEqual(a.value, b.value) && sideEffectsEqual(a.sideEffects, b.sideEffects);
case "throw":
  return a.errorClass === b.errorClass && sideEffectsEqual(a.sideEffects, b.sideEffects);
```

`timeout` and `crash` carry no side effects and are unchanged. Because every comparison in the trial — possession detection, `selfAgreesOnPair`, `checkWitnesses`, the oracle witness/attack comparisons, and `classify`/`classifyDivergence` (through the booleans the trial computes with `outcomesAgree`) — already routes through this one function, extending it is the single change that makes side effects part of equality everywhere (Requirement 18.6). `corpseVulnerable` additionally learns to treat a recorded side effect on a watched prototype as a behavioural witness of the vulnerability class, so a corpse that pollutes a prototype is advisory-vulnerable on that input even when its return value looks ordinary (Requirement 18.6, consistent with Requirement 13.2).

### Report and ritual display — `src/components/TrialReport.tsx`, `Ritual.tsx` (changed, additive)

`outcomeText`/`looseOutcomeText` append a short side-effect clause when the outcome carries one, e.g. `returned {…}; pollutes Object.prototype.polluted`. A small pure helper `sideEffectText(sideEffects)` formats the list (`pollutes <proto>.<key>` for `added`/`changed`, `deletes <proto>.<key>` for `removed`), reused by both components. No new component is introduced; the existing possession, witness, and attack-input rows now carry the clause.

### Correctness property

25. **Snapshot/restore round-trips and outcome equality includes side effects.** For an arbitrary set of own-string-key changes applied to a copy-model of the watched prototypes, `restoreSnapshot(captureSnapshot-before)` returns the model to its exact original own-property descriptors, and `diffSnapshots(before, after)` lists exactly the applied changes sorted by (proto, key); and for arbitrary outcome pairs, `outcomesAgree(a, b)` is true exactly when their return/throw parts agree (as before) AND `sideEffectsEqual(a.sideEffects, b.sideEffects)`, so two outcomes with deeply-equal return values but different side effects never agree, and an absent side-effect list equals an empty one. The snapshot/diff/equality functions read no clock and perform no I/O. *Validates: Requirement 18.2, 18.3, 18.4, 18.5, 18.8*

This is the single new correctness property for Requirement 18. The child integration (capture/restore around the real call) and the `__proto__` transfer are covered by example tests over real child processes against a new prototype-pollution fixture pair, and the report/ritual clause by the existing component tests; no existing property is weakened, and every existing comparison keeps its meaning now computed over outcomes that include side effects.

## Latest publish time comes from per-version timestamps (Requirement 12.7)

`latestPublishTime` in `src/lib/sources/npm-registry.ts` is pure. It scans the registry document's `time` map, skips the non-version keys `created` and `modified`, ignores unparseable dates, and returns the maximum remaining timestamp, or `null` when none remains (the caller then returns the unknown variant). `time.modified` is never read, because npm advances it on metadata-only changes, which made `request@2.88.2` (last published 2020-02-11) appear published in 2026.

**Property 27: the latest publish time ignores `time.modified` and `time.created`.** For any registry document, whatever values `time.modified` and `time.created` hold, `latestPublishTime` equals the maximum of the parseable per-version timestamps, and is `null` exactly when there are none. _Validates: Requirement 12.7_

## Retrial mode on an existing corpse/risen pair (Requirement 19)

### `--retrial` / `--from` — `src/worker/resurrect.ts` (changed)

`parseArgs` gains two options: `--retrial` (a boolean flag) and `--from <dir>` (a path). The pure parser validates the pairing — `--retrial` requires `--from`, and `--from` without `--retrial` is rejected — and carries them on `ResurrectArgs` as `retrial?: boolean` and `fromDir?: string`. A missing `<dir>` value after `--from` throws, as `--seed` does. This keeps every bad-argument rejection in the pure parser, before any stage runs (so Requirement 19.5's "no network, no agent, no record" holds for the argument-shape failures).

`runResurrection` branches once at the top: when `args.retrial` is set it calls a new `runRetrial(args, deps)`; otherwise the existing pipeline runs unchanged (Requirement 19.6). `runRetrial`:

1. **Resolve the run directory.** Read `<dir>/record.json` for the corpse `{ name, version }` (Requirement 19.2); no `collectFacts`, so no network. Refuse with a named-artefact message when `<dir>`, `<dir>/corpse`, `<dir>/risen`, or `<dir>/record.json` is missing (Requirement 19.5).
2. **Obtain the surface.** Prefer an existing `<dir>/surface.json`; parse it with `parseSurface`. When it is absent or does not parse, reconstruct the surface from a ground-truth probe of `<dir>/corpse` (`probeExports`, no agent) so the trial can still run; only when even that cannot produce a usable surface does it run the coroner (`autopsy`) — autopsy agent work runs *only* when the needed artefacts do not already exist (Requirement 19.3). `autopsy.md` is copied through when present; it is not required for the trial.
3. **Read exorcisms and advisories.** Read `<dir>/risen/exorcisms.json` and `<dir>/risen/advisories.json` if present (the necromancer's committed outputs), using the same parsers the normal run uses; the necromancer is never run (Requirement 19.3).
4. **Prepare the oracle** exactly as the normal path does *when* advisory records are available. Retrial does not re-fetch OSV by default; it reuses the advisory ids present on the risen `advisories.json`/record so the oracle and accounting re-run over the same advisories. When an oracle source directory already exists under `<dir>/oracle/corpse` it is reused; otherwise the oracle is recorded absent (never fabricated), which only ever makes a `fixed` claim `fix-claimed-unverified` — never more favourable.
5. **Run trial, revise accounting, rise.** Re-run `runTrialHarness` on `<dir>/corpse` and `<dir>/risen`, apply the oracle results to the accounting (`reviseAccounting`), and write the record and ritual through the same `rise` / `writeRitualLog` path a normal run uses (Requirement 19.4, 19.7). The stage log contains `trial` and `rise` (and `autopsy` only if it ran); exhume and modernize are absent, which is a truthful record of what the retrial did.

No publish, no PR, no hand-edit: retrial reuses `rise` with `flags` that never include `--publish` (removed) and only honour `--open-pr` if explicitly passed, exactly as a normal run (Requirement 19.7). Tests drive `runRetrial` with a prepared `<dir>` fixture and the fake spawner; the real kiro-cli and the network are never touched.

### Correctness property

No new correctness property is required for Requirement 19: the retrial is an orchestration that reuses the already-property-tested trial, oracle, and accounting functions over an existing pair. Its argument parsing is covered by an example test on `parseArgs` (`--retrial` requires `--from`; `--from` alone is rejected; a valid pair sets both), and its refuse-on-missing-artefact behaviour by example tests over a prepared run directory with each required artefact removed in turn. The existing properties remain in force.

## Repair rejected witnesses (Requirement 20)

`repairPlan(trial)` in `src/worker/modernize.ts` is pure: it maps a trial result to the drift counterexamples (as before) and the rejected witnesses, and says whether a repair round is needed. The repair loop in `runResurrection` uses it both to build the next round's input and to decide when to stop, so the loop now continues on rejected witnesses as well as on possessions. `necromancerPrompt(driftCount, witnessCount)` is pure and returns the ordinary prompt, the drift prompt, the witness prompt, or both. `modernize` removes any repair file from an earlier round before writing the files this round needs. The trial, the witness check and the status rule in `rise` are unchanged.

**Property 26: rejected witnesses are repaired, never ignored.** For any trial result, a repair round is needed exactly when the trial reported a possession or rejected a witness; every rejected witness reaches the necromancer unchanged; and the prompt names `witness-repair-input.json` exactly when there is a rejected witness and `repair-input.json` exactly when there is drift. _Validates: 20.1, 20.2, 20.5_
