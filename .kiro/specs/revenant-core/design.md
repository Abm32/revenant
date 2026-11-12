# Design: Revenant core

## Overview

Revenant has three parts that share one library:

1. **Web app** (Next.js on Vercel): accepts a manifest or repo URL, streams the graveyard, shows crypt records.
2. **Resurrection worker** (Node script, local or GitHub Actions): exhume, autopsy, modernize, trial, rise. Drives Kiro CLI in headless mode.
3. **MCP server** (stdio): exposes verdict and scan to agents.

All decisions are pure functions in `src/lib`. All I/O sits at the edges.

## Architecture

```mermaid
flowchart LR
  U[Browser] -->|manifest or repo URL| API[/POST /api/scan/]
  API --> M[manifest.ts]
  M --> S[sources/*]
  S --> NPM[(npm registry)]
  S --> DL[(npm downloads)]
  S --> OSV[(OSV.dev)]
  S --> DD[(deps.dev)]
  S --> GH[(GitHub API)]
  S --> V[verdict.ts]
  V -->|NDJSON stream| U
  C[(crypt/ records)] --> U

  subgraph Worker
    E[exhume] --> A[autopsy: coroner agent]
    A --> N[modernize: necromancer agent]
    N --> T[trial: fast-check harness]
    T --> R[rise: record, optional publish and PR]
  end
  A -. kiro-cli chat --no-interactive .-> K[Kiro CLI]
  N -. kiro-cli chat --no-interactive .-> K
  R --> C
  MCP[MCP server] --> M
  MCP --> V
```

## Components

### `src/lib/types.ts`

```ts
export type Verdict = 'alive' | 'dormant' | 'dying' | 'dead';
export type Known<T> = { known: true; value: T } | { known: false; why: string };

export interface DependencyFacts {
  name: string;
  range: string;
  resolvedVersion: string;
  resolvedPublishedAt: Known<string>;   // ISO date
  latestPublishedAt: Known<string>;     // ISO date of newest version of the package
  deprecated: Known<string | null>;     // message, or null when not deprecated
  repoArchived: Known<boolean>;
  advisories: Known<Advisory[]>;
  license: Known<string | null>;
  weeklyDownloads: Known<number>;
  tarballUrl: string;
  integrity: string;
}
export interface Advisory { id: string; summary: string; severity: string | null }
export interface Reason { fact: keyof DependencyFacts; source: string; note: string }
export interface VerdictResult { verdict: Verdict; reasons: Reason[] }
```

### `src/lib/verdict.ts`

`verdict(facts: DependencyFacts, now: Date): VerdictResult`. Pure. Thresholds are exported constants: `DYING_DAYS = 730`, `DORMANT_DAYS = 1095`. Evaluation order is dead, dying, dormant, alive; the first match wins. An unknown fact never satisfies a criterion and adds a reason with `note: 'unknown: …'`. An invalid `now` (`NaN`) makes the package age unknown: no age-based criterion is satisfied and a reason with `note: 'unknown: invalid scan time …'` is added, while a `dead` verdict from deprecation or archival is unaffected (Requirement 3.8).

### `src/lib/license.ts`

`licenseGate(license: string | null): { allowed: boolean; found: string }`. Exact, case-insensitive match against the allow-list in Requirement 5. SPDX expressions with `OR`/`AND` are refused in v1 (stated in the message).

### `src/lib/manifest.ts`

- `parseInput(text): { kind: 'manifest'; deps: Dep[]; skipped: Skipped[] } | { kind: 'repo'; owner; repo } | { kind: 'invalid'; expected: string }`
- Pure. Registry ranges are recognized with the `semver` package's `validRange`. Truncates at 200 and reports it.

### `src/lib/sources/`

One file per source, each exporting an async function that returns `Known<…>` and never throws: `npm-registry.ts`, `npm-downloads.ts`, `osv.ts`, `deps-dev.ts`, `github.ts`. Shared `fetchJson(url, { timeoutMs })` helper uses global `fetch` with `AbortSignal.timeout`. `index.ts` exports `collectFacts(dep): Promise<DependencyFacts>` which runs the sources concurrently. An in-memory `Map` keyed by `name@resolvedVersion` with a one-hour expiry provides the cache.

### `src/app/api/scan/route.ts`

`POST` with `{ input: string }`. Validates with `parseInput` before any network call. Streams newline-delimited JSON: one `{ type: 'plot', facts, verdict }` line per dependency as it resolves, then `{ type: 'done', skipped, truncated }`. Concurrency is capped at 8 dependencies at a time. A per-address token bucket (in-memory) enforces the rate limit and returns HTTP 429 with `Retry-After`.

### UI components

- `Graveyard`: consumes the stream, sorts plots per Requirement 4.1, shows progress.
- `Tombstone`: name, version, the resolved version's publish date ("This version published") and the package's newest-version publish date ("Package last published"), downloads, advisory count, reasons list, risen badge. The engraved death year is the year of the resolved version's publish date (never the newest release's), and is omitted when that date is unknown. Verdict is shown as a text label plus styling.
- `TrialReport`: counts, possessions with shrunk inputs, exorcisms with reasons, unverified surface.
- Visual encodings: stone age (moss) scales with days since last publish; cracks equal advisory count (capped); ghost glow scales with log of weekly downloads. Each encoding has a text equivalent.

### Worker (`src/worker/`)

| Stage | File | Does |
|---|---|---|
| exhume | `exhume.ts` | Download tarball to `.morgue/<name>@<version>/corpse`, verify `integrity`, run `licenseGate` |
| autopsy | `autopsy.ts` | `kiro-cli chat --no-interactive --agent coroner` writes `.morgue/…/autopsy.md` and `surface.json` |
| modernize | `modernize.ts` | `kiro-cli chat --no-interactive --agent necromancer` writes `.morgue/…/risen` |
| trial | `trial.ts` | Runs the harness from `src/lib/trial`, writes `trial.json` |
| rise | `rise.ts` | Writes `crypt/<name>@<version>/record.json`; publish and PR only behind `--publish` / `--open-pr` |

`runKiro(agent, prompt, cwd, timeoutMs)` is the single place that spawns `kiro-cli`. It uses `--trust-tools` limited to file read/write and shell inside the scratch directory, captures stdout, and fails the stage on non-zero exit or timeout. Each stage appends `{ stage, startedAt, endedAt, outcome }` to the stage log.

CLI entry: `npm run resurrect -- <name>@<version> [--seed N] [--publish] [--open-pr <owner/repo>]`.

### Trial harness (`src/lib/trial/`)

- `surface.ts`: reads `surface.json` (export name, arity, parameter kinds inferred by the coroner: string, number, boolean, array, plain object, unknown).
- `arbitraries.ts`: maps parameter kinds to `fast-check` arbitraries; includes boundary values (empty string, 0, -0, NaN, large integers, empty array, nested objects). `unknown` kinds make the export unverified.
- `runner.ts`: spawns two child processes (corpse, risen), each loading its package and answering `{ fn, args }` messages with `{ ok, value }` or `{ ok: false, errorClass, message }`. Per-call timeout; a timed-out call is an outcome of its own.
- `diff.ts`: pure `classify(corpseOutcome, risenOutcome, exorcisms): 'agree' | 'exorcised' | 'possession'`. Values are compared with `node:util` `isDeepStrictEqual`; errors by class name.
- Exorcisms are read from `.morgue/…/risen/exorcisms.json`: `[{ fn, when: <JS predicate source over args>, reason }]`, written by the necromancer when it fixes an advisory.
- Seeded: `fc.assert(..., { seed, numRuns: 200 })`.
- Isolation level reported as `child-process` (v1). Stronger sandboxing is future work and is stated in the report.

### MCP server (`src/mcp/server.ts`)

Stdio server built on `@modelcontextprotocol/sdk`. Tools: `revenant_verdict({ name, range })`, `revenant_scan({ path })`. Handlers wrap the same library functions and convert failures to MCP error results.

### Crypt record (`crypt/<name>@<version>/record.json`)

```json
{
  "corpse": { "name": "", "version": "" },
  "risen": { "source": "", "publishedAs": null },
  "status": "risen | possessed | failed",
  "stages": [{ "stage": "exhume", "startedAt": "", "endedAt": "", "outcome": "ok" }],
  "trial": {
    "seed": 0, "isolation": "child-process",
    "functionsVerified": 0, "functionsUnverified": 0, "inputsRun": 0,
    "possessions": [], "exorcisms": [], "unverifiedSurface": []
  },
  "kiroCliVersion": ""
}
```

## Correctness properties

Each property is implemented as one `fast-check` test tagged `Feature: revenant-core, Property N`.

1. **Verdict is deterministic.** For any dependency facts and scan time, calling `verdict` twice returns deeply equal results. *Validates: Requirement 3.7*
2. **Deprecated or archived implies dead.** For any facts where the deprecation message is known and non-null, or the repository is known to be archived, the verdict is `dead` regardless of every other field. *Validates: 3.1*
3. **Verdict never improves with time.** For any facts and any two scan times `t1 ≤ t2`, the verdict at `t2` is at least as severe as at `t1` under the order alive < dormant < dying < dead. *Validates: 3.2, 3.3, 3.4*
4. **Unknown never condemns.** For any facts, replacing a known fact with unknown never makes the verdict more severe. *Validates: 3.6, 2.3*
5. **Every verdict is explained.** For any facts, a verdict other than `alive` has at least one reason, and every reason names a fact that exists on the input. *Validates: 3.5*
6. **Invalid input makes no calls.** For any string that is not a JSON object with dependency maps and not a GitHub repository URL, `parseInput` returns `invalid`. *Validates: 1.3*
7. **Manifest parsing loses nothing.** For any generated manifest, the count of parsed dependencies plus skipped entries plus truncated entries equals the number of entries in `dependencies` and `devDependencies`. *Validates: 1.1, 1.5, 1.6*
8. **Graveyard order is total and stable.** For any list of plots, sorting yields a permutation of the input in which no plot precedes a plot of more severe verdict, and sorting twice equals sorting once. *Validates: 4.1*
9. **License gate is closed by default.** For any string outside the allow-list (including case variants of unrelated names, empty string, and null), `licenseGate` refuses. *Validates: 5.1, 5.2*
10. **A package agrees with itself.** For any generated surface and inputs, running the trial with the same package as corpse and risen yields zero possessions. *Validates: 7.3*
11. **Classification is symmetric in agreement.** For any two outcomes, `classify(a, b, [])` is `agree` exactly when `classify(b, a, [])` is `agree`. *Validates: 7.3, 7.4*
12. **Seeded trials repeat.** For any seed, generating inputs twice yields identical sequences. *Validates: 7.9*
13. **Possessed is never publishable.** For any crypt record with one or more possessions, the publish decision is false whatever flags are passed. *Validates: 8.2, 8.3*
14. **Invalid scan time never condemns on age.** For any facts, calling `verdict` with an invalid scan time (`new Date(NaN)`) never returns `dying` or `dormant`: the age is unknown, so no age-based criterion is satisfied. A `dead` verdict from deprecation or archival is independent of the scan time and is therefore unaffected. *Validates: 3.6, 3.8*

## Error handling

- Sources return `Known` values; nothing in `src/lib/sources` throws to callers.
- The scan route validates before fetching and answers 400 (invalid input), 429 (rate limit), or a stream.
- Worker stages throw a typed `StageError(stage, output)`; the CLI writes a `failed` crypt record only when `--record-failures` is passed, otherwise prints the failing stage and exits non-zero.
- Child-process crashes in the trial are outcomes, not harness failures.

## Testing strategy

- Property tests for the 13 properties above (`*.property.test.ts`).
- Example tests for each source against recorded fixtures, for the scan route (invalid input, empty manifest, truncation), and for the trial harness against two tiny fixture packages: one identical pair and one pair with a seeded difference.
- No network in tests.

## Security considerations

- Corpse and risen code is untrusted; it runs only in the worker's child processes with timeouts, never on the web tier.
- Tarballs are verified against the registry integrity hash before extraction; extraction rejects paths escaping the scratch directory.
- Exorcism predicates are evaluated only inside the trial child process.
- Kiro runs with tool trust limited to what a stage needs and with the scratch directory as working directory.
- Publish and pull-request actions require explicit flags and credentials supplied through environment variables.

## Deferred

- Transitive dependencies from lockfiles.
- SPDX expression parsing.
- Container-level sandboxing for the trial.
- A Kiro Crew app that watches a repository nightly for newly dead dependencies.
