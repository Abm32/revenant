# Resurrection: flatten@1.0.3

## Summary

`flatten` is a single-function CommonJS package that flattens nested arrays to
an optional depth. The corpse has no dependencies, uses no deprecated Node.js
APIs, and carries no known security advisory. Its "cause of death" (per the
autopsy) is obsolescence: `Array.prototype.flat` now covers the common case
natively. The risen package therefore makes no behavioural change — it is
resurrected for correctness, metadata hygiene, and Node.js 22 compatibility.

## What changed

- **`package.json`**
  - Added `"main": "index.js"` and an `"exports"` map (`"." -> "./index.js"`).
    The corpse declared neither; Node fell back to default resolution. Declaring
    them explicitly is the only change and does not alter the resolved entry
    point or the CommonJS format — `require('flatten')` still returns the same
    single function.
  - Added `"engines": { "node": ">=22" }` to document the supported runtime.
  - Reformatted for readability and removed the stray
    `"npm vs. BOM = Unexpected token"` key (a non-standard note, not an export
    or behaviour). All functional metadata — name, version, author,
    contributors, license, repository, bugs, homepage, scripts — is unchanged.
- **`index.js`**
  - Added `'use strict';` and explanatory comments.
  - Changed `typeof depth == 'number'` to `typeof depth === 'number'` (strict
    equality). This is observationally identical: `typeof` always returns a
    string, so loose and strict comparison against the string `'number'` can
    never differ.
  - The flattening algorithm (reduce + concat, with the depth-0 shallow-copy
    branch and the non-array passthrough) is preserved **exactly**. It was not
    replaced with `Array.prototype.flat`, because native `flat` drops holes in
    sparse arrays and would change observable behaviour. See the equivalence
    note below.
- **`test.js`, `README.md`, `LICENSE`** — preserved verbatim.

## Behaviour preservation (rule 1)

The one public export — the default `flatten(list, depth)` function — keeps its
name, arity (2), return values, and thrown error class (`TypeError` for a
non-array `list` with non-zero depth, raised by `list.reduce`). A direct
corpse-vs-risen comparison over 17 inputs, including every edge case the autopsy
flagged as uncertain, reported **0 differences**:

- `depth === 0` returns a shallow copy of an array, or a non-array value
  unchanged.
- Non-numeric `depth` (`undefined`, `null`, `'x'`) is treated as `Infinity`.
- `NaN` and negative depths behave identically to the corpse.
- Sparse arrays (with holes) flatten identically.
- Non-array `list` with non-zero depth throws `TypeError` in both.

The package's own test suite passes on the risen code with no modification.

## Dependencies replaced

None. The corpse had no runtime, dev, or optional dependencies, and the risen
package adds none. It uses only the Node.js standard library / core `Array`
methods.

## Advisories addressed

The sole source of truth is `advisories-input.json` in the working directory.
It reads `{ "known": true, "advisories": [] }` — advisory data was available
and lists **zero** advisories for this version. Accordingly:

- `risen/advisories.json` is an empty array `[]`. Rule 4a requires exactly one
  entry per supplied advisory id; zero ids are supplied, so there are zero
  entries. No advisory id is invented or reasoned about.
- `risen/exorcisms.json` is an empty array `[]`. No security or correctness fix
  changes observable behaviour, so there is nothing to declare and no
  difference is being hidden.

## Could not modernize / notes

- The implementation is intentionally **not** rewritten on top of
  `Array.prototype.flat`. Doing so would be the natural modernization, but
  native `flat` removes holes from sparse arrays while the corpse preserves
  them via `reduce`/`concat`. Rewriting would therefore violate rule 1 for
  sparse inputs. The original algorithm is kept to guarantee byte-for-byte
  equivalence.
- The corpse's upstream repository (`mk-pmb/flatten-js`) was not contacted
  (no network access beyond the npm registry, and no install was needed since
  there are zero dependencies). Any upstream advisory status could not be
  verified from the corpse alone; none is present in the materials provided.

## Verification performed

- `node ./test.js` under Node v22.22.2 with `--throw-deprecation`: all tests
  pass, no deprecation warnings from the package's own code.
- Equivalence harness comparing `corpse/index.js` and `risen/index.js` over 17
  inputs (normal, edge, and error cases): 0 differences.
