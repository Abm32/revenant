# Autopsy: flatten@1.0.3

## Identity

- Package name: `flatten`
- Version: `1.0.3`
- Entry points:
  - `main`: not declared in `package.json`; Node resolves to the default `index.js` (`corpse/index.js`).
  - `module`: not declared.
  - `exports`: not declared.
  - `bin`: not declared.
- Module format: CommonJS. The entry assigns a single function to `module.exports` (`corpse/index.js:1`).
- Declared engines: none (`package.json` has no `engines` field).

## Public API

The package exports exactly one value: a single function assigned directly to
`module.exports`. In CommonJS-interop terms this is the "default" export.

### `default` — `flatten(list, depth)`

- Source: `corpse/index.js:1`.
- Arity: 2.
- Signature (observed): `flatten(list: Array, depth?: number): Array`
- Parameters:
  - `list` — the array to flatten. Consumed via `list.reduce(...)` and
    `Array.isArray(item)` (`corpse/index.js:17`, `:19`). Required.
  - `depth` — optional maximum nesting depth to flatten. Normalized at
    `corpse/index.js:2`: `depth = (typeof depth == 'number') ? depth : Infinity;`
    When omitted or not a number it defaults to `Infinity` (flatten fully).
- Return: a new array. The implementation builds results with `reduce` +
  `concat` starting from `[]`, so the input is not mutated (`corpse/index.js:17-24`).
- Documented behaviour (README): "flatten arrays of arrays ... into a single
  array of non-arrays", with an optional depth argument (`corpse/README.md:3`,
  example block `corpse/README.md:9-27`).

## Behaviour (EARS)

- WHEN called with a nested array and no `depth` argument THE PACKAGE SHALL
  recursively flatten the array to arbitrary depth, producing a single array of
  non-array items. (`corpse/index.js:2` defaults depth to `Infinity`;
  `corpse/index.js:17-24` recurses; README example `corpse/README.md:9-20`; test
  cases `corpse/test.js:6-8`.)

- WHEN called with a numeric `depth` argument of `n` THE PACKAGE SHALL flatten
  only up to `n` levels of nesting, leaving deeper nested arrays intact.
  (`corpse/index.js:20` compares `d < depth`; README example
  `corpse/README.md:21-26` shows `flatten([1,[2,[3,[4,[5]]]]], 2)`; test
  `corpse/test.js:9` expects `flatten([1,[2,[3,[4,[5]]]]], 2) == [1,2,3,[4,[5]]]`.)

- WHEN called with `depth === 0` THE PACKAGE SHALL perform no flattening:
  if `list` is an array it SHALL return a shallow copy of `list`
  (`list.map(function(i){ return i; })`), otherwise it SHALL return `list`
  unchanged. (`corpse/index.js:4-9`; test `corpse/test.js:5` expects
  `flatten([1,[2,3]], 0) == [1,[2,3]]`.)

- WHEN called with a `depth` argument that is not a number (including `undefined`)
  THE PACKAGE SHALL treat it as `Infinity` and flatten fully.
  (`corpse/index.js:2`.)

- WHEN called with a non-zero, non-numeric-ignored depth and `list` is an array
  THE PACKAGE SHALL return a new array and SHALL NOT mutate the input array,
  because results are accumulated from a fresh `[]` via `concat`.
  (`corpse/index.js:17-24`.)

### Error behaviour

- WHEN called with a `list` whose top level is not an array and `depth` is
  non-zero (so the `_flatten` branch runs) THE PACKAGE SHALL throw a `TypeError`,
  because `list.reduce` is invoked and non-array values (e.g. `undefined`,
  `null`, numbers, plain objects without `reduce`) have no `reduce` method.
  (`corpse/index.js:17`.) No explicit `throw` statements exist in the source;
  all errors are runtime `TypeError`s from calling `.reduce`/`.concat` on
  unsupported values.
- WHEN called with `depth === 0` and a non-array `list` THE PACKAGE SHALL NOT
  throw; it returns `list` as-is (`corpse/index.js:4-8`).

## Cause of death

- No external dependencies (`dependencies`, `devDependencies`,
  `optionalDependencies` all empty in `package.json`), so no dead or vulnerable
  transitive dependencies.
- No deprecated Node.js APIs are used; the code relies only on
  `Array.isArray`, `Array.prototype.reduce`, `Array.prototype.map`, and
  `Array.prototype.concat`, all stable.
- `Array.prototype.flat` / `Array.prototype.flat(Infinity)` (Node 11+ / ES2019)
  now covers this functionality natively, making the package effectively
  obsolete ("Maintained for legacy compatibility" per `package.json`
  description). This is the practical cause of abandonment rather than a
  security advisory.
- No declared `engines`; the syntax (ES5: `var`, function expressions) runs on
  any modern Node.js. No Node version assumption beyond ES5 `Array.isArray`
  support (Node 0.x+).
- No known advisory is evidenced in the corpse itself (no lockfile, no audit
  artifacts present).

## Uncertainties

- `main`/`module`/`exports`/`engines` are not declared; the entry point is
  inferred as `index.js` by Node's default resolution. The ground-truth loader
  confirms the resolved entry and that it exports one function of arity 2.
- Behaviour for exotic `list` inputs (array-like objects, iterables that are not
  arrays, sparse arrays) is not exercised by the package's own tests; inferred
  only from the use of `Array.isArray` + `reduce`. The depth-0 branch's
  `Array.isArray` guard is the only explicit handling of non-arrays.
- The homepage/repository (`mk-pmb/flatten-js`) was not fetched (no network
  access); its live maintenance status and any upstream advisories could not be
  verified from the corpse.
