# Autopsy: flatten@1.0.3

## Identity

- Package name: `flatten` (corpse/package.json:1)
- Version: `1.0.3` (corpse/package.json:2)
- Entry points:
  - `main`: not declared. Node resolves the default `index.js`. (corpse/package.json — no `main` field; corpse/index.js present)
  - `module`: not declared.
  - `exports`: not declared.
  - `bin`: not declared.
- Resolved entry point: `index.js`
- Module format: CommonJS (`module.exports = function ...`) (corpse/index.js:1)
- Declared engines: none (no `engines` field in corpse/package.json)

## Public API

The module's entire public surface is a single value assigned to `module.exports`.

### `module.exports` — `flatten(list, depth)`

- Signature as observed in code: `function flatten(list, depth)` (corpse/index.js:1)
- Under the ground-truth loader, the CommonJS default export is reported as `default` with arity `2`.
- Documented signature in README: `flatten(list)` and `flatten(list, depth)` (corpse/README.md:9, corpse/README.md:16)
- Parameters:
  - `list`: the (possibly nested) array to flatten. Required. Treated as an array — `.reduce` is invoked on it (corpse/index.js:16) and `.map` for the depth-0 path (corpse/index.js:7).
  - `depth`: optional maximum nesting depth to flatten. When omitted or not a `number`, it defaults to `Infinity` (corpse/index.js:2).
- Return value: a new array. With default/Infinity depth, fully flattened to non-array items; with a finite depth, flattened only to that many levels (corpse/index.js:16-24, corpse/README.md:16-20).

## Behaviour

- WHEN `depth` is omitted or is not of type `number` THE PACKAGE SHALL treat the depth as `Infinity`. (corpse/index.js:2)
- WHEN `depth` resolves to a falsy value (`0`) AND `list` is an array THE PACKAGE SHALL return a shallow copy of `list` without flattening. (corpse/index.js:4-8)
- WHEN `depth` resolves to a falsy value (`0`) AND `list` is not an array THE PACKAGE SHALL return `list` unchanged. (corpse/index.js:4-10)
- WHEN `depth` is positive THE PACKAGE SHALL recursively flatten nested arrays, descending only while the current nesting level `d` is less than `depth`. (corpse/index.js:12-23)
- WHEN an element is an array AND the current level `d` is less than `depth` THE PACKAGE SHALL recurse into that element and concatenate its flattened contents. (corpse/index.js:18-19)
- WHEN an element is not an array OR the current level `d` has reached `depth` THE PACKAGE SHALL append the element as-is. (corpse/index.js:20-22)
- WHEN called with a non-nested array THE PACKAGE SHALL return an equivalent flat array, e.g. `flatten([1,2,3]) == [1,2,3]`. (corpse/test.js:7)
- WHEN called with a finite `depth` of `2` on `[1,[2,[3,[4,[5]]]]]` THE PACKAGE SHALL return `[1,2,3,[4,[5]]]`. (corpse/test.js:10, corpse/README.md:16-20)
- Error behaviour: the function throws no errors of its own. WHEN `list` is a non-array with a positive effective `depth` THE PACKAGE SHALL throw a `TypeError` because `list.reduce` is not a function (implicit from corpse/index.js:16; no explicit guard exists).

## Cause of death

- No deprecated APIs are used; the code relies only on `Array.isArray`, `Array.prototype.reduce`, `Array.prototype.map`, and `Array.prototype.concat`, all stable.
- Dead dependencies: none — `dependencies`, `devDependencies`, and `optionalDependencies` are all empty (corpse/package.json).
- Known advisories: none visible in the corpse's own files.
- Node.js version assumptions: none declared; the code is ES5 and runs on any modern Node.js. The package is "Maintained for legacy compatibility" (corpse/package.json:3), and native `Array.prototype.flat` (Node 11+) renders this utility largely obsolete, which is the practical cause of abandonment.

## Uncertainties

- No `main` field is declared; `index.js` is assumed via Node's default resolution. The ground-truth loader confirms a single `default` export of arity 2, consistent with this assumption.
- The exact TypeError-on-non-array behaviour is inferred from `.reduce` usage, not from an explicit test case in corpse/test.js.
- Behaviour for non-integer finite `depth` values (e.g. `1.5`) is not tested or documented; it follows from the `d < depth` comparison but is unverified by the corpse's own tests.
