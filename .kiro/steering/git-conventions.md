# Git conventions

## Branches

- `main` is always green (tests pass, app builds). No direct feature work on `main`.
- One branch per spec task or focused change, named `<type>/<short-kebab-description>`:
  - `feat/verdict-engine`, `fix/osv-timeout`, `docs/spec-revenant-core`, `chore/kiro-hooks`, `test/trial-properties`
- Every branch reaches `main` through a GitHub pull request: push the branch, `gh pr create` with a conventional title, a list of changes and the `Spec-Task` reference, then `gh pr merge --merge`. Never merge locally. Keep merged branches on GitHub.

## Commits

- Conventional Commits: `<type>(<scope>): <summary>`
  - Types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `ci`, `style`, `perf`
  - Scopes: `verdict`, `sources`, `scan`, `ui`, `trial`, `worker`, `mcp`, `kiro`, `spec`
- Summary in imperative mood, lower case, no trailing period, 72 characters or fewer.
- Small commits: one logical change each. A test and the code it covers may share a commit; unrelated files may not.
- When a commit completes a spec task, add a trailer: `Spec-Task: revenant-core#<task number>`.
- Never commit secrets, `.env` files, `node_modules`, or `.morgue/`.
- Never add `.kiro` to `.gitignore`.

## Forbidden without explicit human approval

- `git push --force` on `main`
- `npm publish`
- Opening pull requests against third-party repositories
