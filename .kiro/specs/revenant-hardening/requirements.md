# Requirements: Revenant hardening

## Introduction

The first real resurrection (`querystring@0.2.1`) verified only 2 of its 4 exported functions, and an earlier attempt verified zero. The cause is structural: the `coroner` agent decides the whole trial surface by reading code, and marks parameters `unknown` too readily, so exports that are in fact exercisable are dropped from the trial. Because Revenant's core promise is that *the risen package behaves like the corpse*, an unreliable trial surface undermines the product.

This spec hardens four areas without re-opening the `revenant-core` design where it already holds:

1. **Trial surface reliability.** The set of exports and each function's arity must be ground truth obtained by loading the corpse in a child process, not an LLM's reading. The coroner only annotates parameter kinds for exports that exist. Its surface file is schema-validated and reconciled against the ground-truth exports, with bounded retries. Parameter descriptions become richer (optional parameters, objects with known keys, small literal sets) so a single un-generatable optional argument no longer makes a whole function unverified. Purity is measured by running the corpse against itself first. Coverage is reported per function and per parameter, and partial coverage is never shown as full equivalence. Existing crypt records keep loading.
2. **Dependency freshness.** The scaffold pinned old versions (for example `next@15.0.3`) and `npm audit` reports vulnerabilities. Dependencies must be upgraded to current stable releases so `npm audit` reports no high or critical findings, with tests, typecheck, and the production build still passing.
3. **Evidence breadth.** One resurrection is not enough evidence. `querystring@0.2.1` is re-run after the fixes, plus two further real resurrections of packages the Revenant scan itself judges dead or dying, with permissive licenses and mostly pure functions; at least one should, where a suitable candidate exists, exercise a declared exorcism for a real advisory whose fix changes observable behaviour.
4. **Graveyard visuals.** Tombstones are plain dark cards. They must become real tombstone shapes in a cohesive night-graveyard scene consistent with `docs/banner.svg`, while every visual encoding still carries data and keeps a text equivalent, keyboard operation, reduced-motion support, and phone-width layout.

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
