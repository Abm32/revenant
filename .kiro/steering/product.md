# Product: Revenant

Revenant finds dead npm dependencies in a project, resurrects them with a Kiro-driven pipeline, and proves with property-based tests that the resurrected package behaves like the original.

## Audience

JavaScript and TypeScript developers and maintainers whose projects depend on packages that are deprecated, archived, or abandoned with open advisories.

## Core promise

A resurrected package is only offered when its behaviour has been compared against the original. Differences are never hidden: they are either reported (possession) or explicitly justified (exorcism).

## Vocabulary (use these words consistently in code, UI, and docs)

| Term | Meaning |
|---|---|
| Graveyard | Scan result view: one plot per dependency |
| Tombstone | Card for a dead or dying dependency |
| Verdict | `alive`, `dormant`, `dying`, or `dead` |
| Corpse | The original package version being resurrected |
| Risen | The modernized fork |
| Exhume | Download corpse tarball and source |
| Autopsy | Reverse-write a spec of the corpse's public behaviour |
| Trial | Old-vs-new equivalence run using property-based tests |
| Possession | An unexplained behavioural difference found by the trial |
| Exorcism | A declared, justified, intended difference (for example a security fix) |
| Crypt | Committed JSON records of finished resurrections |

## Theme rule

Halloween styling must carry information. A tombstone's date, moss, cracks, or glow each encode a real data point. Decoration that encodes nothing is not added.

## Non-goals

- Ecosystems other than npm.
- Resurrecting packages with non-permissive licenses.
- Publishing or opening pull requests without an explicit opt-in flag.
- Claiming equivalence for API surface the trial could not exercise; that surface is reported as unverified.
