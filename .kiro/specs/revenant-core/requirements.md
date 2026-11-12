# Requirements: Revenant core

## Introduction

Revenant scans an npm project for dead dependencies, shows them as a graveyard, resurrects a chosen dependency through a Kiro CLI headless pipeline, and verifies with property-based tests that the resurrected package behaves like the original.

## Glossary

- **Dependency facts**: the plain data Revenant collects about one package version (publish dates, deprecation flag, repository archived flag, advisories, license, weekly downloads).
- **Verdict**: one of `alive`, `dormant`, `dying`, `dead`.
- **Corpse**: the original package version. **Risen**: the modernized fork.
- **Trial**: the old-vs-new equivalence run. **Possession**: an unexplained difference. **Exorcism**: a declared, justified difference.
- **Crypt record**: the committed JSON result of one resurrection.

## Requirements

### Requirement 1: Accept a project to scan

**User story:** As a developer, I want to paste a GitHub repository URL or the contents of a `package.json`, so that I can scan a project without installing anything.

#### Acceptance criteria

1. WHEN a user submits text that parses as a `package.json` object THE SYSTEM SHALL extract every entry of `dependencies` and `devDependencies` as a name and version range.
2. WHEN a user submits a `https://github.com/<owner>/<repo>` URL THE SYSTEM SHALL fetch `package.json` from the root of that repository's default branch and treat it as in criterion 1.
3. WHEN the submitted input is neither valid `package.json` text nor a GitHub repository URL THE SYSTEM SHALL reject it with a message naming what was expected, and SHALL NOT call any external data source.
4. WHEN a manifest has no dependencies THE SYSTEM SHALL return an empty graveyard with an explanatory message rather than an error.
5. WHEN a dependency's version range is not a registry range (git URL, file path, workspace protocol) THE SYSTEM SHALL list it as skipped with the reason.
6. THE SYSTEM SHALL scan at most 200 dependencies per request and SHALL state when the limit truncated the scan.

### Requirement 2: Collect dependency facts from public sources

**User story:** As a developer, I want each dependency checked against public registries and advisory databases, so that verdicts rest on verifiable data.

#### Acceptance criteria

1. WHEN scanning a dependency THE SYSTEM SHALL resolve the newest published version satisfying its range and collect: publish time of that version, publish time of the package's most recent version, the `deprecated` message if any, the declared license, and the tarball URL.
2. WHEN scanning a dependency THE SYSTEM SHALL collect its weekly download count, its open advisories for the resolved version, and whether its source repository is archived.
3. WHEN a data source fails or times out THE SYSTEM SHALL record that fact as `unknown` and continue scanning the remaining dependencies.
4. THE SYSTEM SHALL apply a timeout to every external request.
5. WHEN the same package version is requested again within one hour THE SYSTEM SHALL reuse the earlier facts instead of calling the sources again.

### Requirement 3: Decide a verdict

**User story:** As a developer, I want a clear and explainable verdict per dependency, so that I know which ones need action and why.

#### Acceptance criteria

1. WHEN the resolved version carries a deprecation message OR the source repository is archived THE SYSTEM SHALL return the verdict `dead`.
2. WHEN a dependency is not `dead` AND the package's most recent publish is at least 730 days before the scan time AND it has at least one open advisory THE SYSTEM SHALL return the verdict `dying`.
3. WHEN a dependency is neither `dead` nor `dying` AND the package's most recent publish is at least 1095 days before the scan time THE SYSTEM SHALL return the verdict `dormant`.
4. WHEN none of criteria 1 to 3 apply THE SYSTEM SHALL return the verdict `alive`.
5. THE SYSTEM SHALL return, with every verdict, the list of reasons that produced it, each naming the fact and its source.
6. WHEN a fact needed by a criterion is `unknown` THE SYSTEM SHALL treat that criterion as not satisfied and SHALL include an "unknown" note in the reasons.
7. THE SYSTEM SHALL compute the verdict as a deterministic function of the dependency facts and the scan time only.
8. WHEN the scan time is not a valid instant THE SYSTEM SHALL treat the package age as `unknown`, SHALL satisfy no age-based criterion (so it never returns `dying` or `dormant` on that basis), and SHALL include an "unknown" note naming the invalid scan time; a `dead` verdict from criterion 1 is unaffected.

### Requirement 4: Show the graveyard

**User story:** As a developer, I want the scan shown as a graveyard, so that the state of my dependencies is readable at a glance.

#### Acceptance criteria

1. WHEN a scan completes THE SYSTEM SHALL display one plot per dependency, ordered `dead`, `dying`, `dormant`, `alive`, then by weekly downloads descending.
2. WHEN a dependency is `dead` or `dying` THE SYSTEM SHALL display a tombstone showing package name, resolved version, the resolved version's publish date labelled "This version published", the package's newest-version publish date labelled "Package last published", weekly downloads, number of open advisories, and the verdict reasons; the two publish dates SHALL be labelled distinctly so the resolved version is never implied to be as fresh as the newest release.
3. THE SYSTEM SHALL express every visual distinction between verdicts in text as well as in colour or imagery.
4. WHEN a scan is in progress THE SYSTEM SHALL show progress and SHALL render results incrementally as dependencies resolve.
5. THE SYSTEM SHALL be operable by keyboard alone and SHALL give every interactive element an accessible name.
6. WHEN a crypt record exists for a displayed dependency THE SYSTEM SHALL mark its tombstone as risen and link to the trial report.
7. THE SYSTEM SHALL provide a shareable URL that reproduces a scan of a public GitHub repository.

### Requirement 5: Gate resurrection on license

**User story:** As a maintainer, I want Revenant to refuse packages it has no right to fork, so that resurrections are lawful.

#### Acceptance criteria

1. WHEN a corpse's declared license is one of MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, or Unlicense THE SYSTEM SHALL allow resurrection.
2. WHEN a corpse's license is missing, unrecognized, or any other value THE SYSTEM SHALL refuse resurrection and state the license found.
3. WHEN resurrection is allowed THE SYSTEM SHALL preserve the original license file and copyright notices in the risen package.

### Requirement 6: Resurrect a dead dependency

**User story:** As a developer, I want a dead dependency modernized automatically, so that I am not stuck on abandoned code.

#### Acceptance criteria

1. WHEN resurrection starts THE SYSTEM SHALL exhume the corpse by downloading its registry tarball into a scratch directory and verifying the tarball integrity hash published by the registry.
2. WHEN the corpse is exhumed THE SYSTEM SHALL run the `coroner` agent through Kiro CLI headless mode to write an autopsy: the public API surface and EARS-style behaviour statements derived from the corpse's code, tests, and README.
3. WHEN the autopsy exists THE SYSTEM SHALL run the `necromancer` agent through Kiro CLI headless mode to produce the risen package: runs on Node.js 22, dependencies that are themselves `dead` replaced or removed, known advisories addressed, and the public API surface unchanged.
4. WHEN any pipeline stage fails or exceeds its time budget THE SYSTEM SHALL stop, record the failing stage and its output, and leave the corpse untouched.
5. THE SYSTEM SHALL write all intermediate files under the scratch directory only.
6. THE SYSTEM SHALL record each stage's start time, end time, and outcome.

### Requirement 7: Prove behavioural equivalence

**User story:** As a developer, I want evidence that the risen package behaves like the corpse, so that I can swap it in with confidence.

#### Acceptance criteria

1. WHEN the risen package builds THE SYSTEM SHALL run a trial that calls each exported function reachable from the corpse's entry point in both corpse and risen with identical generated inputs.
2. THE SYSTEM SHALL generate at least 200 inputs per exported function, including boundary values.
3. WHEN corpse and risen return deeply equal values, or both throw errors of the same class, for an input THE SYSTEM SHALL count that input as agreeing.
4. WHEN corpse and risen differ for an input THE SYSTEM SHALL record a possession containing the function name, the minimal shrunk input, and both outcomes.
5. WHEN a difference matches a declared exorcism (function name, input predicate, written reason) THE SYSTEM SHALL record it as exorcised instead of as a possession.
6. WHEN an export cannot be exercised automatically (non-serializable arguments, I/O, non-determinism) THE SYSTEM SHALL list it as unverified surface and SHALL NOT count it toward equivalence.
7. THE SYSTEM SHALL execute corpse and risen code only in child processes with a time limit, never in the web server process, and SHALL state in the trial report the isolation level that was applied.
8. THE SYSTEM SHALL report trial results as counts: functions verified, functions unverified, inputs run, possessions, exorcisms.
9. WHEN the same trial seed is supplied THE SYSTEM SHALL generate the same inputs.

### Requirement 8: Deliver the risen package

**User story:** As a developer, I want a ready fork and a pull request, so that adopting the risen package takes one review.

#### Acceptance criteria

1. WHEN a trial finishes THE SYSTEM SHALL write a crypt record containing corpse name and version, risen source location, stage log, trial counts, possessions, exorcisms, unverified surface, and the Kiro CLI version used.
2. WHEN a trial has one or more possessions THE SYSTEM SHALL mark the resurrection as `possessed` and SHALL NOT offer publication.
3. WHEN the operator passes the explicit publish opt-in AND the resurrection is not `possessed` THE SYSTEM SHALL publish the risen package under the configured npm scope.
4. WHEN the operator passes the explicit pull-request opt-in THE SYSTEM SHALL open a pull request on the target repository replacing the dependency and including the trial report.
5. WHEN neither opt-in is passed THE SYSTEM SHALL perform no publish, push, or pull request.

### Requirement 9: Expose Revenant to agents

**User story:** As a Kiro user, I want to ask my agent whether a dependency is dead, so that I catch dead packages while coding.

#### Acceptance criteria

1. THE SYSTEM SHALL provide an MCP server with a tool that returns the verdict and reasons for a package name and version range.
2. THE SYSTEM SHALL provide an MCP tool that scans a `package.json` path and returns the graveyard as structured data.
3. WHEN an MCP tool call fails THE SYSTEM SHALL return an error result describing the failure rather than terminating the server.

### Requirement 10: Run responsibly as a public demo

**User story:** As the operator, I want the hosted demo to stay within free quotas and Kiro credits, so that judges can test it throughout the judging period.

#### Acceptance criteria

1. THE SYSTEM SHALL limit scan requests per client address and SHALL respond with a retry time when the limit is exceeded.
2. WHEN a visitor requests resurrection of a package with an existing crypt record THE SYSTEM SHALL show the recorded result without starting a new run.
3. WHEN a visitor requests resurrection of a package without a crypt record THE SYSTEM SHALL explain that live resurrections are queued by the operator and SHALL offer the command to run it locally.
4. THE SYSTEM SHALL keep all credentials server-side and SHALL NOT include them in any response.
