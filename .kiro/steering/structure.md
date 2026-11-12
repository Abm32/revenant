# Project structure

```
.kiro/                 specs, steering, hooks, agents, MCP settings (always tracked)
crypt/                 committed resurrection records: crypt/<name>@<version>/record.json
scripts/               developer scripts (kiro-task.sh)
src/
  app/                 Next.js routes and pages
    api/scan/          POST scan endpoint
  components/          React components (Graveyard, Tombstone, TrialReport)
  lib/
    verdict.ts         pure verdict engine
    license.ts         pure license gate
    manifest.ts        package.json / repo URL parsing
    sources/           one file per external data source + index.ts
    trial/             equivalence harness (arbitraries, runner, diff)
  worker/              resurrection pipeline (exhume, autopsy, modernize, trial, rise)
  mcp/                 Revenant MCP server exposing scan and verdict tools
```

## Conventions

- One responsibility per file. A new data source is one new file in `src/lib/sources/` plus one line in its `index.ts`.
- Tests sit next to the code: `foo.ts`, `foo.test.ts` (examples), `foo.property.test.ts` (properties).
- Types shared across modules live in `src/lib/types.ts`.
- File names are kebab-case; React components are PascalCase.
- No barrel files except `src/lib/sources/index.ts`.
- `.morgue/` is the gitignored scratch directory for exhumed packages. Nothing outside `.morgue/` is written by the worker except `crypt/`.
