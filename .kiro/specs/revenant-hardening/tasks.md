# Implementation plan: Revenant hardening

Tasks marked `*` are property-based test tasks. Each task lists the requirements it satisfies. Tasks are ordered so each can reach `main` on its own with a green build (tests, typecheck, production build), per `.kiro/steering/git-conventions.md`.

- [x] 1. Upgrade dependencies to current stable releases
  - Upgrade `next`, `react`, `react-dom`, `typescript`, `vitest`, `fast-check`, `tailwindcss`, the `@types/*` packages, and lint tooling to current stable releases; add no new runtime dependency
  - Make the smallest code changes needed to keep `npm test`, `tsc --noEmit`, and `npm run build` green
  - Verify `npm audit` reports zero `high` or `critical` advisories
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6_

- [x] 2. Ground-truth export probe
  - [x] 2.1 Implement `probe-child.ts` (load resolved entry, same interop unwrap as `child.ts`, report `{ name, arity }` per function export, invoke nothing) and the parent fork in a probe helper with a timeout
    - _Requirements: 2.1, 2.2, 2.3, 2.5_
  - [x] 2.2 Implement pure `reconcile(surface, truth)` and the `GroundTruthExport`/`Reconciliation` types in `src/lib/trial/exports.ts` with example tests (missing, extra, arity mismatch, ok)
    - _Requirements: 2.4, 3.2_
  - [x]* 2.3 Property test: ground truth is a superset of the trial surface
    - **Property 1** — _Validates: 2.4, 3.2_
  - [x]* 2.4 Property test: reconciliation is exact on arity
    - **Property 2** — _Validates: 3.2_

- [x] 3. Surface validation and coroner reconciliation loop
  - [x] 3.1 Extend the surface schema and reconcile the coroner's `surface.json` against ground truth in `src/worker/autopsy.ts`, with bounded retries passing the specific errors to the coroner
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.6_
  - [x] 3.2 Record coroner attempt count and final reconciliation outcome into the autopsy result for the crypt record
    - _Requirements: 3.5_
  - [x] 3.3 Update the `coroner` agent instructions so it annotates only exports present in the supplied ground-truth list
    - _Requirements: 3.6_

- [x] 4. Richer parameter specs
  - [x] 4.1 Extend `ParamSpec` (optional, object keys, literals) in `src/lib/trial/surface.ts`; keep `parseSurface` accepting the legacy flat `params` form; replace `partitionSurface` with pure `planExport`
    - _Requirements: 4.1, 4.5, 4.6_
  - [x] 4.2 Example tests for `planExport`: required-unknown ⇒ unverified; optional-ungeneratable ⇒ exercised with param omitted and still verified; all-generatable ⇒ verified
    - _Requirements: 4.2, 4.3, 4.4, 4.5_
  - [x]* 4.3 Property test: legacy surface files still parse
    - **Property 10** — _Validates: 7 (backward compatibility), 3.1_
  - [x]* 4.4 Property test: omitting an optional parameter never reduces the verified set
    - **Property 3** — _Validates: 4.2, 4.4_
  - [x] 4.5 Map the new specs to arbitraries in `src/lib/trial/arbitraries.ts` (literals, object-with-keys, optional present/absent, variable-length argument tuple), keeping values JSON-serializable and seeding unchanged
    - _Requirements: 4.1, 4.2_

- [x] 5. Checkpoint: run `npm test`, `tsc --noEmit`, and `npm run build`; fix anything failing before continuing

- [x] 6. Self-agreement check and coverage model
  - [x] 6.1 Add the corpse-vs-corpse self-agreement pass in `src/lib/trial/index.ts`, reusing `outcomesAgree`; move non-deterministic exports to unverified surface and carry per-export self-agreement status
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_
  - [x]* 6.2 Property test: a function that disagrees with itself is never verified
    - **Property 5** — _Validates: 5.2, 5.3_
  - [x]* 6.3 Property test: self-agreement uses the trial's own agreement
    - **Property 6** — _Validates: 5.4_
  - [x] 6.4 Implement pure `summarizeCoverage` and the `Coverage`/`ParamCoverage` types in `src/lib/trial/coverage.ts` with example tests (fully covered, partially covered)
    - _Requirements: 6.1, 6.2, 6.5_
  - [x]* 6.5 Property test: coverage records every parameter exactly once
    - **Property 4** — _Validates: 6.1, 4.3_
  - [x]* 6.6 Property test: coverage totals add up
    - **Property 7** — _Validates: 6.4, 6.5_
  - [x]* 6.7 Property test: full equivalence requires full coverage
    - **Property 8** — _Validates: 6.3, 6.4_
  - [x] 6.8 Add a `querystring@0.2.1` regression example test: an optional structured first argument yields 4 verified functions, not 2
    - _Requirements: 4.2, 4.4, 6.4_

- [x] 7. Carry coverage into the trial result, crypt record, and UI
  - [x] 7.1 Add optional `coverage`, `coronerAttempts`, `groundTruthExports` to `TrialResult`; thread coverage through `runTrial`
    - _Requirements: 6.1, 6.2, 3.5_
  - [x] 7.2 Keep `src/lib/crypt.ts` loading old records; treat missing coverage as unknown (never full)
    - _Requirements: 6.6, 7.1, 7.2, 7.3_
  - [x]* 7.3 Property test: old crypt records still parse
    - **Property 9** — _Validates: 6.6, 7.1, 7.2_
  - [x] 7.4 Present per-function/per-parameter coverage in `TrialReport`; show "partial coverage" unless `fullyCovered`, never labelling partial results full equivalence
    - _Requirements: 6.2, 6.3, 6.4_

- [x] 8. Checkpoint: run `npm test`, `tsc --noEmit`, and `npm run build`; fix anything failing before continuing

- [x] 9. Graveyard scene
  - [x] 9.1 Add pure `sceneDepthFor` (and any new placement helper) to `src/lib/presentation.ts` with unit tests
    - _Requirements: 9.2, 9.6_
  - [x] 9.2 Render a tombstone silhouette (inline SVG, no raster asset, no new dependency) in `Tombstone.tsx`, keeping all `revenant-core` 4.2 data and text equivalents for every encoding
    - _Requirements: 9.1, 9.2, 9.6, 9.7_
  - [x] 9.3 Compose the night-graveyard scene in `Graveyard.tsx` consistent with `docs/banner.svg`
    - _Requirements: 9.1, 9.2_
  - [x] 9.4 Preserve keyboard operation, accessible names, and reduced-motion support; keep the layout working at phone width with no horizontal overflow
    - _Requirements: 9.3, 9.4, 9.5_

- [x] 10. Re-run querystring and broaden the evidence
  - [x] 10.1 Re-run the resurrection of `querystring@0.2.1` through the worker and commit the updated crypt record (never edited by hand)
    - _Requirements: 8.1, 8.5, 8.7_
  - [x] 10.2 Select two further packages the Revenant scan judges `dead`/`dying`, permissive-licensed and mostly pure, verified from live npm-registry and OSV data at selection time; where available, pick at least one with a behaviour-changing advisory for a real exorcism, otherwise record that none was found
    - _Requirements: 8.2, 8.3, 8.4_
  - [x] 10.3 Resurrect each selected package through the worker with a bounded attempt budget; commit each crypt record; report any failure honestly; publish nothing and open no pull request
    - _Requirements: 8.2, 8.5, 8.6, 8.7_

- [x] 11. Carry advisories through and account for them
  - [x] 11.1 Add pure `src/lib/advisories.ts` (`AdvisoryRecord`, `AdvisoryDisposition`, `AdvisoryAccounting`, `accountingComplete`, `advisoriesClear`, `openAdvisoryLines`, `parseAdvisoryAccounting`) with example tests
    - _Requirements: 10.3, 10.4, 10.7, 10.10_
  - [x] 11.2 Add `fetchAdvisoryRecords`/`parseVulnRecord` to `src/lib/sources/osv.ts` (id, summary, details, fixed versions; unknown on OSV failure) with fixture tests
    - _Requirements: 10.1, 10.6_
  - [x] 11.3 Extend `Exorcism` with `witnesses`; require non-empty witnesses in `parseExorcisms`; add pure `witnessValid` and run a witness check in `runTrial` that fails the stage when corpse and risen agree or the predicate does not match
    - _Requirements: 10.5, 10.10_
  - [x] 11.4 Fetch advisory records in `resurrect.ts`, write `advisories-input.json`, pass them to `modernize`; validate `risen/advisories.json` (complete, no extras, `fixed`+exorcism matches a declared exorcism); record `AdvisoryAccounting` (unknown when OSV failed)
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.6_
  - [x] 11.5 Update the `necromancer` agent instructions: `advisories-input.json` is the only source of truth; write `risen/advisories.json`; never reason about an unsupplied advisory; every exorcism carries witnesses
    - _Requirements: 10.2, 10.3, 10.5_
  - [x] 11.6 Add the `open-advisory` status to `rise.ts`/`crypt.ts`; `resurrectionStatus` returns it when advisories are not clear; keep publish/PR gated to `risen`; thread `advisoryAccounting`/`witnessFailures` into `TrialResult`; keep old records loading with accounting unknown
    - _Requirements: 10.7, 10.9_
  - [x] 11.7 Show open advisories as text in `TrialReport.tsx` and `Tombstone.tsx`
    - _Requirements: 10.8_
  - [x]* 11.8 Property test: accounting is complete exactly when the id sets are equal
    - **Property 11** — _Validates: 10.4, 10.10_
  - [x]* 11.9 Property test: an open advisory is never publishable
    - **Property 12** — _Validates: 10.7, 10.10_
  - [x]* 11.10 Property test: a witness on which corpse and risen agree fails validation
    - **Property 13** — _Validates: 10.5, 10.10_
  - [x]* 11.11 Property test: old records load with advisory accounting unknown
    - **Property 14** — _Validates: 10.9_
  - [x] 11.12 Re-run the `querystringify@0.0.4` resurrection through the worker with the advisory pipeline and commit the updated crypt record (never edited by hand); report the honest outcome
    - _Requirements: 10.1, 10.3, 10.4, 10.7, 8.5, 8.7_

- [x] 12. Check every claimed fix against the upstream oracle
  - [x] 12.1 Add pure `src/lib/oracle.ts` (`OracleResult`, `UpstreamComparison`, `AttackInput`, `CheckedStatus`, `checkedStatus`, `survivingAttackInputs`, `firstFixedVersion`) with example tests
    - _Requirements: 11.3, 11.7, 11.8, 11.9, 11.11_
  - [x] 12.2 Add the `"fix-claimed-unverified"` disposition status and optional `oracle` field to `AdvisoryDisposition` in `src/lib/advisories.ts`; make `advisoriesClear` require every disposition to be `fixed` (a `fix-claimed-unverified` or `not-fixed` entry is not clear); keep `parseAdvisoryAccounting` and old records loading; extend `openAdvisoryLines`
    - _Requirements: 11.7, 11.8, 11.10_
  - [x] 12.3 Add a seeded `securityStrings()` set and `attackStringArb` to `src/lib/trial/arbitraries.ts` (Object.prototype member names plus `__proto__`/`constructor`/`prototype` injected into strings and object keys), keeping values JSON-serializable and seeding unchanged
    - _Requirements: 11.5_
  - [x] 12.4 Resolve and exhume the upstream fixed version in `resurrect.ts` using the existing `collectFacts` + `exhume` (same integrity check, same safe extraction, into an `oracle/` scratch subdirectory); write the corpse and upstream source paths into `advisories-input.json`; degrade to "no oracle" on any failure, recorded
    - _Requirements: 11.1, 11.2, 11.3_
  - [x] 12.5 Update the `necromancer` agent instructions: `advisories-input.json` now names the corpse source and the upstream fixed source per advisory; port the real upstream fix rather than inventing one; still never reason about an unsupplied advisory
    - _Requirements: 11.2_
  - [x] 12.6 In the trial, start a third child for the upstream fixed version when an oracle exists and exposes the affected export; run each `fixed` advisory's witnesses against it (risen agrees / diverges) and search for attack inputs (corpse vs upstream differ) recording `risenEqualsCorpse`; attach `oracleResults` to the `TrialResult`
    - _Requirements: 11.4, 11.5, 11.6_
  - [x] 12.7 Compute the checked disposition with `checkedStatus` and rewrite each `fixed` disposition: `open` becomes `not-fixed` carrying the surviving attack inputs, no oracle becomes `fix-claimed-unverified`; thread the result into the crypt record so `resurrectionStatus`/`advisoriesClear` gate publish/PR on it
    - _Requirements: 11.7, 11.8, 11.9_
  - [x] 12.8 State the per-advisory oracle disposition in plain words in `TrialReport.tsx` (`fixed` checked against upstream / `open` with the surviving inputs / `fix-claimed-unverified`); never show `fixed` for an unchecked claim
    - _Requirements: 11.9_
  - [x]* 12.9 Property test: a checked disposition is never `fixed` with a surviving attack input
    - **Property 15** — _Validates: 11.6, 11.7, 11.11_
  - [x]* 12.10 Property test: downgrading is monotonic
    - **Property 16** — _Validates: 11.7, 11.11_
  - [x]* 12.11 Property test: no oracle is never `fixed` and never publishable
    - **Property 17** — _Validates: 11.3, 11.8, 11.11_
  - [x]* 12.12 Property test: old records load with oracle result absent
    - **Property 18** — _Validates: 11.10_
  - [x] 12.13 Discard the current `crypt/querystringify@0.0.4` record and re-run its resurrection through the worker with the oracle pipeline (seed 42, ≤3 attempts, no `--publish`, no `--open-pr`, no hand edits); commit the updated record; report the honest outcome and whether `parse('toString=pwned').toString` is still `'pwned'`
    - _Requirements: 11.1, 11.4, 11.6, 11.7, 11.9, 8.5, 8.7_

- [x] 13. Engrave a death mark only on a package that is dead or dying
  - [x] 13.1 Add pure `deathMarkFor(verdict, facts)` and the exported `DEATH_MARK_VERDICTS` allowed set to `src/lib/presentation.ts` (reusing `deathYear`), with example tests (dead/dying ⇒ mark; alive/dormant ⇒ none; in-set but unknown year ⇒ cross + "year unknown")
    - _Requirements: 12.1, 12.2, 12.3, 12.6_
  - [x] 13.2 Render the arch death mark in `Tombstone.tsx` only when `deathMarkFor` returns one; give an `alive` stone a visibly different living treatment from the banner palette without restructuring the layout; keep the risen glow and trial-report link unchanged
    - _Requirements: 12.1, 12.2, 12.4, 12.5_
  - [x]* 13.3 Property test: a death mark is produced iff the verdict is in the allowed set, and never for `alive`
    - **Property 19** — _Validates: 12.1, 12.2, 12.6_

- [x] 14. Justify every exorcism by an applicable advisory
  - [x] 14.1 Add pure `corpseVulnerable(outcome)`, `securityPropertyNames()`, and `classifyDivergence(predicateMatched, corpseVulnerable)` to `src/lib/oracle.ts` with example tests (vulnerable outcome ⇒ exorcised when matched; non-vulnerable match ⇒ possession; no match ⇒ possession)
    - _Requirements: 13.1, 13.2, 13.7_
  - [x] 14.2 Wire the justification check into `src/lib/trial/index.ts` (`runExport` and `shrinkPossession`): when an exorcism predicate matches a divergence, label it `exorcised` only when the corpse is advisory-vulnerable on that input, else record it as a possession (drift)
    - _Requirements: 13.1, 13.3_
  - [x] 14.3 Add a bounded repair loop in `src/worker/resurrect.ts`/`modernize.ts`: when the trial reports drift possessions, re-run the necromancer with the counterexamples (`repair-input.json`) to restore corpse behaviour there while keeping the security fix, reusing the existing stage functions; cap at `MAX_REPAIR_ROUNDS`; record the honest possessed outcome if drift remains
    - _Requirements: 13.4, 13.5_
  - [x] 14.4 Tighten the `necromancer` agent prompt: port the minimal security fix only; never import unrelated upstream behaviour changes, features, or refactors bundled into the same release
    - _Requirements: 13.6_
  - [x]* 14.5 Property test: an exorcism is justified iff predicate-matched and the corpse is advisory-vulnerable; otherwise possession
    - **Property 20** — _Validates: 13.1, 13.3, 13.7_
  - [x] 14.6 Re-run the `querystringify@0.0.4` resurrection through the worker with the justification check and repair loop (no `--publish`, no `--open-pr`, no hand edits); commit the regenerated record; verify with node that `parse('a=b+c')` matches the corpse, `parse('toString=pwned').toString` is the native function, and `Object.prototype` is not polluted; report the honest outcome
    - _Requirements: 13.1, 13.3, 13.4, 13.5, 8.5, 8.7_

- [x] 15. A striking graveyard interface with truthful motion
  - [x] 15.1 Set up shadcn for the project (Tailwind v4 / React 19 / Next 16): add `components.json`, a `cn` helper at `src/lib/utils.ts`, and the `motion` package; install the community components (particles, text-animate, number-ticker, border-beam, magic-card, bento-grid from Magic UI; spotlight-new from Aceternity UI), trying 21st.dev first and falling back to the author registries on its 403; add only dependencies actually used
    - _Requirements: 14.1, 14.11_
  - [x] 15.2 Define design tokens in `src/app/globals.css` from the `docs/banner.svg` palette (colours, radii, shadows) and load one display font and one mono font through `next/font` in `src/app/layout.tsx`; keep the interface dark-only
    - _Requirements: 14.6, 14.8_
  - [x] 15.3 Add pure `tallyVerdicts` and `worstAdvisories` to `src/lib/presentation.ts` with example tests (empty list, unknown advisories, ties, limit)
    - _Requirements: 14.4, 14.12_
  - [x] 15.4 Build the landing hero (`src/components/Hero.tsx`, wired into `src/app/page.tsx`): animated tagline reveal, moonlight spotlight + drifting fog + particles/embers (aria-hidden, paused off-screen), and the scan input as a glowing focused card with a primary action and example chips
    - _Requirements: 14.1, 14.7, 14.9, 14.10_
  - [x] 15.5 Animate the scan progress in `src/components/Graveyard.tsx` (staggered spring entrance per tombstone, live number-ticker counters) and add `src/components/SummaryStrip.tsx` (bento stat cards for the verdict tally and worst advisories); animate the grid layout on filter/sort by verdict
    - _Requirements: 14.2, 14.3, 14.4, 14.7, 14.9_
  - [x] 15.6 Give tombstone cards depth in `src/components/Tombstone.tsx` (pointer-following glare, transform-only hover tilt, green border beam on risen, restrained red/ember aura on dead, animated expandable detail), keeping every fact row, the death-mark rule (Req 12), both labelled publish dates, and the risen glow + trial link unchanged
    - _Requirements: 14.3, 14.7, 14.8, 14.9, 14.11_
  - [x] 15.7 Redesign `src/components/TrialReport.tsx` with animated stat cards, number tickers, a clear corpse-vs-risen comparison, and entrance choreography, keeping partial-coverage honesty and the open-advisory / oracle text
    - _Requirements: 14.5, 14.7, 14.8_
  - [x] 15.8 Verify: `npx tsc --noEmit`, `npm test`, and `npm run build` pass; scan a manifest with request, uuid@3.4.0, querystring, querystringify@0.0.4, flatten@1.0.3, react and check the home page and `/trial/querystringify/0.0.4` render with no runtime or hydration errors; confirm no horizontal overflow at 375/768/1440 px
    - _Requirements: 14.9, 14.10_

- [ ] 16. Final checkpoint: `npm test`, `tsc --noEmit`, `npm run build`, and `npm audit` (zero high/critical) all pass; the committed crypt records are internally consistent (no record shows `fixed` for an advisory that was not checked against an oracle); confirm the deployed URL renders the graveyard scene
  - _Requirements: 1.2, 1.3, 8.1, 8.2, 9.1, 10.4, 10.7, 11.7, 11.9_
