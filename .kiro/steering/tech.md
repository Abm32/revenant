# Tech stack

- **Runtime:** Node.js 22, TypeScript strict mode, ESM.
- **Web:** Next.js (App Router) with React and Tailwind CSS. Deployed on Vercel.
- **Tests:** Vitest. Property-based tests use `fast-check`.
- **Resurrection worker:** a Node script (`src/worker/`) that shells out to `kiro-cli chat --no-interactive`. It runs locally or in GitHub Actions, never inside a Vercel function.
- **Storage:** no database. Finished resurrections are JSON records committed under `crypt/`. The web app reads them at build time.
- **Package manager:** npm.

## External data sources (all public)

| Source | Used for |
|---|---|
| npm registry (`registry.npmjs.org`) | versions, publish times, `deprecated` flag, license, tarball URL |
| npm downloads API (`api.npmjs.org`) | weekly downloads |
| OSV.dev (`api.osv.dev/v1/querybatch`) | open advisories per package version |
| deps.dev API | source repository link and project metadata |
| GitHub REST API | repository `archived` flag (server-side token in `GITHUB_TOKEN`) |

Before relying on a field from any of these APIs, check the live response or current documentation. Do not assume field names from memory.

## Rules

- Prefer the standard library and platform features over new dependencies. Use global `fetch`; do not add an HTTP client.
- Every network call goes through one module in `src/lib/sources/` and has a timeout and a typed result. Failures degrade to "unknown", never to a wrong verdict.
- Logic that decides anything (verdicts, license gate, diff classification) is a pure function with no I/O, so it can be property-tested.
- Secrets come from environment variables. Never commit `.env` files. `.env.example` lists names only.
- Untrusted code (corpse and risen packages) executes only in a child process with a timeout, never in the web server process.
- Do not publish to npm, push to remotes, or open pull requests from code unless the caller passed an explicit opt-in.
