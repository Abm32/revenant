# Autopsy: flatten

## Identity

- **Package name:** `flatten`
- **Version:** `1.0.3`
- **Entry points:**
  - `main`: not declared in `package.json`; Node falls back to the default `index.js`.
  - `module`: absent.
  - `exports`: absent.
  - `bin`: absent.
- **Module format:** CommonJS. `index.js` assigns `module.exports = function flatten(...)`.
- **Declared engines:** none (`package.json` has no `engines` field).

## Public API

The module's export is a single function; the loader reports it under two names
(`default` and `module.exports`) that both reference this one function.

### `flatten(list, depth)`

Observed signature (`corpse/index.js:1`):

```js
module.exports = function flatten(list, depth)
```

- **`list`** — the value to flatten. The code calls `list.reduce(...)`
  (`corpse/index.js:17`) and `list.map(...)` on the zero-depth array branch
  (`corpse/index.js:6`), so `list` is expected to be an array.
- **`depth`** — optional maximum recursion depth. When it is not a number it is
  replaced by `Infinity` (`corpse/index.js:2`).
- **Returns:** a new array containing the elements of `list` with nested arrays
  flattened down to `depth` levels. README (`corpse/README.md:5-30`) documents
  the full-depth and depth-limited forms.

## Behaviour

EARS statements derived from code, tests, and README:

- WHEN `depth` is omitted or is not of type `number` THE PACKAGE SHALL treat the
  depth as `Infinity` and flatten all nesting levels.
  (`corpse/index.js:2`; README example `flatten([1,[2,3],...])` →
  `[1..10]`, `corpse/README.md:11-23`)
- WHEN `depth` is `0` (falsy) AND `list` is an array THE PACKAGE SHALL return a
  shallow copy of `list` with no flattening applied.
  (`corpse/index.js:4-7`; test case `[[1,[2,3]],[1,[2,3]],0]`,
  `corpse/test.js:6`)
- WHEN `depth` is `0` (falsy) AND `list` is not an array THE PACKAGE SHALL return
  `list` unchanged. (`corpse/index.js:8`)
- WHEN `depth` is a positive number THE PACKAGE SHALL recurse into nested arrays
  only while the current nesting level is less than `depth`, leaving deeper
  arrays intact. (`corpse/index.js:17-24`; test case
  `[[1,[2,[3,[4,[5]]]]],[1,2,3,[4,[5]]],2]`, `corpse/test.js:10`; README example
  `flatten([1,[2,[3,[4,[5]]]]],2)` → `[1,2,3,[4,[5]]]`,
  `corpse/README.md:25-30`)
- WHEN `list` contains only non-array items THE PACKAGE SHALL return a copy with
  the same items. (test case `[[1,2,3],[1,2,3]]`, `corpse/test.js:7`)
- WHEN `list` mixes scalars and nested arrays THE PACKAGE SHALL preserve element
  order while concatenating flattened sub-arrays in place.
  (`corpse/index.js:18-22`; test cases `corpse/test.js:8-9`)

### Error behaviour

- No errors are thrown explicitly. When `depth` is truthy and non-zero and
  `list` has no `.reduce` method (for example `list` is not an array), the
  runtime throws a `TypeError` from `list.reduce(...)` (`corpse/index.js:17`).
  The zero-depth branch (`corpse/index.js:4-9`) does not trigger this because it
  guards with `Array.isArray`.

## Cause of death

- **Deprecated APIs used:** none. The implementation uses `Array.isArray`,
  `Array.prototype.reduce`, `Array.prototype.map`, and `Array.prototype.concat`,
  all standard and current.
- **Dead dependencies:** none. `dependencies`, `devDependencies`, and
  `optionalDependencies` are all empty (`corpse/package.json`). The test uses
  only built-in `util` and `assert`.
- **Known advisories:** no evidence of an advisory in the packaged files.
- **Node.js version assumptions:** none declared. `Array.isArray`, `reduce`,
  `map`, and `concat` are available in all maintained Node versions, so there is
  no version floor beyond very old engines.
- **Abandonment signal:** description states "Maintained for legacy
  compatibility" and native `Array.prototype.flat`/`flatMap` (Node 11+) now
  cover this functionality, making the package effectively obsolete rather than
  broken.

## Uncertainties

- The ground-truth loader reports two export names, `default` and
  `module.exports`. Both reference the single function defined in `index.js`; I
  cannot tell from the source alone whether a loader interop layer synthesized
  the `default` alias. Their behaviour is identical because they are the same
  function object.
- README license says "MIT/X11" while `LICENSE` and `package.json` say MIT; this
  is a labeling discrepancy, not a behavioural one.
- Behaviour for non-array `list` with a non-zero `depth` is not covered by the
  package's own tests; the `TypeError` conclusion is inferred from the
  `list.reduce` call site, not from an observed test.
