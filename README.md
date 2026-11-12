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

## MCP server

Revenant ships an MCP server (stdio) so a Kiro agent can ask whether a dependency is dead while you code. It exposes two tools, both backed by the same pure library the web app uses:

| Tool | Input | Returns |
|---|---|---|
| `revenant_verdict` | `{ name, range }` | the verdict (`alive`/`dormant`/`dying`/`dead`) and the reasons behind it |
| `revenant_scan` | `{ path }` | the full graveyard for a local `package.json`, one verdict per dependency |

A failed call returns an MCP error result describing the problem; the server keeps running.

Run it directly:

```bash
npm run mcp     # starts the stdio server (JSON-RPC on stdout, logs on stderr)
```

It is already registered for this workspace in [`.kiro/settings/mcp.json`](.kiro/settings/mcp.json):

```json
{
  "mcpServers": {
    "revenant": {
      "command": "node",
      "args": ["scripts/mcp.mjs"],
      "disabled": false,
      "autoApprove": ["revenant_verdict", "revenant_scan"]
    }
  }
}
```

## Status

Live: **https://revenant-fawn.vercel.app**

Both specs are implemented. Three real resurrections are in [`crypt/`](crypt): `querystring@0.2.1`, `flatten@1.0.3`, and `querystringify@0.0.4` (advisory GHSA-hxcm-v35h-mg2x fixed and checked against upstream). The deployed site scans and serves trial reports; resurrections run locally with `kiro-cli`.

## How this repo uses Kiro

Full write-up: [docs/KIRO_USAGE.md](docs/KIRO_USAGE.md).

| Kiro feature | Where | Role |
|---|---|---|
| Specs | `.kiro/specs/revenant-core/`, `.kiro/specs/revenant-hardening/` | Requirements (EARS), design with correctness properties, task plan |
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
