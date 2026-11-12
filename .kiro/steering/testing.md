# Testing

## Two kinds of tests

- **Example tests** (`*.test.ts`): a few concrete cases per module, including the error path.
- **Property tests** (`*.property.test.ts`): one test per correctness property in the spec's `design.md`, written with `fast-check`.

## Property test rules

- Each property test starts with a comment linking it to the spec:
  `// Feature: revenant-core, Property 3: deprecated implies dead`
- Run at least 100 generated cases per property (`{ numRuns: 100 }` or more).
- Generators must cover the real input space, including empty lists, missing optional fields, and dates on either side of every threshold.
- When a property fails, keep the shrunk counterexample as a new example test before fixing the code.
- Never weaken a property to make it pass. If the property is wrong, change the spec first, then the test.

## What must be pure

`verdict`, `licenseGate`, manifest parsing, and trial diff classification take plain data and return plain data. Time is passed in as an argument (`now`), never read from the clock inside these functions.

## Network

Tests never hit the network. Source modules are tested against recorded fixture responses in `src/lib/sources/__fixtures__/`.

## Commands

- `npm test` runs everything once (no watch mode).
- `npx vitest run <path>` runs one file.
