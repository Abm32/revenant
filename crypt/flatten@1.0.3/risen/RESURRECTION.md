# Resurrection: flatten@1.0.3

## Summary

`flatten` is a one-function CommonJS utility that flattens nested arrays. Its
"cause of death" (per `autopsy.md`) is obsolescence, not breakage: it uses only
current standard-library array methods and has no dependencies. Native
`Array.prototype.flat` (Node 11+) now covers the common case, but `flatten`'s
depth semantics differ from `flat` in edge cases (see below), so the resurrection
preserves the original algorithm rather than delegating to `flat`.

Rule 1 (behaviour is sacred) dominates here. Because `advisories-input.json`
supplies no advisories, there is no sanctioned reason to change any observable
behaviour, so `risen/` reproduces the corpse exactly on every input.

## What changed

### `index.js` — syntax-only modernization, behaviour unchanged
- `var` → `const` for the two local bindings; `== 'number'` → `=== 'number'`
  (safe: `typeof` always yields a string, so loose and strict equality agree).
- Added `'use strict';` and clarifying comments.
- The control flow, the `depth = (typeof depth === 'number') ? depth : Infinity`
  normalization, the `!depth` shallow-copy branch, and the `_flatten` reducer are
  preserved exactly. A differential fuzz run of 612 input combinations (varied
  lists and depths, including `NaN`, negative, fractional, `Infinity`, string,
  object, and `null` depths; lists containing `__proto__`, `constructor`,
  `prototype`, `toString`, `valueOf`, `hasOwnProperty`; non-array `list` values;
  and 0/1/3-argument calls) found zero differences between corpse and risen,
  covering both return values and thrown error classes.

### `package.json` — explicit module format and engines
- Added `"type": "commonjs"`. This is required for correctness in this
  repository, not cosmetic: the repository root `package.json` declares
  `"type": "module"`, which makes every `.js` file ESM by default. The corpse
  survives only because `corpse/package.json` exists without a `type` field
  (defaulting to CommonJS and halting the upward lookup). `risen/` must ship its
  own `package.json` with `"type": "commonjs"` so that `require()` keeps working
  (rule 2) and the ESM default does not leak in.
- Added `"main": "index.js"`, making explicit the entry point the corpse left to
  Node's default resolution.
- Added `"engines": { "node": ">=22" }` to pin the supported runtime (rule 2).
  The corpse declared no engines; this adds a floor without a behavioural effect.
- Removed the non-standard `"npm vs. BOM = Unexpected token"` key (a comment hack
  in the original manifest). It carried no runtime meaning.
- Did **not** add an `"exports"` field. The corpse had none, so adding one would
  shrink the resolvable surface (e.g. `require('flatten/index.js')` would stop
  working). Leaving it off keeps resolution identical to the corpse.
- No dependencies were added or removed. The corpse had none.

### Files copied unchanged
- `LICENSE` — byte-for-byte identical (rule 5). No copyright notices altered and
  no new author added.
- `README.md` — copied unchanged, including the original "MIT/X11" license label
  (a pre-existing labeling discrepancy with `LICENSE`/`package.json`, noted in
  `autopsy.md`; not a behavioural issue, so left as the maintainer wrote it).
- `test.js` — copied unchanged and still passes on the risen code (rule 6). No
  test was deleted or weakened.

## Dependencies replaced

None. The corpse declared empty `dependencies`, `devDependencies`, and
`optionalDependencies`, and its test uses only the built-in `util` and `assert`
modules. No third-party dependency was added.

## Advisories

`advisories-input.json` has `"known": true` and an **empty** `advisories` array
(and empty `oracleSources`). There is therefore no advisory id to address.
`risen/advisories.json` is an empty JSON array, matching exactly the zero ids
supplied. No advisory outside that file was considered. Because no security fix
was applied, no behaviour changed for a security reason, so there is no
`exorcisms.json` (an exorcism would require a real, witnessed behavioural
difference, and there is none).

## Could not modernize / deliberately not changed

- The algorithm was intentionally **not** rewritten to use
  `Array.prototype.flat`. `flat` differs from this package on the edge cases the
  corpse supports: a non-number `depth` becomes `Infinity` here (not `1`); `NaN`
  depth takes the shallow-copy branch here; negative and fractional depths follow
  this reducer's `d < depth` rule; and calling with a non-array `list` and a
  truthy depth throws a `TypeError` from `list.reduce`, which `flat` would not
  reproduce. Preserving the reducer keeps all of these identical to the corpse.
- The "MIT/X11" vs "MIT" label mismatch between `README.md` and
  `LICENSE`/`package.json` was left as-is to avoid editing the original license
  text or the maintainer's README.
