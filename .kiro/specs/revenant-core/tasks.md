# Implementation plan: Revenant core

Tasks marked `*` are property-based test tasks. Each task lists the requirements it satisfies.

- [x] 1. Scaffold the project
  - Create a Next.js App Router project in the repository root (TypeScript strict, Tailwind CSS, ESM, npm) without overwriting existing files (`README.md`, `LICENSE`, `.gitignore`, `.kiro/`, `scripts/`)
  - Add Vitest and `fast-check`; add `npm test` (single run), `npm run dev`, `npm run build`, `npm run lint`
  - Create the directory layout from `.kiro/steering/structure.md` and `src/lib/types.ts` from the design
  - Add `.env.example` listing `GITHUB_TOKEN` (name only)
  - _Requirements: none (foundation)_

- [ ] 2. Verdict engine
  - [x] 2.1 Implement `verdict(facts, now)` and exported thresholds in `src/lib/verdict.ts`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7_
  - [x] 2.2 Write example tests covering each verdict and the unknown-fact path
    - _Requirements: 3.1–3.6_
  - [x]* 2.3 Write a shared `DependencyFacts` arbitrary in `src/lib/testing/arbitraries.ts`
    - _Requirements: 3.7_
  - [x]* 2.4 Property test: verdict is deterministic
    - **Property 1** — _Validates: 3.7_
  - [x]* 2.5 Property test: deprecated or archived implies dead
    - **Property 2** — _Validates: 3.1_
  - [x]* 2.6 Property test: verdict never improves with time
    - **Property 3** — _Validates: 3.2, 3.3, 3.4_
  - [x]* 2.7 Property test: unknown never condemns
    - **Property 4** — _Validates: 3.6, 2.3_
  - [x]* 2.8 Property test: every verdict is explained
    - **Property 5** — _Validates: 3.5_

- [x] 3. License gate
  - [x] 3.1 Implement `licenseGate` in `src/lib/license.ts` with example tests
    - _Requirements: 5.1, 5.2_
  - [x]* 3.2 Property test: license gate is closed by default
    - **Property 9** — _Validates: 5.1, 5.2_

- [ ] 4. Manifest parsing
  - [x] 4.1 Implement `parseInput` in `src/lib/manifest.ts` (manifest text, GitHub URL, invalid, skipped ranges, 200 limit) with example tests
    - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.6_
  - [x]* 4.2 Property test: invalid input is rejected
    - **Property 6** — _Validates: 1.3_
  - [x]* 4.3 Property test: manifest parsing loses nothing
    - **Property 7** — _Validates: 1.1, 1.5, 1.6_

- [x] 5. Data sources
  - [x] 5.1 Implement `fetchJson` with timeout and the `Known` helpers
    - _Requirements: 2.3, 2.4_
  - [x] 5.2 Implement `npm-registry.ts` (resolve range, publish times, deprecated, license, tarball, integrity) with fixture tests
    - _Requirements: 2.1_
  - [x] 5.3 Implement `npm-downloads.ts` with fixture tests
    - _Requirements: 2.2_
  - [x] 5.4 Implement `osv.ts` with fixture tests
    - _Requirements: 2.2_
  - [x] 5.5 Implement `deps-dev.ts` and `github.ts` (repository link, archived flag) with fixture tests
    - _Requirements: 2.2_
  - [x] 5.6 Implement `collectFacts` in `index.ts` with the one-hour cache; test that a failing source yields `unknown` and the others still resolve
    - _Requirements: 2.3, 2.5_

- [x] 6. Checkpoint: run `npm test` and `npm run build`; fix anything failing before continuing

- [ ] 7. Scan API
  - [x] 7.1 Implement `POST /api/scan` streaming NDJSON with concurrency 8, including repo-URL manifest fetch
    - _Requirements: 1.2, 1.3, 1.4, 4.4_
  - [x] 7.2 Add the per-address rate limit with `Retry-After`
    - _Requirements: 10.1, 10.4_
  - [x] 7.3 Route tests: invalid input makes no source calls, empty manifest, truncation notice
    - _Requirements: 1.3, 1.4, 1.6_

- [ ] 8. Graveyard UI
  - [ ] 8.1 Implement plot ordering as a pure function in `src/lib/order.ts`
    - _Requirements: 4.1_
  - [ ]* 8.2 Property test: graveyard order is total and stable
    - **Property 8** — _Validates: 4.1_
  - [ ] 8.3 Build the input form and the `Graveyard` component consuming the stream with incremental rendering and progress
    - _Requirements: 4.4, 1.3_
  - [ ] 8.4 Build the `Tombstone` component with data-carrying visual encodings and text equivalents
    - _Requirements: 4.2, 4.3_
  - [ ] 8.5 Keyboard operation, accessible names, reduced-motion support
    - _Requirements: 4.5_
  - [ ] 8.6 Shareable scan URL (`/?repo=owner/name`)
    - _Requirements: 4.7_

- [ ] 9. Trial harness
  - [ ] 9.1 Implement `diff.ts` (`classify`) with example tests
    - _Requirements: 7.3, 7.4, 7.5_
  - [ ]* 9.2 Property test: classification is symmetric in agreement
    - **Property 11** — _Validates: 7.3, 7.4_
  - [ ] 9.3 Implement `surface.ts` and `arbitraries.ts` (parameter kinds to arbitraries, boundary values, unverified marking)
    - _Requirements: 7.2, 7.6_
  - [ ]* 9.4 Property test: seeded trials repeat
    - **Property 12** — _Validates: 7.9_
  - [ ] 9.5 Implement `runner.ts` (two child processes, per-call timeout, crash as outcome)
    - _Requirements: 7.1, 7.7_
  - [ ] 9.6 Implement the trial entry producing counts, shrunk possessions, exorcisms, unverified surface
    - _Requirements: 7.4, 7.5, 7.6, 7.8_
  - [ ] 9.7 Add two fixture package pairs (identical; seeded difference) and example tests
    - _Requirements: 7.3, 7.4_
  - [ ]* 9.8 Property test: a package agrees with itself
    - **Property 10** — _Validates: 7.3_

- [ ] 10. Resurrection worker
  - [ ] 10.1 Implement `runKiro` (spawn `kiro-cli chat --no-interactive`, limited tool trust, timeout, captured output)
    - _Requirements: 6.2, 6.3, 6.4_
  - [ ] 10.2 Implement `exhume.ts` (download, integrity check, safe extraction, license gate)
    - _Requirements: 6.1, 6.5, 5.1, 5.2, 5.3_
  - [ ] 10.3 Implement `autopsy.ts` using the `coroner` agent
    - _Requirements: 6.2_
  - [ ] 10.4 Implement `modernize.ts` using the `necromancer` agent
    - _Requirements: 6.3_
  - [ ] 10.5 Implement `rise.ts` (crypt record; publish and PR decisions behind flags)
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 6.6_
  - [ ]* 10.6 Property test: possessed is never publishable
    - **Property 13** — _Validates: 8.2, 8.3_
  - [ ] 10.7 Implement the `npm run resurrect` CLI wiring all stages with the stage log
    - _Requirements: 6.4, 6.6_

- [ ] 11. Checkpoint: resurrect one small dead package end to end locally; commit its crypt record

- [ ] 12. Trial report and risen state in the UI
  - [ ] 12.1 Load crypt records at build time; mark risen tombstones
    - _Requirements: 4.6, 10.2_
  - [ ] 12.2 Build the `TrialReport` page
    - _Requirements: 7.8, 4.6_
  - [ ] 12.3 Resurrect button behaviour for packages without a record
    - _Requirements: 10.3_

- [ ] 13. MCP server
  - [ ] 13.1 Implement `revenant_verdict` and `revenant_scan` over stdio with error results
    - _Requirements: 9.1, 9.2, 9.3_
  - [ ] 13.2 Register the server in `.kiro/settings/mcp.json` and document usage in the README
    - _Requirements: 9.1_

- [ ] 14. Final checkpoint: all tests pass, production build succeeds, deployed URL scans a public repository
