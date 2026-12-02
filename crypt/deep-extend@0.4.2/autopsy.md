# Autopsy: deep-extend@0.4.2

Sources read: `corpse/package.json`, `corpse/index.js`, `corpse/lib/deep-extend.js`, `corpse/README.md`, `corpse/CHANGELOG.md`. The corpse contains no tests. `package.json:59-62` publishes only `lib/deep-extend.js` and `index.js`, and `CHANGELOG.md:7` says test code was removed from the npm package in v0.4.1. Behaviour statements therefore come from code and README only.

## Identity

| Field | Value | Source |
|---|---|---|
| name | `deep-extend` | package.json:2 |
| version | `0.4.2` | package.json:5 |
| main | `lib/deep-extend.js` | package.json:43 |
| module | not declared | package.json |
| exports | not declared | package.json |
| bin | not declared | package.json |
| Root file | `index.js` re-exports `./lib/deep-extend` (not referenced by `main`) | index.js:1 |
| Module format | CommonJS (`module.exports`), strict mode | lib/deep-extend.js:28, :82 |
| engines | `node >=0.12.0`, `iojs >=1.0.0` | package.json:44-47 |
| License | MIT | package.json:4 |
| Runtime dependencies | none | package.json (only `devDependencies`, lines 51-54) |

## Public API

The module exports a single function, assigned at lib/deep-extend.js:82 (`var deepExtend = module.exports = function (/*obj_1, [obj_2], [obj_N]*/) {`). No properties are attached to it. `index.js:1` re-exports the same function.

### `deepExtend(target, ...sources)`

- Declared formal parameters: none. The function reads `arguments` (lib/deep-extend.js:83-93), so `Function.length` is 0. The documented signature is `obj_1, [obj_2], [obj_N]` (lib/deep-extend.js:82 comment, :80).
- Returns: the mutated first argument, or `false` (lib/deep-extend.js:84, :88, :143; doc comment :76).
- Mutates the first argument in place. To clone without mutating sources, pass `{}` first (lib/deep-extend.js:78-80).
- README usage: README.md:49 (`deepExtend(obj1, obj2);`).

Internal helpers (`isSpecificValue` :30, `cloneSpecificValue` :38, `deepCloneArray` :55) are not exported.

## Behaviour

### Argument handling

- WHEN called with zero arguments, THE PACKAGE SHALL return `false`. (lib/deep-extend.js:83-84)
- WHEN the first argument's `typeof` is not `"object"` (string, number, boolean, undefined, function, symbol, bigint), THE PACKAGE SHALL return `false`. (lib/deep-extend.js:83-84)
- WHEN called with exactly one argument whose `typeof` is `"object"` (including `null` and arrays), THE PACKAGE SHALL return that same argument unchanged. (lib/deep-extend.js:87-88)
- WHEN a source argument (position 2 or later) is not of `typeof` `"object"`, is `null`, or is an array, THE PACKAGE SHALL skip it silently. (lib/deep-extend.js:99-101)
- WHEN several sources are given, THE PACKAGE SHALL apply them left to right, so later sources overwrite earlier ones. (lib/deep-extend.js:93, :97)
- WHEN processing a source object, THE PACKAGE SHALL visit only its own enumerable string keys (`Object.keys`). Symbol keys and inherited properties are ignored. (lib/deep-extend.js:104)
- WHEN the first argument is an array and a source is a plain object, THE PACKAGE SHALL write the source's keys onto the array as properties. Only sources are rejected for being arrays. (lib/deep-extend.js:83, :99)

### Per-key rules (in order of precedence)

- WHEN a source value is strictly identical (`===`) to the target object, THE PACKAGE SHALL skip that key. (lib/deep-extend.js:109-110)
- WHEN a source value is not an object or is `null` (primitive, `undefined`, function), THE PACKAGE SHALL assign it directly. An explicit `undefined` source value overwrites the target's value with `undefined`. (lib/deep-extend.js:116-117; README.md:43 `g: (void 0)` produces `g: undefined` at README.md:60)
- WHEN a source value is an array, THE PACKAGE SHALL replace the target value with a deep clone of that array. Arrays are not merged element-wise. (lib/deep-extend.js:121-122; README.md:46 and :65 `j: [3, 4]` replaces `j: [1, 2]` from README.md:32)
- WHEN a source value is a `Buffer`, THE PACKAGE SHALL assign a new `Buffer` of the same length with copied bytes. (lib/deep-extend.js:39-42, :126-127)
- WHEN a source value is a `Date`, THE PACKAGE SHALL assign `new Date(val.getTime())`. (lib/deep-extend.js:43-44, :126-127)
- WHEN a source value is a `RegExp`, THE PACKAGE SHALL assign `new RegExp(val)`. (lib/deep-extend.js:45-46, :126-127; README.md:44, :63)
- WHEN a source value is any other object and the target's current value is not an object, is `null`, or is an array, THE PACKAGE SHALL assign a fresh deep copy `deepExtend({}, val)`. (lib/deep-extend.js:131-132; README.md:26 `d.b: []` becomes the object from README.md:38, shown at README.md:57)
- WHEN a source value is any other object and the target's current value is a non-null, non-array object, THE PACKAGE SHALL merge recursively into the existing target object and keep its identity. This also applies when the target's value is a `Date`, `RegExp` or `Buffer`: the plain-object source is merged into it rather than replacing it. (lib/deep-extend.js:136-137; README.md:27 and :39 merge to `c: { test1: 123, test2: 222 }` at README.md:58)
- WHEN the target has keys that no source mentions, THE PACKAGE SHALL leave them untouched. (README.md:22 and :53 `a: 1`)
- WHEN a source value is a non-plain object other than Buffer/Date/RegExp/Array (for example a `Map`, `Set`, or a class instance), THE PACKAGE SHALL copy only its own enumerable keys into a plain object `{}`. Prototype and internal slots are lost. (lib/deep-extend.js:131-132, :104)

### Array cloning

- WHEN deep-cloning an array, THE PACKAGE SHALL clone nested arrays recursively, clone `Buffer`/`Date`/`RegExp` items, deep-copy other object items via `deepExtend({}, item)`, and copy primitives and `null` as-is. (lib/deep-extend.js:55-71)
- WHEN deep-cloning a sparse array, THE PACKAGE SHALL leave holes as holes, because `forEach` skips them. The clone's `length` equals the index of the last present element plus one, so trailing holes are dropped. (lib/deep-extend.js:56-69)
- WHEN deep-cloning an array, THE PACKAGE SHALL NOT copy non-index own properties of the array. (lib/deep-extend.js:57)

### Error behaviour

- WHEN the first argument is `null` and a later source object has at least one own enumerable key, THE PACKAGE SHALL throw a `TypeError` when it reads `target[key]` on `null`. `typeof null === 'object'` passes the guard at :83. (lib/deep-extend.js:83, :105)
- WHEN the first argument is `null` and no source contributes a key, THE PACKAGE SHALL return `null`. (lib/deep-extend.js:143)
- WHEN the first argument is frozen or has a non-writable property that a source overwrites, THE PACKAGE SHALL throw a `TypeError`, because the module runs in strict mode. (lib/deep-extend.js:28, :117 and similar assignments)
- WHEN a source contains a reference cycle other than a direct reference to the target, THE PACKAGE SHALL recurse without limit, which ends in a `RangeError` (stack overflow). Only `val === target` is guarded. (lib/deep-extend.js:109, :132, :137, :66)
- `cloneSpecificValue` throws `new Error('Unexpected situation')` for an unsupported value (lib/deep-extend.js:47-48). Every caller checks `isSpecificValue` first (:63-64, :125-126), so this throw cannot be reached through the public API.
- Invalid first arguments never throw. They return `false` (lib/deep-extend.js:83-84).

### Security-relevant behaviour

- WHEN a source object has an own key `__proto__` whose value is a plain object (as `JSON.parse('{"__proto__": {...}}')` produces), THE PACKAGE SHALL read `target.__proto__`, which for an ordinary target is `Object.prototype`, and merge the value into it recursively. This pollutes the global prototype. (lib/deep-extend.js:104-105, :136-137)
- The package has no filtering of the `__proto__`, `constructor` or `prototype` keys anywhere in the code. (lib/deep-extend.js:104-139)

## Cause of death

- **Deprecated API:** `new Buffer(val.length)` (lib/deep-extend.js:40). The `Buffer()` constructor is deprecated in Node.js (DEP0005) and emits a runtime deprecation warning on modern Node when called from outside `node_modules`.
- **Prototype pollution:** see the security-relevant behaviour above. I believe this was reported as a public advisory against deep-extend before 0.5.1, but nothing in the corpse confirms an advisory ID or range (see Uncertainties).
- **Dead dependencies:** no runtime dependencies. Dev dependencies `mocha ^2.2.1` and `should ^5.2.0` (package.json:51-54) are many majors behind. `scripts.test` invokes `./node_modules/.bin/mocha` (package.json:49), and the declared `test/` directory (package.json:57) is not shipped.
- **Node.js version assumptions:** `engines.node >=0.12.0` and `iojs >=1.0.0` (package.json:44-47). The code is ES5 (`var`, `arguments`, `Array.prototype.slice.call`, `forEach`). It assumes the global `Buffer` exists (lib/deep-extend.js:32, :39), so it is Node-only and fails in a browser without a polyfill when it reaches `instanceof Buffer`.
- **Metadata staleness:** legacy `licenses` array (package.json:17-22) and a `git://` repository URL (package.json:25). `index.js` ships but `main` bypasses it (package.json:43).
- **Doc and code drift:** the doc comment says it returns `false` for an "incorrect type" (lib/deep-extend.js:76), but `null` is accepted as a target and then throws. The comment also misspells "Extening" (:74). There is an unused variable `clone` (:95).

## Uncertainties

- **Export names.** The harness lists two function exports, `default/0` and `module.exports/0`. Both refer to the single function assigned at lib/deep-extend.js:82 (the CommonJS default and the `module.exports` value itself). `surface.json` lists both with arity 0 and no params, as the harness requires.
- **Variadic surface.** `Function.length` is 0, so `surface.json` must list zero params, but the real use takes a target plus N sources. A trial that only calls it with no arguments exercises just the `return false` path (lib/deep-extend.js:83-84). The merge behaviour above is therefore **unverified** by the trial unless the harness generates variadic calls on its own.
- **Advisory details.** The advisory ID, severity and affected range for the prototype pollution cannot be read from the corpse, and I was not allowed to fetch them.
- **`new RegExp(val)` details.** Whether `lastIndex` is reset and how flags are copied on the declared minimum engine (Node 0.12, pre-ES2015) cannot be determined by reading.
- **Behaviour of `new Buffer(n)` on the trial's Node version.** On recent Node it is zero-filled and warns. On Node before 8 it was uninitialized memory, which the copy overwrites in full here. The exact warning text and whether it fires inside `node_modules` were not checked.
- **No original tests.** No test evidence exists for edge cases such as cycles, getters on sources, or non-plain source objects. Those statements follow from reading the code only. Nothing was executed.
