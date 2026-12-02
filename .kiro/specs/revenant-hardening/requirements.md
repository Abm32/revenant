# Requirements: Revenant hardening

## Introduction

The first real resurrection (`querystring@0.2.1`) verified only 2 of its 4 exported functions, and an earlier attempt verified zero. The cause is structural: the `coroner` agent decides the whole trial surface by reading code, and marks parameters `unknown` too readily, so exports that are in fact exercisable are dropped from the trial. Because Revenant's core promise is that *the risen package behaves like the corpse*, an unreliable trial surface undermines the product.

This spec hardens four areas without re-opening the `revenant-core` design where it already holds:

1. **Trial surface reliability.** The set of exports and each function's arity must be ground truth obtained by loading the corpse in a child process, not an LLM's reading. The coroner only annotates parameter kinds for exports that exist. Its surface file is schema-validated and reconciled against the ground-truth exports, with bounded retries. Parameter descriptions become richer (optional parameters, objects with known keys, small literal sets) so a single un-generatable optional argument no longer makes a whole function unverified. Purity is measured by running the corpse against itself first. Coverage is reported per function and per parameter, and partial coverage is never shown as full equivalence. Existing crypt records keep loading.
2. **Dependency freshness.** The scaffold pinned old versions (for example `next@15.0.3`) and `npm audit` reports vulnerabilities. Dependencies must be upgraded to current stable releases so `npm audit` reports no high or critical findings, with tests, typecheck, and the production build still passing.
3. **Evidence breadth.** One resurrection is not enough evidence. `querystring@0.2.1` is re-run after the fixes, plus two further real resurrections of packages the Revenant scan itself judges dead or dying, with permissive licenses and mostly pure functions; at least one should, where a suitable candidate exists, exercise a declared exorcism for a real advisory whose fix changes observable behaviour.
4. **Graveyard visuals.** Tombstones are plain dark cards. They must become real tombstone shapes in a cohesive night-graveyard scene consistent with `docs/banner.svg`, while every visual encoding still carries data and keeps a text equivalent, keyboard operation, reduced-motion support, and phone-width layout.
5. **Advisory accounting (Requirement 10).** Advisories the scan knows about are carried into the resurrection and each one is explicitly disposed of, so a risen package is never claimed publishable while a known advisory it carries is still unhandled.
6. **Advisory-fix oracle (Requirement 11).** A disposition of `fixed` is only ever recorded when it has been checked against an oracle — the upstream fixed version the advisory itself names. A record that says `fixed` for an attack that still works is the exact overstatement this product exists to prevent; Requirement 10 made the necromancer *declare* a disposition, but nothing *checked* that `fixed` was true. This answers a second real defect in `crypt/querystringify@0.0.4`: the risen package only guarded `__proto__`, yet `parse('toString=pwned').toString === 'pwned'` still holds, so the advisory (which is about overriding *built-in properties*, not just `__proto__`) is not fixed, while the record said `fixed`. The pipeline must take the disposition out of the necromancer's hands and decide it from behaviour measured against the upstream fix.

This spec adds to, and must not contradict, `.kiro/specs/revenant-core`. Where a term is defined in `.kiro/steering/product.md`, it is used unchanged.

## Glossary

- **Ground-truth exports**: the export names and arities obtained by loading the corpse's resolved entry point in a child process and inspecting the live module namespace — not read from source by an agent.
- **Surface reconciliation**: comparing the coroner's `surface.json` against the ground-truth exports and the surface schema, and asking the coroner again with the specific errors when they disagree.
- **Parameter spec**: the richer per-parameter description that replaces a single flat kind — may mark a parameter optional, describe an object with known keys, or give a small set of literal values.
- **Self-agreement check**: running the corpse against itself on generated inputs to detect non-determinism before the corpse-vs-risen trial.
- **Coverage**: per-function and per-parameter record of what the trial actually exercised, distinct from whole-function verified/unverified counts.
- **Exorcism**: a declared, justified, intended difference (as in `revenant-core`), used here when a security fix changes observable behaviour.

## Requirements

### Requirement 1: Upgrade dependencies to current stable releases

**User story:** As the operator, I want the project's dependencies current and free of high or critical advisories, so that the demo ships on supported, patched software.

#### Acceptance criteria

1. THE SYSTEM SHALL upgrade every direct dependency and devDependency to a current stable release, with no dependency pinned to a release superseded by a security advisory.
2. WHEN `npm audit` is run on the upgraded project THE SYSTEM SHALL report zero advisories of `high` or `critical` severity.
3. WHEN the upgraded project is tested, type-checked, and built for production THE SYSTEM SHALL have `npm test`, the TypeScript typecheck, and `npm run build` all pass.
4. THE SYSTEM SHALL NOT add a new runtime dependency to perform the upgrade, in keeping with the standard-library-first rule in `.kiro/steering/tech.md`.
5. WHEN an upgrade would require a code change to keep tests and the build green THE SYSTEM SHALL make that change within this requirement rather than weakening a test or disabling a check.
6. THE SYSTEM SHALL be the first task completed, so that every later task builds on current dependencies.

### Requirement 2: Establish the trial surface from ground truth

**User story:** As a developer, I want the list of exercised functions to come from loading the corpse, not from an agent's reading, so that no real export is silently dropped from the trial.

#### Acceptance criteria

1. WHEN a corpse has been exhumed THE SYSTEM SHALL load its resolved entry point in a child process and record the ground-truth exports: each exported name that is a function, with its `length` (arity).
2. THE SYSTEM SHALL obtain the ground-truth exports without executing any exported function and only inside a child process with a timeout, never in the web server or worker parent process.
3. WHEN loading the corpse entry point fails or times out THE SYSTEM SHALL record the failure as the autopsy stage outcome and SHALL NOT fall back to an agent-declared export list.
4. THE SYSTEM SHALL treat the ground-truth exports as the authoritative set of functions the trial may exercise.
5. WHEN computing ground-truth exports THE SYSTEM SHALL resolve the same entry point the trial loads, so the surface and the trial agree on what "the corpse" is.

### Requirement 3: Validate and reconcile the coroner's surface

**User story:** As a maintainer, I want the coroner's surface file checked against a schema and against ground truth, so that a surface that misdescribes the corpse is corrected instead of trusted.

#### Acceptance criteria

1. THE SYSTEM SHALL validate the coroner's `surface.json` against a declared schema and SHALL reject a file whose shape or field values do not conform, naming the specific violations.
2. THE SYSTEM SHALL reconcile the coroner's surface against the ground-truth exports: every ground-truth export SHALL be present in the surface, no surface entry SHALL name an export absent from ground truth, and each surface entry's arity SHALL match the ground-truth arity.
3. WHEN schema validation or reconciliation fails THE SYSTEM SHALL ask the coroner again, passing the specific errors, up to a bounded number of attempts.
4. WHEN the bounded attempts are exhausted without a conforming surface THE SYSTEM SHALL fail the autopsy stage and record which checks still failed on the final attempt.
5. THE SYSTEM SHALL record, in the crypt record, the number of coroner attempts used and the outcome of the final reconciliation.
6. THE SYSTEM SHALL confine the coroner to annotating parameter kinds for exports that exist in ground truth, so the coroner never adds or removes exports.

### Requirement 4: Describe parameters richly enough to exercise optional arguments

**User story:** As a developer, I want optional and structured parameters described precisely, so that one un-generatable optional argument does not make a whole function unverified.

#### Acceptance criteria

1. THE SYSTEM SHALL allow a parameter spec to mark a parameter optional, to describe an object with a known set of keys, and to list a small set of literal values a parameter may take, in addition to the existing scalar, array, object, and unknown kinds.
2. WHEN a function has an optional parameter the generator cannot produce THE SYSTEM SHALL exercise that function with the parameter omitted rather than marking the whole function unverified.
3. WHEN a function is exercised with some parameters omitted THE SYSTEM SHALL record exactly which parameters were exercised and which were omitted.
4. WHEN every required parameter of a function can be generated THE SYSTEM SHALL count that function as verified, independently of whether optional parameters could be generated.
5. WHEN a required parameter cannot be generated THE SYSTEM SHALL list the function as unverified surface with that reason, as in `revenant-core` Requirement 7.6.
6. THE SYSTEM SHALL keep parameter-spec interpretation a pure function of the parsed surface, with no I/O or clock reads.

### Requirement 5: Measure purity before trusting it

**User story:** As a developer, I want non-deterministic exports detected before the comparison, so that equivalence is never claimed for a function that cannot even agree with itself.

#### Acceptance criteria

1. WHEN the trial begins THE SYSTEM SHALL run each verifiable export against the corpse itself on the generated inputs before comparing the corpse with the risen package.
2. WHEN an export's corpse-vs-corpse run disagrees on any input THE SYSTEM SHALL treat that export as non-deterministic and SHALL list it as unverified surface with the reason that it disagreed with itself.
3. THE SYSTEM SHALL NOT count a non-deterministic export toward functions verified.
4. THE SYSTEM SHALL compare corpse-vs-corpse outcomes with the same classification used for corpse-vs-risen, so the self-agreement check and the trial share one notion of agreement.
5. THE SYSTEM SHALL report, per export, whether it passed the self-agreement check.

### Requirement 6: Report coverage per function and per parameter

**User story:** As a developer, I want coverage reported at function and parameter granularity, so that partial verification is never presented as full equivalence.

#### Acceptance criteria

1. THE SYSTEM SHALL report, for each exercised function, which parameters were exercised and which were omitted.
2. THE SYSTEM SHALL keep the whole-function counts of `revenant-core` Requirement 7.8 (functions verified, functions unverified, inputs run, possessions, exorcisms) and SHALL add the per-parameter coverage alongside them, so that the totals are internally consistent.
3. WHEN any function is unverified, or any parameter of a verified function was omitted THE SYSTEM SHALL present the result as partial coverage and SHALL NOT label it full equivalence in the UI or the crypt record.
4. WHEN every function is verified with every parameter exercised THE SYSTEM SHALL be permitted to present the result as full equivalence.
5. THE SYSTEM SHALL compute coverage totals as a pure function, so that verified plus unverified function counts equal the number of ground-truth exports considered.
6. WHEN an existing crypt record lacks the new coverage fields THE SYSTEM SHALL still load and display it, treating the missing coverage as unknown rather than as full.

### Requirement 7: Preserve existing crypt records

**User story:** As the operator, I want already-committed resurrections to keep working, so that hardening does not erase evidence already produced.

#### Acceptance criteria

1. WHEN the crypt loader reads a record written before this spec THE SYSTEM SHALL parse it without error.
2. WHEN a record lacks fields added by this spec THE SYSTEM SHALL supply a safe default that never overstates coverage.
3. THE SYSTEM SHALL keep the `crypt/<name>@<version>/record.json` location and the existing required fields unchanged.
4. THE SYSTEM SHALL never edit a committed record by hand to make coverage look better.

### Requirement 8: Produce broader resurrection evidence

**User story:** As a judge, I want more than one resurrection, so that the equivalence claim rests on several real cases.

#### Acceptance criteria

1. WHEN the hardening fixes are in place THE SYSTEM SHALL re-run the resurrection of `querystring@0.2.1` and record the new result, replacing the old record through the worker (never by hand).
2. THE SYSTEM SHALL produce two further real resurrections of packages that the Revenant scan itself judges `dead` or `dying`, each with a permissive license allowed by `revenant-core` Requirement 5 and mostly pure functions.
3. THE SYSTEM SHALL select those packages from live npm-registry and OSV data verified at selection time, and SHALL NOT assume a package's verdict, license, or advisories without checking the live sources.
4. WHEN a suitable candidate exists THE SYSTEM SHALL choose at least one package with a known advisory whose fix changes observable behaviour, so that a declared exorcism is exercised for real; WHEN no suitable candidate is found THE SYSTEM SHALL record that no advisory-driven exorcism case was available rather than fabricating one.
5. THE SYSTEM SHALL give each resurrection a bounded number of attempts and SHALL report a failure honestly as a `failed` record or a recorded stage failure rather than as a success.
6. THE SYSTEM SHALL NOT publish any risen package to npm and SHALL NOT open a pull request against a third-party repository as part of this spec.
7. WHEN a resurrection completes THE SYSTEM SHALL commit its crypt record under `crypt/` as the only hand-committed artefact, written by the worker.

### Requirement 9: Render a real graveyard scene

**User story:** As a visitor, I want the graveyard to look like a graveyard, so that the theme reinforces the data instead of being plain cards.

#### Acceptance criteria

1. THE SYSTEM SHALL render each tombstone with a real tombstone silhouette (not a rectangular card) and SHALL arrange the plots as a cohesive night-graveyard scene consistent with `docs/banner.svg`.
2. THE SYSTEM SHALL keep every visual encoding carrying data as required by the `.kiro/steering/product.md` theme rule, and SHALL give each encoding a text equivalent, so no information lives only in imagery.
3. THE SYSTEM SHALL keep the graveyard fully operable by keyboard with accessible names on every interactive element, as in `revenant-core` Requirement 4.5.
4. WHEN a visitor prefers reduced motion THE SYSTEM SHALL present the scene without motion, as in `revenant-core` Requirement 4.5.
5. WHEN the viewport is phone-width THE SYSTEM SHALL lay the scene out without horizontal overflow and keep every datum legible.
6. THE SYSTEM SHALL add no decoration that encodes no data, in keeping with the theme rule.
7. THE SYSTEM SHALL keep the tombstone data of `revenant-core` Requirement 4.2 (name, resolved version, last-publish date, weekly downloads, open-advisory count, verdict reasons) visible in the new shape.

### Requirement 10: Carry advisories through and account for them

**User story:** As a maintainer, I want the advisories the scan already knows about to be carried into the resurrection and explicitly accounted for, so that a risen package is never claimed safe to publish while a known advisory it carries is still unhandled.

This requirement answers a real defect found in `crypt/querystringify@0.0.4`: the risen package was still prototype-pollutable (`parse('toString=pwned').toString === 'pwned'`, OSV `GHSA-hxcm-v35h-mg2x`), its `RESURRECTION.md` claimed "no advisories applicable" while reasoning about an unrelated ReDoS advisory the necromancer invented from memory, and the record was nevertheless `risen`. The cause is structural: `src/worker/modernize.ts` passed no advisories to the necromancer, so the necromancer relied on its own memory, and nothing checked that the known advisories were handled.

#### Glossary additions

- **Advisory record**: the identifying data for one advisory carried into the resurrection: its id, summary, details text, and the versions in which it is fixed, obtained from OSV for the corpse's resolved version.
- **Advisory accounting**: the necromancer's per-advisory disposition, written to `risen/advisories.json`: each known advisory id marked either `fixed` or `not-fixed`, with the required justification.
- **Witness**: a concrete input array recorded on an exorcism that demonstrates the intended behavioural difference. The trial runs each witness against corpse and risen; the two must really differ on it.

#### Acceptance criteria

1. WHEN a corpse has been exhumed THE SYSTEM SHALL fetch the advisories affecting the corpse's resolved version from OSV through the existing `src/lib/sources` module, recording each advisory's id, summary, details, and fixed versions, and SHALL give them to the necromancer verbatim as data in the working directory.
2. THE SYSTEM SHALL instruct the necromancer to treat the supplied advisory data as the only source of truth about advisories and SHALL forbid it from relying on its own memory of advisories; the necromancer SHALL NOT name, address, or reason about any advisory id that was not supplied.
3. THE SYSTEM SHALL require the necromancer to write `risen/advisories.json` containing exactly one entry per supplied advisory id, each entry marked either `fixed` or `not-fixed`; a `fixed` entry SHALL either name the exorcism that covers its behaviour change or state why the fix changes no observable behaviour, and a `not-fixed` entry SHALL carry a reason.
4. WHEN the modernize stage completes THE SYSTEM SHALL validate `risen/advisories.json` so that every supplied advisory id appears exactly once, no entry names an id that was not supplied, and every `fixed` entry that names an exorcism matches a declared exorcism in `risen/exorcisms.json`; a validation failure SHALL fail the modernize stage and SHALL NOT be recorded as a successful resurrection.
5. THE SYSTEM SHALL require every declared exorcism to carry one or more witness inputs, and WHEN the trial runs it SHALL run each witness against both corpse and risen and SHALL require that (a) the exorcism's predicate matches the witness and (b) the corpse and risen outcomes really differ on the witness; a witness on which corpse and risen agree, or which the predicate does not match, SHALL fail the trial stage, because a claimed fix that changes nothing observable is not a real fix.
6. WHEN the advisory data could not be fetched from OSV THE SYSTEM SHALL record that the resurrection's advisories are unknown and SHALL NOT record that there are none.
7. THE SYSTEM SHALL store the advisory accounting in the crypt record, and a resurrection with any `not-fixed` advisory, or with unknown advisory data, SHALL be given a distinct status that is never publishable and never eligible for a pull request, whatever opt-in flags are passed.
8. THE SYSTEM SHALL show the open (not-fixed or unknown) advisories as text in both the trial report and the tombstone, so no advisory state lives only in imagery, consistent with Requirement 9.2 and the `.kiro/steering/product.md` theme rule.
9. WHEN the crypt loader reads a record written before this requirement (no advisory accounting field) THE SYSTEM SHALL still parse it and SHALL treat its advisory accounting as unknown rather than as clear.
10. THE SYSTEM SHALL keep the advisory-accounting decisions pure functions of plain data with no I/O or clock reads, so they can be property-tested: accounting is complete exactly when the set of accounted ids equals the set of supplied ids; a record with any open advisory is never publishable; and a witness on which corpse and risen agree always fails witness validation.

### Requirement 11: Check every claimed fix against the upstream oracle

**User story:** As a maintainer, I want a `fixed` disposition to be proven against the version the advisory itself says fixes it, so that the record can never say `fixed` for an attack that still works.

This requirement answers a second real defect in `crypt/querystringify@0.0.4`. Requirement 10 made the necromancer *declare* a disposition and demand a witness, but the witness only had to show that corpse and risen differ *somewhere*; nothing checked that the fix was *complete*. The necromancer guarded only `__proto__`, declared `GHSA-hxcm-v35h-mg2x` `fixed`, supplied `__proto__` witnesses on which corpse and risen do differ, and the record said `fixed` — yet `parse('toString=pwned').toString === 'pwned'` still holds in the risen package. The advisory is about overriding *built-in properties of the resulting object* (its own OSV text), not only `__proto__`. The cause is structural: the disposition was the necromancer's claim, judged only against witnesses the necromancer chose. The fix is to judge every `fixed` claim against an independent oracle — the upstream fixed version the advisory names — and to let the pipeline, not the necromancer, decide the final disposition.

#### Glossary additions

- **Oracle / upstream fixed version**: the first version in which the advisory declares itself fixed, taken from the advisory's `fixedVersions` (OSV `affected[].ranges[].events[].fixed`). For `GHSA-hxcm-v35h-mg2x` this is `querystringify@2.0.0`.
- **Attack input**: a concrete argument array for the affected export on which the corpse and the upstream fixed version behave differently. Each attack input is a demonstration of the vulnerability; a correct fix must make the risen package *not* behave like the corpse on it.
- **Upstream agreement**: for a witness or attack input, whether the risen outcome agrees (by the trial's own `outcomesAgree`) with the upstream fixed version's outcome. Agreement is only ever required on these specific inputs, never across the whole API surface.
- **Checked disposition**: the disposition the pipeline computes from oracle behaviour — `fixed`, `open`, or `fix-claimed-unverified` — which overrides whatever the necromancer wrote.

#### Acceptance criteria

1. WHEN an advisory the scan carried names a fixed version of the same package THE SYSTEM SHALL exhume that upstream fixed version into the same scratch directory, using the same integrity check and the same safe extraction as the corpse, and SHALL never execute it outside the trial child processes.
2. WHEN the upstream fixed version has been exhumed THE SYSTEM SHALL give the necromancer, together with the advisory text, the source of the last affected version (the corpse) and the first fixed version, so the necromancer can port the real fix rather than invent one; the necromancer SHALL still not reason about any advisory id that was not supplied (Requirement 10.2).
3. WHEN no fixed version is named by the advisory, or the named fixed version cannot be fetched or exhumed THE SYSTEM SHALL record that no oracle was available for that advisory and SHALL NOT treat the absence of an oracle as evidence that the fix is correct.
4. WHEN an advisory marked `fixed` by the necromancer has an available oracle that exposes the same affected export THE SYSTEM SHALL, in the trial, run every witness for that advisory against the upstream fixed version and SHALL classify each witness as either *risen agrees with upstream fix* or *risen diverges from upstream fix*; this check SHALL require agreement only on the witnesses, not whole-API equivalence with the fixed version.
5. WHEN an advisory has an available oracle THE SYSTEM SHALL search for attack inputs — inputs on which the corpse and the upstream fixed version differ for the affected export — using the existing trial arbitraries augmented with a small set of security-relevant strings appropriate for JavaScript objects (at least the enumerable names of `Object.prototype` members and the strings `'__proto__'`, `'constructor'`, and `'prototype'`) injected into generated strings and object keys.
6. WHEN an attack input has been found THE SYSTEM SHALL require that the risen package does not behave like the corpse on it (risen and corpse SHALL differ there, by the trial's own `outcomesAgree`); an attack input on which the risen package behaves like the corpse means the advisory is still open and SHALL be recorded with the offending input.
7. THE SYSTEM SHALL set a `fixed` disposition only when the advisory has an available oracle, no attack input remains on which the risen package behaves like the corpse, and every witness passes; otherwise the pipeline itself SHALL downgrade the disposition to `open` and SHALL list the offending attack inputs, whatever the necromancer claimed.
8. WHEN an advisory the necromancer marked `fixed` has no available oracle THE SYSTEM SHALL record its disposition as `fix-claimed-unverified`; a resurrection carrying any `fix-claimed-unverified` disposition SHALL NOT be publishable and SHALL NOT be eligible for a pull request, whatever opt-in flags are passed.
9. THE SYSTEM SHALL state in the trial report, in plain words, which of `fixed` (checked against an oracle), `open` (an attack input or witness still fails), or `fix-claimed-unverified` (no oracle) applies to each advisory, and SHALL NEVER show `fixed` for a claim that was not checked against an oracle.
10. WHEN the crypt loader reads a record written before this requirement (no oracle fields) THE SYSTEM SHALL still parse it and SHALL treat its oracle result as absent, never as a passed oracle check.
11. THE SYSTEM SHALL keep the oracle-based disposition decisions pure functions of plain data with no I/O or clock reads, so they can be property-tested: a disposition is never `fixed` if any attack input has the risen package behaving like the corpse; downgrading is monotonic (adding attack inputs on which risen equals corpse never upgrades a status); and with no oracle the checked disposition is never `fixed`.

### Requirement 12: Engrave a death mark only on a package that is dead or dying

**User story:** As a visitor, I want a tombstone's death mark (the cross and the year) to appear only on a package that is actually dead or dying, so that the graveyard never tells me a maintained package has died.

This requirement answers a real defect in the graveyard UI: `src/components/Tombstone.tsx` engraved a death cross and a year on *every* stone regardless of verdict, so an `alive` package such as `react` was carved `react † 2024`. That is untruthful — the package is not dead. The cause is structural: the arch always rendered `† <year>` (or `† year unknown`), and the only pure gate (`isTombstone`) was not consulted for the death mark.

The verdict vocabulary in `.kiro/steering/product.md` is `alive`, `dormant`, `dying`, `dead`. A death mark means *this package has died*. `dead` and `dying` carry that meaning; `alive` plainly does not. `dormant` means "not updated in over three years" — inactive, but not confirmed dead and not deprecated or archived — so it is NOT marked with a death cross either: the allowed set for the death mark is exactly `{ dead, dying }`, the same set `isTombstone` already recognises.

#### Glossary additions

- **Death mark**: the engraved death cross (`†`) together with the resolved version's death year shown on a tombstone's arch. It is a single visual encoding carrying one datum (the package is dead/dying, and when).
- **Allowed set**: the verdicts for which a death mark is truthful — exactly `dead` and `dying`.
- **Living treatment**: the distinct, non-funereal styling an `alive` stone receives instead of a death mark, drawn from the existing night-graveyard palette (`docs/banner.svg`) without restructuring the layout.

#### Acceptance criteria

1. THE SYSTEM SHALL produce a death mark (the cross and the year) for a tombstone IF AND ONLY IF the dependency's verdict is in the allowed set `{ dead, dying }`, and SHALL NEVER produce a death mark for an `alive` verdict, for any value of the dependency facts.
2. THE SYSTEM SHALL NOT produce a death mark for a `dormant` verdict, because a dormant package is inactive but not confirmed dead.
3. WHEN a verdict is in the allowed set but the resolved version's death year is unknown THE SYSTEM SHALL still produce a death mark bearing the cross and an explicit "year unknown", rather than inventing a year.
4. WHEN a dependency's verdict is `alive` THE SYSTEM SHALL show no cross and no death year on its stone, SHALL show its publish dates as the existing plain, labelled facts, and SHALL give the stone a visibly different, living treatment that fits the existing night-graveyard palette without restructuring the layout.
5. THE SYSTEM SHALL keep a risen stone's existing green glow and its link to the trial report unchanged.
6. THE SYSTEM SHALL keep the death-mark decision a pure function of the verdict and the facts, with no I/O and no clock read, so it can be property-tested: a death mark is produced exactly when the verdict is in the allowed set, and never for `alive`.
7. THE SYSTEM SHALL take a package's latest publish time (the date a tombstone shows as "Package last published" and the age the verdict engine uses) to be the newest per-version publish timestamp in the registry document's `time` map, and SHALL NEVER take it from `time.modified` or `time.created`, because npm bumps `time.modified` on metadata-only changes (deprecation edits, maintainer changes, registry backfills) that publish nothing; WHEN no per-version timestamp is parseable THE SYSTEM SHALL report the registry facts as unknown rather than fall back to `time.modified`. The decision is a pure function of the registry document, with no I/O and no clock read.

### Requirement 13: An exorcism is justified only by an applicable advisory

**User story:** As a maintainer, I want a declared divergence from the corpse to be allowed only where an advisory actually forces it, so that a risen package never silently carries an unrelated upstream behaviour change dressed up as a security fix.

This requirement answers a third real defect in `crypt/querystringify@0.0.4`. The risen package correctly ported the prototype-pollution fix for `GHSA-hxcm-v35h-mg2x`, but it *also* carried over an unrelated upstream behaviour change bundled into the same release: `parse('a=b+c')` now decodes `'+'` to a space (`{ a: 'b c' }`) where the corpse produced `{ a: 'b+c' }`. The necromancer declared this as part of one broad exorcism whose predicate was circular — "the inputs on which corpse and risen differ" — so it matched the `'+'`-to-space inputs too, and the trial accepted them as exorcised. That is drift: a risen package must behave like the corpse **except** where an advisory forces a difference. The cause is structural: the trial treated *any* exorcism-predicate match as a justified difference, and never checked that the corpse was actually vulnerable on that input, so an exorcism could legalise a change unrelated to any advisory.

A divergence from the corpse is justified **only** on inputs where the carried advisory makes the corpse vulnerable. "Vulnerable" is measured from behaviour the trial already has: the advisory's attack witnesses (inputs on which the corpse and the upstream fixed version differ for a security-relevant reason) and the per-input evidence that the corpse's own outcome exhibits the advisory's vulnerability class. A divergence on an input the advisory does not touch is a possession, whatever the necromancer declared, and makes the record unpublishable.

#### Glossary additions

- **Advisory-vulnerable input**: an input on which the corpse's observable behaviour exhibits the advisory's vulnerability class — for the prototype-pollution / built-in-override class, the corpse's returned object carries an own property whose name is security-relevant (an `Object.prototype` member, `__proto__`, `constructor`, or `prototype`) or its prototype has been polluted. This is the behavioural witness that the corpse is attackable there.
- **Justified exorcism**: a divergence between corpse and risen that a declared exorcism's predicate matches **and** on whose input the corpse is advisory-vulnerable. Only a justified exorcism is `exorcised`.
- **Drift**: a divergence between corpse and risen that no justified exorcism covers — including one a declared exorcism's predicate matches on an input where the corpse is **not** advisory-vulnerable. Drift is a possession.
- **Repair round**: one bounded re-run of the necromancer, given the drift counterexamples the trial found, with the instruction to restore corpse behaviour on those inputs while keeping the security fix.

#### Acceptance criteria

1. THE SYSTEM SHALL classify a corpse-vs-risen divergence as `exorcised` IF AND ONLY IF a declared exorcism's predicate matches the input AND the corpse is advisory-vulnerable on that input; otherwise THE SYSTEM SHALL classify the divergence as a possession, whatever the necromancer declared.
2. THE SYSTEM SHALL decide "advisory-vulnerable on this input" from behaviour the trial measures — the advisory's attack witnesses or the corpse's own observable outcome exhibiting the advisory's vulnerability class — and SHALL NOT accept the necromancer's declaration as evidence of vulnerability.
3. WHEN a declared exorcism's predicate matches an input on which the corpse is not advisory-vulnerable THE SYSTEM SHALL record that input as a possession (drift), and the resurrection SHALL NOT be publishable.
4. WHEN the trial finds one or more drift possessions THE SYSTEM SHALL feed the counterexamples back to the necromancer for a bounded number of repair rounds, instructing it to restore corpse behaviour on those inputs while keeping the security fix, and SHALL reuse the existing stage-retry mechanism where one exists rather than adding a parallel one.
5. WHEN the bounded repair rounds are exhausted without eliminating the drift THE SYSTEM SHALL record the resurrection truthfully as possessed (not publishable) rather than relabelling the drift as an exorcism.
6. THE SYSTEM SHALL instruct the necromancer, in its agent prompt, to port the minimal security fix only and never to import unrelated upstream behaviour changes, features, or refactors, even when they are bundled into the same upstream release that carries the fix.
7. THE SYSTEM SHALL keep the exorcism-justification decision a pure function of plain data (whether the exorcism predicate matched and whether the corpse is advisory-vulnerable on the input), with no I/O and no clock read, so it can be property-tested: a divergence is `exorcised` iff it is both predicate-matched and advisory-vulnerable, and a possession otherwise.

### Requirement 14: A striking graveyard interface with truthful motion

**User story:** As a visitor, I want the graveyard, its tombstones, and the trial report to look premium and move with purpose, so that the night-graveyard theme reinforces the data instead of being flat cards — while every animated or styled element still carries a true datum and stays fully accessible.

This requirement extends Requirement 9 (a real graveyard scene) and Requirement 12 (truthful death marks) into a cohesive, motion-rich redesign of the whole web interface: the landing hero, the live scan progress, the tombstone cards, a verdict-count summary strip, and the trial report. It is a presentation-layer requirement only: it SHALL NOT change the verdict engine, the scan API, the trial, the crypt records, or any datum they produce. Community components are installed through the shadcn CLI from their authors' public registries; the `motion` package provides animation. No decorative counter, fake number, or invented datum is permitted — the `.kiro/steering/product.md` theme rule (every visual encoding carries a true data point) governs the entire redesign.

#### Glossary additions

- **Design token**: a named colour, radius, shadow, or font declared once in `globals.css` (from the `docs/banner.svg` palette) and reused, so the interface is one coherent dark theme.
- **Number ticker**: an animated transition of a displayed integer from 0 (or a previous value) to a real count the data already contains; the final value is always the true datum, never inflated for effect.
- **Community component**: a React component installed through the shadcn CLI from a public registry (21st.dev, or its original author's registry such as Magic UI or Aceternity UI when 21st.dev blocks automated clients), recorded in the design note with its author and exact install URL.

#### Acceptance criteria

1. THE SYSTEM SHALL present the landing hero full-bleed and at least ~85vh tall on first load, with no outer border, the night sky, drifting fog, a faint moonlight spotlight, and subtle particles/embers filling the whole viewport width, a silhouette graveyard horizon (hills, tombstone and dead-tree shapes, and a moon with a soft glow) along the bottom with slow parallax fog layers, the title "REVENANT" very large (clamped to roughly 5–9rem) revealed letter by letter with a faint glow, the tagline "Your `package.json` is haunted." large beneath it revealed by an animated text effect, and a scan input presented as a wide glass card (backdrop blur, an animated border beam while idle, a pulsing primary button) with a clear primary action and example chips (paste `package.json`, paste a GitHub URL, or try `request`). WHEN a scan starts THE SYSTEM SHALL shrink the hero smoothly to a compact header and scroll the page to the graveyard so results are in view.
2. WHILE a scan's NDJSON plots stream in THE SYSTEM SHALL animate each tombstone rising from below the ground line with a staggered spring entrance and SHALL show a live count of scanned, dead, dying, dormant, and alive dependencies using number tickers whose final values equal the true counts of the plots received; the counts SHALL appear once only (in the stat cards), never duplicated by a second inline counter row.
3. THE SYSTEM SHALL give each tombstone card depth — a clearly visible pointer-following spotlight/glare and a gentle transform-only 3D tilt on hover — a green border beam plus a slow breathing green glow and a few subtle rising spirit wisps (transform/opacity only) on a risen stone, a restrained red/ember aura only on a dead stone, an intentional full-width base plinth and a grass/earth ground strip under the row so stones do not float (no stray dark corner squares), and an expandable detail state, opened by click or Enter, that animates open to reveal the verdict evidence; and the card grid SHALL animate its layout when the plots are filtered or sorted by verdict.
4. THE SYSTEM SHALL present, above the graveyard, a summary strip of animated stat cards (bento layout) as the single source of the verdict counts, each card carrying its verdict colour, an inline-SVG icon (skull, hourglass, moon, leaf, or similar), a big number ticker, and a proportional bar showing that verdict's share of the scanned total, plus a Worst-advisories card whose severity-coloured entries scroll to and highlight the matching stone when selected — each figure being a true count drawn from the scan, never a decorative or invented number.
5. THE SYSTEM SHALL present the trial report with the same sky/fog header (the package name large, a verdict seal — RISEN / POSSESSED / UNPUBLISHABLE / FAILED exactly as the record's status truly says — that stamps in), wide animated stat cards with number tickers and icons for functions verified, inputs run, possessions, exorcisms, and advisories, a corpse-vs-risen comparison as two facing cards with an animated connector carrying the true agreement count from the record, advisory entries as status-coloured cards, per-function coverage as cards each with a filled bar of the parameters exercised (true numbers only), and a clear link back to the graveyard — while keeping the existing honesty rules (partial coverage is never shown as full equivalence; open advisories and oracle dispositions are shown as text).
6. THE SYSTEM SHALL define consistent design tokens in `globals.css` (colours from the `docs/banner.svg` palette, radii, shadows) and load exactly one display font and one mono font through `next/font`, SHALL set a base body text size of 15–16px with fact rows at least 13px, SHALL lay the interface out in a fluid container (about `max-w-7xl`, with wider padding on large screens) rather than a single narrow centred column, and the interface SHALL be dark-only.
7. WHEN a visitor prefers reduced motion THE SYSTEM SHALL present every view with no movement and with all content fully visible (no entrance that leaves content hidden, no ticker that hides a figure, no breathing glow or wisp or letter-reveal that starts hidden), honouring `prefers-reduced-motion` as in `revenant-core` Requirement 4.5.
8. THE SYSTEM SHALL keep every interactive element reachable and operable by keyboard with a visible focus indicator, SHALL keep text contrast at least WCAG AA on the dark theme, and SHALL never convey meaning by colour alone — every verdict, advisory, and status retains its text equivalent (Requirement 9.2, `revenant-core` 4.3).
9. THE SYSTEM SHALL animate only `transform` and `opacity` for motion, SHALL pause any canvas or particle effect while it is off screen, and SHALL stay smooth with at least 60 tombstones rendered at once, introducing no layout thrash.
10. THE SYSTEM SHALL lay out the hero, graveyard, tombstones, and trial report without horizontal overflow and without text escaping its card at viewport widths of 375 px, 768 px, 1440 px, and 2100 px, and SHALL render a tombstone grid that grows from 1 to 2 to 3 to 4 to 5 columns as width increases.
11. THE SYSTEM SHALL keep the death-mark rule (Requirement 12) and both distinctly labelled publish dates (`revenant-core` Requirement 4.2) exactly as they are, and SHALL add no runtime dependency that is not actually used.
12. THE SYSTEM SHALL keep any new presentation logic (for example mapping verdict counts to summary figures, or choosing the worst advisories) a pure function in `src/lib/presentation.ts` with tests, reading no clock and doing no I/O, so the redesign adds no untested impure branching.
13. THE SYSTEM SHALL present a slim site header on every page (the REVENANT wordmark, a link to the GitHub repository, and a link to `docs/KIRO_USAGE.md`) and a footer stating the public data sources the verdicts rest on (npm registry and downloads API, deps.dev, OSV.dev), with every link keyboard operable and a visible focus ring.

### Requirement 15: Record a truthful run log and replay it as evidence

**User story:** As a visitor to the deployed site (where a resurrection cannot run live, because it needs `kiro-cli` locally), I want to watch a faithful replay of a real resurrection and read the trial as evidence, so that I can see Revenant actually raise a dead package and prove the risen one behaves like the corpse — not merely a graveyard of dead dependencies.

This requirement extends Requirement 8 (resurrection evidence) and Requirement 14 (the interface) without changing the verdict engine, the trial, the license gate, or any datum they produce. Every number, input, output, and code line any ritual view shows comes from `record.json`, `ritual.json`, or files committed under `crypt/`. No value is invented, and the replay never implies it is running live.

#### Glossary additions

- **Ritual log** (`ritual.json`): an ordered list of typed events with real timestamps (milliseconds since the run started), written next to a crypt record by the worker *as the run happens*, never reconstructed afterwards.
- **Ritual event**: one typed entry in the ritual log — a stage boundary, a coroner surface or reconciliation step, a necromancer round, a sampled trial input, a possession, an advisory attack, an exorcism, or the final summary.
- **Sampled trial progress**: a bounded subset of the real trial inputs per function (the first N inputs plus every Kth after) recorded with the actual input and both outcomes, so the log stays within a size cap while the final totals remain the true totals of the whole run.
- **The ritual** (route `/ritual/<name>/<version>`): a full-screen staged replay driven only by a ritual log.

#### Acceptance criteria

1. WHEN the worker runs a resurrection THE SYSTEM SHALL write a ritual log to `crypt/<name>@<version>/ritual.json` as an ordered list of typed events, each carrying a time in milliseconds since the run started, produced while the run happens and never reconstructed from the finished record.
2. THE SYSTEM SHALL record, as ritual events: each stage started and finished (exhume, autopsy, modernize, trial, rise) with its duration; the coroner surface found (function names and parameter specs) and each reconciliation round with what the ground-truth probe corrected; each necromancer round; per-function sampled trial progress (the first 12 inputs per function plus every 25th thereafter, each with the actual input, the corpse outcome, the risen outcome, and whether they agree); every possession found in any round including ones later repaired, with its counterexample and which repair round fixed it; every advisory with its attack witnesses and the corpse, upstream, and risen results; every exorcism with its justification; and a final event with the status, seed, `kiro-cli` version, and the true totals.
3. WHEN recording sampled trial progress THE SYSTEM SHALL cap the ritual log at a sensible size (about 300 KB) by sampling rather than recording every input, SHALL record that sampling happened, and SHALL record the true totals of the whole run (not the counts derivable from the sample).
4. THE SYSTEM SHALL define the ritual event types with a declared schema and a pure reader/validator, such that for any valid event list the validator accepts it, the events are in non-decreasing time order, every `finished` event has a matching earlier `started` event, and the totals in the final event equal the counts derivable from the full run (not from the sample).
5. WHEN a `ritual.json` is malformed, missing, or absent THE SYSTEM SHALL degrade to "no replay available" and SHALL NOT crash the page that would show it.
6. THE SYSTEM SHALL store, for evidence, the risen entry source path and — only when the license gate permits redistribution, reusing the existing gate — the corpse's original source under `crypt/<name>@<version>/corpse/`, so the UI can show a real corpse-vs-risen source diff.
7. THE SYSTEM SHALL present a ritual replay at `/ritual/<name>/<version>`, driven only by the ritual log, in the night-graveyard design language, labelled at all times as a replay of a real run with its date, seed, and `kiro-cli` version, never implying it runs live; WHEN no ritual log exists for a package THE SYSTEM SHALL show "no replay available" instead of inventing one.
8. THE SYSTEM SHALL play the replay as five acts with a progress rail — Exhume, Autopsy, Modernize, Trial, Rise — where the Trial act streams the sampled real inputs through facing CORPSE and RISEN columns with an agreement mark, ticks counters to the true totals, stops on a possession to show its counterexample and the repair round that fixed it, and shows each advisory as an attack with the corpse, upstream, and risen results; and WHEN the log records no possession THE SYSTEM SHALL show none and invent no drama.
9. THE SYSTEM SHALL make the replay play/pause, step, change speed (1x/2x/4x), skip to an act, and restart, fully keyboard operable with a visible focus indicator and a "skip animation — show everything" control; and WHEN the visitor prefers reduced motion THE SYSTEM SHALL auto-play no motion and render all acts as a readable static timeline.
10. THE SYSTEM SHALL compress the replay timing proportionally from the real durations and SHALL show the real duration of each act as text.
11. THE SYSTEM SHALL add to the trial report, when a ritual log exists, a primary action to watch the ritual, the real corpse-vs-risen source diff (collapsible, syntax-coloured with plain CSS and no new heavy dependency), for each advisory the actual attack input and the corpse/upstream/risen outcomes, a table of the sampled real inputs with both outputs, every possession ever found in the run with how it was resolved, and every exorcism with its advisory justification — each claim traceable to a value in `record.json` or `ritual.json`.
12. THE SYSTEM SHALL leave no dead ends: a risen graveyard stone's primary action SHALL become "Watch the ritual" (with the trial report secondary); a dead or dying stone that is not in the crypt SHALL show, instead of a dead-end resurrect button, the exact local command `npm run resurrect -- <name>@<version>` with a copy control and one sentence that resurrections run locally with Kiro CLI; and the app SHALL state that a package cannot be put on trial only when it actually knows this, never guessing.
13. THE SYSTEM SHALL present a `/crypt` page listing every risen package from `crypt/` with its status, functions verified, inputs run, advisories fixed, and links to its ritual and trial report, linked from the site header; and the home hero SHALL gain a secondary action "Watch a resurrection" leading to the `querystringify` ritual.
14. WHEN a scanned manifest contains a package present in the crypt THE SYSTEM SHALL show the `package.json` `overrides` snippet that swaps it for the risen build ONLY IF `record.risen.publishedAs` is set, and SHALL otherwise state that the risen build is not published yet; the snippet SHALL be produced by a pure helper with tests.
15. THE SYSTEM SHALL animate only `transform` and `opacity`, keep text contrast at least WCAG AA, and lay out the ritual, crypt, and trial-report views without horizontal overflow at viewport widths of 375, 768, 1440, and 2100 px; and the crypt and ritual pages SHALL prerender at build time from the committed files so they serve on Vercel without a live resurrection.

### Requirement 16: Publish only an already-verified risen build, from a staged copy, under a scope

**User story:** As the operator, I want a dedicated, safe command that publishes the exact risen build already committed to the crypt — never a fresh non-deterministic re-run, never over the original package's unscoped name — so that the only thing I can publish is a build whose equivalence the trial already proved.

This requirement answers a real defect in `src/worker/rise.ts`. `publishRisen` ran `npm publish --access public` inside `crypt/<name>@<version>/risen`, whose `package.json` still carries the **original unscoped name** (for example `querystringify`); that would attempt to publish over someone else's package, fail, and still compute a scoped name it never published. Publishing was also reachable only by re-running a whole resurrection with `--publish`, which produces a new, non-deterministic result rather than publishing the verified build already in the crypt. The cause is structural: publish was a side effect of the resurrection worker, operating on the unstaged risen directory with the wrong name.

A publish is a hard-to-reverse action. It is therefore gated by pure, tested decisions; it defaults to a dry run; it refuses unless a scope is supplied; it stages a copy so the committed crypt is never mutated; and it smoke-tests the staged tarball before any real publish.

#### Glossary additions

- **Scope**: the npm scope the risen build is published under, taken from `--scope` or the `NPM_SCOPE` environment variable (for example `@abhimanyurb`). Without a scope the command refuses.
- **Scoped name**: `<scope>/<basename>`, where `<basename>` is the corpse name with any existing scope stripped. The published name is always scoped, never the corpse's own unscoped name.
- **Staging directory**: a temporary copy of the committed `risen/` tree under `.morgue/`, where the published `package.json` and `README.md` are written. The committed `crypt/<name>@<version>/risen` is never modified.
- **Dry run**: the default mode. Every gate, the staging, `npm pack --dry-run`, and the smoke test run, and the command prints exactly what would be published, but no `npm publish` is performed.
- **Execute**: the `--execute` flag. Only then is `npm publish --access public` run, and only after every gate and the smoke test pass.
- **Smoke test**: install the staged tarball into a temp project, require it under the scoped name, call each exported function from the record's surface once with a sampled input from `ritual.json`, and compare the result against the recorded risen outcome.

#### Acceptance criteria

1. THE SYSTEM SHALL provide a command `npm run publish-risen -- <name>@<version> [--scope @x] [--execute]` whose logic lives in `src/worker/publish.ts` and is bundled and run by a script in `scripts/` exactly as `resurrect` is, adding no new runtime dependency.
2. THE SYSTEM SHALL take the scope from `--scope` or `NPM_SCOPE` and SHALL refuse, with a clear reason, when neither supplies one; the published name SHALL be `<scope>/<basename>` and SHALL NEVER be the corpse's own unscoped name.
3. THE SYSTEM SHALL default to a dry run that performs every gate, the staging, `npm pack --dry-run`, and the smoke test and prints exactly what would be published, and SHALL perform the real `npm publish --access public` ONLY WHEN `--execute` is passed.
4. THE SYSTEM SHALL refuse to publish, naming the failed gate, unless ALL of the following hold, each decided by a pure function with tests: the crypt record exists and its status is `risen`; `publishDecision` (Requirement 8, Property 13) allows it (zero possessions, no open or unverified advisory, no unpublishable flag); the license gate (`src/lib/license.ts`) permits redistribution AND a `LICENSE` file is present in the risen directory; `ritual.json` exists and its totals match the record's trial totals; `record.risen.publishedAs` is still `null` (never publish twice); and the scoped name at the corpse version is not already present on the registry (`npm view`).
5. THE SYSTEM SHALL never modify `crypt/<name>@<version>/risen`; it SHALL copy that tree to a staging directory under `.morgue/` and there write a published `package.json` with: name `<scope>/<basename>`; the same version as the corpse; the original author, license, keywords, and description preserved; `repository` pointing to this repository (read from the root `package.json` or the git remote) with `directory` set to `crypt/<name>@<version>/risen`; `publishConfig: { access: "public" }`; a `files` field set to the computed shipped file set of Requirement 16.7 (the entry's local require/import closure, matching `.d.ts` files, and the fixed metadata set — never the whole risen tree, never `test/`); and a `revenant` field recording the corpse name and version, seed, `kiro-cli` version, inputs run, functions verified, advisories fixed, and the trial-report URL.
6. THE SYSTEM SHALL write a `README.md` into the staging directory stating that this is a Revenant resurrection of `<name>@<version>` not affiliated with the original authors, crediting the original author and license, stating exactly what was proven and its limits (inputs run, functions covered, advisories fixed and how checked), listing the declared exorcisms, showing how to use it via a `package.json` overrides snippet (`"<name>": "npm:<scope>/<basename>@<version>"`), and linking to the ritual and trial pages; the original `LICENSE` SHALL be kept unchanged.
7. THE SYSTEM SHALL compute the shipped file set from the risen build with a pure function (tested) and refuse if `npm pack --dry-run` in the staging directory would ship anything outside it. The shipped file set is the union of: (a) the package entry resolved from the risen `package.json` `main` (defaulting to `index.js`) plus the transitive closure of its RELATIVE local `require`/`import` specifiers that resolve to a `.js`, `.cjs`, `.mjs`, or `.json` file inside the risen directory — the closure NEVER follows a path that escapes the risen directory, and NEVER includes `node_modules`, test files, or dotfiles; (b) for each shipped module, the sibling `.d.ts` file of the same base name when present; and (c) the fixed metadata set `{ package.json, README.md, LICENSE, RESURRECTION.md, advisories.json, exorcisms.json }`. Anything else in the risen directory (for example a `test/` tree) is excluded, and the pack check SHALL still refuse unexpected files. The earlier fixed allowlist `{ index.js, index.d.ts, package.json, README.md, LICENSE, RESURRECTION.md, advisories.json, exorcisms.json }` was a spec mistake: it excluded the risen entry's local dependencies (for example `decode.js`/`encode.js` required by `index.js`), which produced a broken tarball that the smoke test correctly refused. The staged manifest `files` field SHALL be this computed set, and the pack-allowlist decision SHALL be a pure function with tests.
8. THE SYSTEM SHALL, before any publish, `npm pack` the staging directory, install the tarball into a temp project, require it under the scoped name, and call each exported function from the record's surface once with a sampled input drawn from `ritual.json`, comparing the result with the recorded risen outcome by the trial's own `outcomesAgree`, and SHALL refuse on any mismatch; the outcome comparison SHALL be a pure function with tests.
9. WHEN and ONLY WHEN an `--execute` publish succeeds THE SYSTEM SHALL have the worker (never a human) set `crypt/<name>@<version>/record.json` `risen.publishedAs` to `<scope>/<basename>@<version>` and append a `published` ritual event (carrying a timestamp and the registry URL) to `ritual.json`, extending the ritual schema and its tests to admit that event type; on a dry run THE SYSTEM SHALL write nothing under `crypt/`.
10. THE SYSTEM SHALL route the existing in-run `--publish` flag of `rise.ts` through this same publish module so there is a single publish code path, or remove the flag if that is simpler; NO code path SHALL run `npm publish` in the unstaged risen directory.
11. THE SYSTEM SHALL show, wherever `record.risen.publishedAs` is set — the stone, the ritual Rise act, the trial report, and `/crypt` — the published name with an npm link and the overrides snippet, reusing the existing pure `overridesSnippet` helper, which SHALL emit `"<name>": "npm:<scope>/<basename>@<version>"`.
12. THE SYSTEM SHALL keep the publish decision a pure function of plain data (Property 22): the decision is `allowed` if and only if every gate in 16.4 holds, and a record with any possession, any open or unverified advisory, a non-permissive license, or an existing `publishedAs` is never `allowed`; the tests SHALL use a fake spawner and SHALL never reach the registry for a publish.
13. WHEN `--execute` is passed and every gate and the smoke test pass THE SYSTEM SHALL run the real `npm publish --access public` with the child process attached to the user's terminal (stdin, stdout, and stderr inherited) so that npm can display and read its interactive authentication prompt (for example two-factor web auth, which fails with `EOTP` when npm cannot reach a TTY); this terminal attachment SHALL apply ONLY to the real `npm publish` call and to no other spawned process (the registry check, both `npm pack` runs, the install, and the smoke runner stay piped and captured), and SHALL NEVER affect the dry-run path, the smoke test, or the trial. WHEN npm publish fails AND no terminal is attached THE SYSTEM SHALL print a one-line hint telling the user to rerun the command in an interactive terminal so npm can prompt for authentication.

### Requirement 17: Bound the modernize run and kill the whole kiro-cli process tree on timeout

**User story:** As the operator, I want a timed-out modernize run to stop spending credits the instant its budget expires, and I want the necromancer to leave the equivalence judgement to the trial, so that a resurrection cannot burn money on a runaway agent or on work the trial already does.

This requirement answers two real defects observed on the `minimist@0.0.8` and `deep-extend@0.4.2` runs, both of which failed with `stage modernize failed: kiro-cli timed out after 1200000ms`. First, the necromancer spent most of its budget writing and running its own large differential fuzzers (hundreds of thousands of generated inputs) — work the worker's trial already performs as the sole equivalence judge, so the agent was duplicating the judge and exhausting its time on it. Second, when the budget expired the spawner sent `SIGKILL` to the direct child only; `kiro-cli` had itself spawned descendants (model and tool subprocesses), and because the child was not the leader of its own process group the signal never reached them. Those orphaned descendants kept running for over two hours, spending credits long after the stage had failed. The cause is structural: a tree of untrusted processes was killed at its root only, and the agent was given no budget discipline or scope limit.

The fix is twofold: spawn every captured (non-interactive) child as the leader of its own process group and, on timeout, signal the whole group so no descendant survives; and constrain the necromancer with an explicit time budget and a sanity-check-only scope, leaving every large differential run to the trial.

#### Glossary additions

- **Process group**: the group a spawned child leads when it is started detached, so a single signal to the negated group id reaches the child and all of its descendants together.
- **Group kill**: on a timeout, signalling the child's whole process group (not only the direct child) so `kiro-cli` and every subprocess it spawned stop at once.
- **Sanity check**: the small verification the necromancer may run itself — a handful of representative calls and the corpse's own test suite — as distinct from a large differential fuzzer or equivalence harness, which is the trial's job and the trial's alone.

#### Acceptance criteria

1. WHEN the spawner starts a child whose output it captures (the piped, non-interactive path used for every `kiro-cli` stage) THE SYSTEM SHALL start that child as the leader of its own process group.
2. WHEN a captured child exceeds its `timeoutMs` THE SYSTEM SHALL kill the child's whole process group with `SIGKILL`, so that every descendant the child spawned (for example `kiro-cli`'s model and tool subprocesses) is terminated and no orphan survives the timeout, and SHALL mark the result `timedOut`.
3. THE SYSTEM SHALL preserve the existing interactive `inheritStdio` path used only by the real `npm publish` (Requirement 16.13) unchanged: that path keeps attaching the child to the user's terminal and SHALL NOT be altered by the process-group handling, so authentication prompts still work.
4. WHEN the group kill cannot be delivered (for example the group has already exited) THE SYSTEM SHALL fall back to killing the direct child and SHALL NOT throw, so the spawner still resolves with the outcome rather than rejecting.
5. THE SYSTEM SHALL raise the default modernize time budget to 30 minutes, and SHALL provide a `--modernize-timeout-min N` option to the resurrect command that overrides it, validated as a positive, finite number of minutes (a missing, non-numeric, zero, or negative value is rejected before the pipeline runs), and threaded through to the modernize stage.
6. THE SYSTEM SHALL instruct the necromancer, in its agent definition, to work within a stated time budget and to perform only a small sanity check — a handful of representative calls and the corpse's own test suite — and SHALL instruct it NOT to write or run large differential fuzzers or equivalence harnesses, because the worker's trial is the sole equivalence judge.
7. THE SYSTEM SHALL keep every existing necromancer rule intact — the minimal-fix rule, the exorcism rules, the advisory-accounting rules, the preserve-license rule, and the do-not-publish/do-not-push rules — adding only the time-budget and sanity-check-scope guidance; and SHALL NOT weaken the trial, the license gate, the upstream oracle, or any existing test.

### Requirement 18: Observe side effects on built-in prototypes as part of every outcome

**User story:** As a maintainer, I want the trial to see what a call does to shared built-in prototypes, not only what it returns or throws, so that a prototype-pollution fix is judged on the attack it actually changes instead of being declared to change nothing.

This requirement answers a third real defect, found on the `minimist@0.0.8` and `deep-extend@0.4.2` resurrections (both prototype-pollution advisories). The necromancer's fix was correct — by hand, the corpse `minimist(['--__proto__.polluted=yes'])` leaves `({}).polluted === 'yes'` while the risen version leaves it `undefined`, and likewise `deep-extend({}, JSON.parse('{"__proto__":{"polluted":1}}'))` pollutes `Object.prototype` on the corpse but not on the risen package — yet the trial marked both resurrections `possessed` with the witness failure "corpse and risen agree on the witness: the claimed fix changes nothing observable", and the attack-input search found zero attack inputs. The cause is structural: the trial observes only the return value or the thrown error of a call. Prototype pollution is a side effect on shared built-in prototypes, so an outcome that records only the return value is blind to it; corpse and risen look identical because their return values are identical, while the one thing that differs — the mutation of `Object.prototype` — is never captured. This is the same vulnerability class Requirement 11 and Requirement 13 already reason about (`securityPropertyNames`, `corpseVulnerable`); the trial must be able to *observe* it, not only classify it once observed.

The fix is to make the observed outcome of every call include its side effects on the built-in prototypes, captured by a before/after snapshot in the child process, recorded deterministically, and restored after each call so one input cannot contaminate the next. Side effects then become part of outcome equality everywhere the trial compares outcomes, so a difference in side effects with identical return values is a real difference.

#### Glossary additions

- **Built-in prototype**: one of `Object.prototype`, `Array.prototype`, `Function.prototype`, `String.prototype`, and the `Object` constructor itself — the shared objects a prototype-pollution or built-in-override attack mutates.
- **Prototype snapshot**: the own-property descriptors of each built-in prototype captured immediately before a call and again immediately after it, used to compute what the call added, removed, or changed.
- **Side effect**: one recorded change a call made to a built-in prototype: the prototype's name, the property key, whether the key was `added`, `removed`, or `changed`, and (for `added`/`changed`) the new value serialised the same way return values are. The side effects of one outcome are a list sorted by (prototype, key) so two runs of the same call produce byte-identical records.

#### Acceptance criteria

1. WHEN the trial child process calls an exported function THE SYSTEM SHALL capture a prototype snapshot of each built-in prototype (`Object.prototype`, `Array.prototype`, `Function.prototype`, `String.prototype`, and the `Object` constructor) immediately before the call and immediately after it, and SHALL include in the call's outcome the list of side effects computed by comparing the two snapshots.
2. WHEN a call adds, removes, or changes an own property of a built-in prototype THE SYSTEM SHALL record one side effect naming the prototype, the key, the kind of change (`added`, `removed`, `changed`), and — for `added` and `changed` — the new value serialised the same way a returned value is serialised; and SHALL record the side effects in a deterministic order (sorted by prototype then key) so the same call produces the same record on every run.
3. WHEN a call makes no change to any built-in prototype THE SYSTEM SHALL record an empty side-effect list, which is equal to the absence of side effects, so a pure call's outcome is unchanged in meaning from before this requirement.
4. WHEN a call has returned or thrown THE SYSTEM SHALL restore every built-in prototype to its before-call snapshot (re-adding removed keys, removing added keys, restoring changed descriptors) before the next call runs, so one input's pollution cannot contaminate a later input in the same child process.
5. THE SYSTEM SHALL treat two outcomes as agreeing only when their return values or thrown error classes agree AND their side effects are equal; a difference in side effects with otherwise-identical return values is a real difference, so outcome equality rejects it.
6. THE SYSTEM SHALL use this one notion of outcome equality (side effects included) everywhere outcomes are compared: possession detection, the corpse-vs-corpse self-agreement check, the exorcism-justification decision (`corpseVulnerable`), witness validation, the attack-input search against the upstream oracle, and `classifyDivergence`/`classify`; no comparison path may ignore side effects.
7. WHEN the trial sends a generated input containing an own `__proto__` key into a child process THE SYSTEM SHALL transfer that input unchanged, so that a key named `__proto__` reaches the exported function as an own property rather than being dropped or reinterpreted as the input's prototype in transit.
8. THE SYSTEM SHALL keep the side-effect snapshot, diff, and the outcome-equality decision pure functions of plain data (the before and after snapshots, and the two outcomes), with no I/O and no clock read, so they can be property-tested: capturing a snapshot, applying a set of changes, diffing, then restoring returns the prototype to its exact original own-property descriptors; and two outcomes agree under the extended equality exactly when their return/throw parts agree and their side-effect lists are equal.
9. WHEN the trial report or the ritual replay shows a call's outcome THE SYSTEM SHALL show its side effects in words where the outcome is shown (for example `pollutes Object.prototype.polluted`), reusing the existing report and ritual components, so a prototype-pollution difference is visible as text and not only as a count.
10. THE SYSTEM SHALL NOT weaken any existing trial check, gate, or test: the self-agreement, witness, oracle, advisory-accounting, exorcism-justification, and publish gates keep their meaning, now computed over outcomes that include side effects.

### Requirement 19: Re-run the trial on an existing corpse/risen pair without re-fetching or re-modernizing

**User story:** As the operator, I want to re-run only the trial, oracle, and accounting on a corpse/risen pair a previous run already produced, so that I can re-judge a resurrection under a strengthened trial (for example side-effect observation) without spending credits on fetch, autopsy, or the necromancer, and without hand-editing any record.

A strengthened trial is only useful if the resurrections already produced can be re-judged by it. The `minimist@0.0.8` and `deep-extend@0.4.2` runs each left a run directory with the exhumed corpse, the risen package, the autopsy, and a record; re-judging them should not re-download the tarball, re-run the coroner, or re-run the necromancer, all of which cost time or credits and could change the risen build non-deterministically. The retrial reuses the exact committed corpse/risen pair and re-runs only the parts that read them: the trial, the upstream-oracle check, and the advisory accounting, writing the crypt record and ritual log through the same worker path a normal run uses.

#### Glossary additions

- **Retrial**: a resurrect-command mode that skips fetch and the necromancer, reuses an existing run directory's `corpse/`, `risen/`, `autopsy.md`, and `record.json`, and re-runs trial, oracle, and accounting, writing the record and ritual through the normal worker path.
- **Run directory**: a directory from a previous resurrection holding `corpse/`, `risen/`, `autopsy.md`, and `record.json` (the layout the crypt record copies and the scratch directory holds).

#### Acceptance criteria

1. THE SYSTEM SHALL provide a `--retrial` option to the resurrect command, used as `npm run resurrect -- <name>@<version> --retrial [--seed N] --from <dir>`, where `<dir>` is an existing run directory.
2. WHEN `--retrial` is passed THE SYSTEM SHALL require `--from <dir>` and SHALL use the corpse version from `<dir>/record.json`'s corpse rather than resolving a version from the registry, so no tarball is fetched.
3. WHEN `--retrial` is passed THE SYSTEM SHALL skip the exhume stage and the modernize (necromancer) stage entirely, and SHALL run autopsy agent work only when the artefacts it would produce (a usable `surface.json` and `autopsy.md`) are not already present in `<dir>`.
4. WHEN `--retrial` is passed THE SYSTEM SHALL re-run the trial, the upstream-oracle check, and the advisory accounting on `<dir>/corpse` and `<dir>/risen`, and SHALL write the crypt record and ritual log through the same worker path a normal run uses, so a retrial record is indistinguishable in shape from a normal run's record.
5. WHEN `--retrial` is passed AND any artefact it needs is missing (`<dir>` does not exist, or lacks `corpse/`, `risen/`, `record.json`, or a surface it cannot reconstruct) THE SYSTEM SHALL refuse with a message naming the missing artefact and SHALL make no network call, run no agent, and write no record.
6. WHEN `--retrial` is NOT passed THE SYSTEM SHALL run the pipeline exactly as before (fetch, autopsy, modernize, trial, oracle, accounting, rise), so the default behaviour is unchanged.
7. THE SYSTEM SHALL NOT, in retrial mode, run `npm publish`, open a pull request, or hand-edit any committed crypt record; the retrial writes its record only through the worker's `writeCryptRecord`/`writeRitualLog` path, exactly as a normal run does.
8. WHEN `--retrial` is passed AND `<dir>` holds the worker-written `advisories-input.json` THE SYSTEM SHALL use those advisory records, SHALL take the oracle version from the exhumed upstream package's own `package.json`, and SHALL take the corpse license from the corpse's own `package.json` through the normal license gate, so nothing in the record is invented.
9. WHEN `--retrial` is passed AND `<dir>` holds the ritual log of the run that produced the pair THE SYSTEM SHALL carry that log's events before its first trial stage forward unchanged and append the retrial's own events after them with non-decreasing times, so the replay still shows the real exhume, autopsy and necromancer steps.

### Requirement 20: Repair rejected witnesses instead of ending possessed

**User story:** As the operator, I want a resurrection whose security fix is real but whose declared witnesses are wrong to be sent back to the necromancer, so that a mistake in the evidence does not waste a correct fix.

The `minimist@0.0.8` and `deep-extend@0.4.2` runs each produced a correct fix and were still recorded possessed: the necromancer declared witnesses as a bare argument (`["--__proto__.x=1"]` for a function that takes one array) or declared witnesses that change nothing observable. The trial was right to reject them. The repair loop, however, only fed back drift, so the run ended there.

#### Acceptance criteria

1. WHEN a trial round reports one or more rejected witnesses THE SYSTEM SHALL run a further necromancer round, within the existing bound on repair rounds, even when the round reports no possession.
2. WHEN a necromancer round is run to repair witnesses THE SYSTEM SHALL write every rejected witness, with its function, input and reason, to `witness-repair-input.json` in the working directory, and SHALL instruct the necromancer to correct or remove each one without weakening the fix or widening a predicate.
3. THE SYSTEM SHALL state in the necromancer's instructions that a witness is the complete argument list of one call, applied as `fn(...witness)`, and that the trial also compares side effects on built-in prototypes.
4. WHEN a round has no drift THE SYSTEM SHALL NOT leave a `repair-input.json` from an earlier round in the working directory, and likewise for `witness-repair-input.json` when a round has no rejected witness.
5. WHEN rejected witnesses remain after the last permitted round THE SYSTEM SHALL record the resurrection as possessed, exactly as before; a rejected witness is never dropped by the worker and the witness check is never relaxed.
