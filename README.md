<p align="center">
  <img src="docs/banner.svg" alt="Revenant banner: a night graveyard where tombstones engraved with dead npm packages (left-pad 2018, node-uuid 2015, request 2020) are swept by a scan and marked dead; the request tombstone glows green, a ghostly package rises from it, and a trial reports 200 inputs with 0 possessions." width="100%">
</p>

# Revenant

> Your `package.json` is haunted. Revenant finds the dead dependencies, raises them, and proves the risen package behaves like the corpse.

**Kiroween 2026 · Category: Resurrection**

## The problem

Open-source packages die quietly. A CMU study (ICSE 2025) found about 15% of widely used npm packages were abandoned within six years, and projects that do remove an abandoned dependency take a median of 13.5 months to do it. Dependabot and Renovate cannot help: there is no upstream release to bump to.

## What Revenant does

1. **Graveyard** – paste a GitHub repo URL or a `package.json`. Every dependency gets a verdict (alive, dormant, dying, dead) from public data: npm registry, deps.dev, OSV.dev. Dead ones get a tombstone showing death date, weekly downloads still haunting the ecosystem, and open advisories.
2. **Resurrect** – a Kiro CLI headless pipeline exhumes the package, reverse-writes a spec from the old code, modernizes it, and patches known advisories.
3. **Trial** – property-based tests run the corpse and the risen version side by side on generated inputs. Any behavioural difference is reported as a *possession*. Intended differences (a security fix) must be declared as an *exorcism* with a reason.
4. **Rise** – the output is a fork ready to publish and a pull request swapping the dependency in your repo.

## Status

Under construction for Kiroween 2026. The spec lives in [`.kiro/specs/revenant-core`](.kiro/specs/revenant-core); implementation follows its `tasks.md`.

## How this repo uses Kiro

| Kiro feature | Where | Role |
|---|---|---|
| Specs | `.kiro/specs/revenant-core/` | Requirements (EARS), design with correctness properties, task plan |
| Steering | `.kiro/steering/` | Product, tech, structure, testing, and git conventions |
| Hooks | `.kiro/hooks/` | Tests on save, spec traceability after each task, data-source scaffolding |
| Custom agents | `.kiro/agents/` | `coroner` (reverse-spec) and `necromancer` (modernize) run inside the product |
| MCP | `.kiro/settings/mcp.json` | Live library docs and registry lookups while building |
| Property-based testing | `src/**/*.property.test.ts` | Verdict engine invariants and the old-vs-new equivalence trial |
| Kiro CLI headless | `scripts/kiro-task.sh`, resurrection worker | Builds the project task by task; also the engine of the product |

## Development

```bash
npm install
npm test        # unit + property tests
npm run dev     # graveyard UI on http://localhost:3000
```

Implement the next spec task with Kiro:

```bash
scripts/kiro-task.sh 3      # runs task 3 from tasks.md headlessly
```

## License

[MIT](LICENSE)
