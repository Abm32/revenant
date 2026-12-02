# How Revenant was built with Kiro

Revenant uses Kiro twice. Kiro built the project, and Kiro is also the engine inside the product: every resurrection is a headless `kiro-cli` session run by two custom agents. This document covers both, feature by feature, with the places in the repository where each can be checked.

Live app: https://revenant-fawn.vercel.app

## At a glance

| Kiro feature | Where | What it did |
|---|---|---|
| Specs | `.kiro/specs/revenant-core`, `.kiro/specs/revenant-hardening` | 2 specs, 40 correctness properties, every task merged as its own pull request |
| Steering | `.kiro/steering/` (5 files) | Vocabulary, stack, file layout, test rules, git rules that every session reads first |
| Custom agents | `.kiro/agents/coroner.json`, `necromancer.json` | Run inside the product to autopsy and raise dead packages |
| Kiro CLI headless | `scripts/kiro-task.sh`, `src/worker/run-kiro.ts` | Built the project task by task; drives each resurrection |
| Hooks | `.kiro/hooks/` (4 files) | Tests on save, spec traceability, data-source contract, guard on outward actions |
| MCP | `.kiro/settings/mcp.json`, `src/mcp/` | Kiro consumed context7 and fetch; Revenant ships its own MCP server that Kiro can call |
| Property-based testing | 38 `*.property.test.ts` files | Each design property is one fast-check test, tagged with its property number |

Numbers at the time of writing: about 300 commits, 43 merged pull requests, 579 tests across 93 files, 5 real resurrections in `crypt/`, three of them published to npm. Kiro's monthly request allowance ran out on 15 November and came back on 1 December; see "Where Kiro stopped" below.

## Spec-driven development

The whole project was built from specs, not from chat.

**`revenant-core`** holds 10 requirements in EARS form, a design with 14 correctness properties, and 14 tasks. We wrote the requirements and design first, in Kiro's spec format, then handed Kiro one task at a time.

**`revenant-hardening`** was written by Kiro itself. After the first real resurrection verified only 2 of 4 functions, we gave Kiro the four observed weaknesses (the coroner misreading the API surface, a plain interface, stale dependencies, a single resurrection) and asked for requirements, design and tasks. It produced 13 requirements, 20 correctness properties of its own, and 15 tasks, and then implemented them. The spec has kept growing as real runs exposed new weaknesses: it now holds 20 requirements, 26 properties and 22 tasks.

What the spec structure bought us:

- **Properties became tests one to one.** The design states properties such as "unknown never condemns" (a data source that fails must never make a verdict worse). Each has exactly one fast-check test carrying the comment `// Feature: <spec>, Property N: <title>`, so a reviewer can go from a sentence in `design.md` to the test that enforces it.
- **A property test found a real bug the examples missed.** After a dependency upgrade, the severity property failed about once in fourteen runs: fast-check had generated an invalid date as the scan time. Kiro did not loosen the test. It added an acceptance criterion defining behaviour for an invalid scan time, added Property 14 to the core design, and fixed the verdict engine (PR #24).
- **Bugs were fixed spec first.** When alive packages were found engraved with a death cross, the fix began as Requirement 12 and Property 19 of the hardening spec, then code (PR #31). The spec stayed the source of truth through 41 pull requests.
- **Traceability.** Every task branch ends in a commit with a `Spec-Task:` trailer, and each task is one pull request.

Compared with free-form prompting, the spec made long unattended runs possible. A task prompt could be four lines, because the acceptance criteria, contracts and properties were already on disk for Kiro to read.

## Steering

Five steering files are read at the start of every session:

- `product.md` fixes the vocabulary (corpse, risen, possession, exorcism, crypt) and the theme rule: every visual encoding must carry a true datum. That rule is why the death-cross bug was treated as a correctness bug and not a styling nit.
- `tech.md` pins the stack and lists each external data source with its verified field names.
- `structure.md` gives the file layout, which kept thirty-odd independent sessions from inventing new directories.
- `testing.md` sets the property-test rules: fast-check, at least 100 runs, the tag comment, no real network in tests.
- `git-conventions.md` requires Conventional Commits, small commits, `<type>/<description>` branches, and merges only through GitHub pull requests.

The largest effect came from `git-conventions.md`. Once it existed, Kiro committed its own work in small logical commits that passed review without rewriting.

## Kiro CLI headless: building the project

`scripts/kiro-task.sh <task>` runs `kiro-cli chat --no-interactive` with a fixed prompt: read the spec and steering, implement only this task, write the tagged property tests, run the suite, tick the checkboxes. A driver then gates every run before anything is merged:

1. the working tree is clean,
2. `npx tsc --noEmit` passes,
3. `npm test` passes,
4. `npm run build` passes,
5. only then is the branch pushed, a pull request opened, and merged.

Sessions ran from 6 to 32 minutes each without supervision. Human review happened at the pull request, and it mattered: see "What review caught" below.

## Custom agents and Kiro inside the product

A resurrection is not a script that calls a model once. It is a pipeline (`src/worker/`) in which Kiro does the two steps that need judgement:

- **`coroner`** (file tools only) reads the dead package and writes its autopsy: the public API surface, parameter shapes, observable behaviour. It cannot run code and cannot change the corpse.
- **`necromancer`** (file and shell tools) modernises the package for Node.js 22, ports the minimal fix for any applicable advisory, and declares every intended difference.

Neither agent is trusted. The worker checks their output mechanically:

- the coroner's surface is compared with a ground-truth probe of the package's real exports, and mismatches are sent back for reconciliation;
- the risen package is run against the corpse in child processes on hundreds of generated inputs; any undeclared difference is a possession;
- a declared difference (an exorcism) is accepted only where an advisory proves the corpse vulnerable on that input;
- advisory fixes are checked against the first fixed upstream version.

This division, where Kiro proposes and property tests dispose, is the core idea of the project.

## Hooks

Four hooks are defined in `.kiro/hooks/`:

- `test-on-save` runs the related Vitest files when a library, worker or MCP file is saved.
- `spec-traceability` runs after a spec task and makes the agent name the test covering each cited acceptance criterion.
- `new-data-source` fires when a file appears in `src/lib/sources/` and makes it follow the source contract: never throws, uses the shared fetch with a timeout, has a recorded fixture and three tests, and is registered.
- `guard-outward-actions` runs before shell commands and stops `npm publish`, force pushes to main, and pull requests against repositories we do not own.

Most of the build ran through the headless CLI, where the task prompt and the driver's gate enforce the same rules as the first two hooks. The hooks are what apply those rules in interactive IDE sessions.

## MCP

Two directions:

- **Kiro as client.** `.kiro/settings/mcp.json` connects context7 (current library documentation) and fetch (live API responses). The task prompt tells Kiro to verify external field names against live responses, which is how the npm registry, OSV, deps.dev and GitHub clients were written against real payloads rather than remembered ones.
- **Revenant as server.** `src/mcp/` exposes `revenant_verdict` and `revenant_scan` over MCP, and the same settings file registers it. Inside Kiro you can ask whether a dependency is dead before adding it.

## Vibe coding

Used for the parts where a spec would have been overhead: the animated README banner (`docs/banner.svg`), the night-graveyard scene and tombstone shapes, and layout fixes found by looking at the page. The loop was a short prompt, a look in the browser, and a second prompt naming what was wrong (the first banner had its title overlapping a tombstone; the first tombstones let text spill outside the stone).

The most impressive generation was the trial runner: corpse and risen packages loaded in separate child processes, inputs generated from the coroner's parameter specification, and structural diffing of results, errors and timeouts, written from the design contract in one session.

## What review caught

Two episodes are worth recording because they shaped the product.

1. **A false "no applicable advisories".** The first record for `querystringify@0.0.4` claimed no advisory applied. The package has a known prototype-override advisory. The pipeline had never passed advisory data to the agent, and the agent had filled the gap with a guess. We specified advisory accounting: the worker fetches advisories itself and the record must account for each one.
2. **A false "fixed".** The next record said the advisory was fixed, while `parse('toString=pwned').toString` still returned `'pwned'`. We specified the upstream-fix oracle: generate attack inputs where the corpse and the first fixed upstream version disagree, and require the risen package to side with the fix.

3. **A real fix judged a failure.** Raising `minimist@0.0.8` and `deep-extend@0.4.2`, both prototype-pollution advisories, ended possessed although the fixes were correct. The trial compared only return values and thrown errors, and prototype pollution is a side effect on shared built-ins: the corpse returned the same value and quietly changed `Object.prototype`. We specified side-effect observation (Requirement 18): every call's outcome now records what it changed on the built-in prototypes, and that is part of every comparison. Re-judged under the stricter trial, the remaining failures were the agent's own evidence: witnesses written in the wrong shape, or witnesses that changed nothing. Requirement 20 sends rejected witnesses back to the necromancer rather than ending the run, and the necromancer's instructions now state the witness shape exactly. When Kiro's allowance came back, both packages were raised again from scratch: one modernize round each, both advisories fixed, zero possessions on 400 inputs, and every witness sides with the upstream fix against the corpse.

All three were found by running the risen package by hand, and each was fixed from a new spec requirement. The lesson we took: an agent's claim about its own work is a hypothesis, and the product's job is to test it.

## Where Kiro stopped

Kiro's monthly request allowance ran out on 15 November, in the middle of the side-effect task. The first four commits of that pull request (spec, trial change, tests, interface) are Kiro's. The rest of it, and the witness-repair change that followed, were written by hand from the same spec, through the same gate. Pull request #40 says so in its description. Because a resurrection is itself a Kiro session, `minimist` and `deep-extend` waited for the allowance to reset. On 2 December they were raised by normal runs, and their records went into the crypt untouched. The first change after the reset, a fix for a wrong "last published" date (npm bumps `time.modified` on metadata edits), was again written by Kiro, spec first (Requirement 12.7, Property 27, PR #42).

Two failures in the product's own use of Kiro are also worth recording. The necromancer spent a whole 20-minute budget writing its own fuzzers, and when the timeout fired only the top process was killed while the session ran on for over two hours. Requirement 17 fixed both: the agent is told the trial is the judge, and a timeout now kills the whole process group.

## Honest limits

- The upstream-fix oracle needs an upstream version that fixed the advisory. Where none exists, the advisory stays open and the record is not publishable.
- When upstream carries unrelated changes on the same inputs, an attack input counts as fixed if the risen output differs from both the corpse and upstream. That is weaker than exact agreement, so advisory fixes are still spot-checked by hand.
- Resurrections run locally with `kiro-cli`; the deployed site scans, shows verdicts and serves the trial reports of packages already in the crypt.
- Five packages are risen. Three are published as `@abhimanyurb/querystringify@0.0.4`, `@abhimanyurb/querystring@0.2.1` and `@abhimanyurb/flatten@1.0.3`, through a separate publish-only command that is a dry run by default; `minimist` and `deep-extend` are risen but not yet published. Kiro never runs it. No pull request has been opened against a third-party repository.
- Side-effect observation covers `Object.prototype`, `Array.prototype`, `Function.prototype`, `String.prototype` and `Object`. Other side effects (files, network, other globals) are not observed.
