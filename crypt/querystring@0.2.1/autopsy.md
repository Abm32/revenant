# Autopsy: querystring@0.2.1

## Identity

- **Package name:** `querystring` (`package.json:2`)
- **Version:** `0.2.1` (`package.json:4`)
- **Entry points:**
  - `main`: `index.js` (`package.json:9`)
  - `module`: none declared
  - `exports`: none declared (no `exports` field)
  - `bin`: none declared
  - Types: `index.d.ts` (present alongside entry, not declared via a `types` field)
- **Resolved entry point:** `index.js` (CommonJS `main`).
- **Module format:** CommonJS. `index.js` uses `require(...)` and assigns to `exports.*`; `decode.js`/`encode.js` use `module.exports = function(...)` (`index.js:3-4`, `decode.js:34`, `encode.js:39`). Each file begins with `'use strict';`.
- **Declared engines:** `node: >=0.4.x` (`package.json:28`).
- **License:** MIT (`package.json:30`, `LICENSE`).

## Public API

The entry point `index.js` re-exports two underlying functions under two names each — four named exports total, all functions:

```js
exports.decode = exports.parse = require('./decode');
exports.encode = exports.stringify = require('./encode');
```
(`index.js:3-4`)

### `decode(qs, sep, eq, options)` (alias: `parse`) — arity 4

Defined in `decode.js:34`. Parses a URL query string into an object of key/value pairs.

- `qs` (string): the query string to parse.
- `sep` (string): pair delimiter, defaults to `'&'` (`decode.js:35`).
- `eq` (string): key/value delimiter, defaults to `'='` (`decode.js:36`).
- `options` (object): only `options.maxKeys` (number) is read by the code (`decode.js:47-50`). Documented `options.decodeURIComponent` in `decode.d.ts:7` is **not** honoured by this implementation — it always uses the global `decodeURIComponent` (`decode.js:67-68`).

Returns `Record<any, unknown>` per `decode.d.ts:19`; in practice an object whose values are strings or arrays of strings.

### `encode(obj, sep, eq, name)` (alias: `stringify`) — arity 4

Defined in `encode.js:39`. Serializes an object into a URL query string.

- `obj` (object): the object to serialize.
- `sep` (string): pair delimiter, defaults to `'&'` (`encode.js:40`).
- `eq` (string): key/value delimiter, defaults to `'='` (`encode.js:41`).
- `name` (any): fallback key used only when `obj` is not an object (`encode.js:57-59`).

Returns a `string` (`encode.d.ts:18`).

Signatures are corroborated by the type declarations `index.d.ts`, `decode.d.ts`, and `encode.d.ts`, where every parameter is marked optional (`?`).

## Behaviour (EARS)

### decode / parse

- WHEN `qs` is not a string or is the empty string THE PACKAGE SHALL return an empty object `{}` (`decode.js:38-40`).
- WHEN `sep` is falsy THE PACKAGE SHALL use `'&'` as the pair separator (`decode.js:35`).
- WHEN `eq` is falsy THE PACKAGE SHALL use `'='` as the key/value separator (`decode.js:36`).
- WHEN parsing each pair THE PACKAGE SHALL first replace every `'+'` with `'%20'` before decoding (`decode.js:54`, regexp defined at `decode.js:42`).
- WHEN a pair contains the `eq` separator THE PACKAGE SHALL split it into key = substring before the first `eq` and value = substring after it (`decode.js:56-60`).
- WHEN a pair contains no `eq` separator THE PACKAGE SHALL treat the whole token as the key and assign value `''` (`decode.js:61-64`).
- WHEN a key and value are extracted THE PACKAGE SHALL decode both with `decodeURIComponent` (`decode.js:67-68`).
- WHEN a key appears for the first time THE PACKAGE SHALL store its decoded value directly (`decode.js:71-72`).
- WHEN a key already maps to an array THE PACKAGE SHALL push the new value onto that array (`decode.js:73-74`).
- WHEN a key already maps to a non-array value THE PACKAGE SHALL replace it with a two-element array `[existing, new]` (`decode.js:75-76`).
- WHEN `options.maxKeys` is a number THE PACKAGE SHALL use it as the key limit; otherwise the limit defaults to 1000 (`decode.js:45-50`).
- WHEN `maxKeys > 0` and the number of pairs exceeds it THE PACKAGE SHALL parse only the first `maxKeys` pairs (`decode.js:52-53`).
- WHEN `maxKeys <= 0` THE PACKAGE SHALL impose no key-count limit (`decode.js:51-53`).
- WHEN `obj.hasOwnProperty` has been overridden on the accumulator THE PACKAGE SHALL still determine ownership correctly by calling `Object.prototype.hasOwnProperty` (`decode.js:28-32`, `71`).

### encode / stringify

- WHEN `sep` is falsy THE PACKAGE SHALL use `'&'` as the pair separator (`encode.js:40`).
- WHEN `eq` is falsy THE PACKAGE SHALL use `'='` as the key/value separator (`encode.js:41`).
- WHEN `obj` is `null` THE PACKAGE SHALL treat it as `undefined` (`encode.js:42-44`).
- WHEN `obj` is an object THE PACKAGE SHALL map each own enumerable key to `encodeURIComponent(key) + eq + encodeURIComponent(value)`, join pairs with `sep`, and drop empty pair-strings via `.filter(Boolean)` (`encode.js:46-56`).
- WHEN an object value is an array THE PACKAGE SHALL emit one `key=value` entry per array element, joined by `sep` (`encode.js:49-52`).
- WHEN `obj` is not an object and `name` is falsy THE PACKAGE SHALL return `''` (`encode.js:58`).
- WHEN `obj` is not an object and `name` is truthy THE PACKAGE SHALL return `encodeURIComponent(name) + eq + encodeURIComponent(obj)` (`encode.js:59-60`).
- WHEN serializing a primitive value THE PACKAGE SHALL coerce it with `stringifyPrimitive`: strings pass through, booleans become `'true'`/`'false'`, finite numbers stringify, and any other value (including non-finite numbers, `undefined`, objects) becomes `''` (`encode.js:25-37`).

### Error behaviour

- No `throw` statements exist in `decode.js` or `encode.js`; the package raises no errors of its own.
- The only runtime error path is indirect: `decodeURIComponent` (`decode.js:67-68`) throws a `URIError` on malformed percent-encoding (for example `'%'` or `'%E0%A4%A'`). This propagates uncaught out of `decode`.
- `encode` uses `encodeURIComponent`, which does not throw for the string inputs produced by `stringifyPrimitive`.

## Cause of death

- **Redundant with the platform.** `querystring` is a core Node.js module; this package is a userland mirror of an old core implementation ("Node's querystring module for all engines", `package.json:5`, `README.md`). The Node core `querystring` API itself is **legacy/deprecated** in favour of the WHATWG `URLSearchParams`, so code relying on this surface is building on a deprecated pattern.
- **Stale/abandoned maintenance.** The source files carry the Node core header and `'use strict'`-era idioms; the last substantive change was 2013 (`CHANGELOG.md` `[0.2.0] - 2013-02-21`), with only a "Maintenance update" in 2021 for 0.2.1. The README explicitly solicits help to continue evolving the package (`README.md`), signalling abandonment.
- **Documented-but-missing feature.** `decode.d.ts:7` documents `options.decodeURIComponent`, but `decode.js` never reads it — a latent discrepancy between the typed contract and behaviour.
- **Dead dependencies:** `devDependencies` only: `test ~0.x.0`, `retape ~0.x.0`, `tape ~0.1.5` (`package.json:21-25`) — ancient, unmaintained test tooling. No runtime dependencies, so no runtime dependency rot.
- **Node version assumption:** `engines.node >=0.4.x` (`package.json:28`). Relies only on `Object.keys`, `Array.isArray`, `Array.prototype.map/filter/join`, `encodeURIComponent`, `decodeURIComponent` — all available in modern Node, so it remains functional despite the ancient floor.
- **Known advisories:** No advisory evidence is present in the corpse (no lockfile, no security notes). None can be confirmed by reading alone — see Uncertainties.

## Uncertainties

- Whether any published security advisory exists for this package cannot be determined from the corpse (no network access, no advisory metadata in the source).
- The `test/` directory referenced by the `scripts` (`package.json:17-19`: `test/common-index.js`, `test/tap-index.js`) is **not present** in the corpse, so behaviour could not be cross-checked against the package's own tests — behaviour statements above are derived from source and type/README docs only.
- Precise iteration order of `encode` output depends on JS engine own-key ordering of the input object; for non-integer string keys it is insertion order in modern engines, but this is engine-governed rather than guaranteed by the package code.
- Exact `URIError` message text from `decodeURIComponent` on malformed input is engine-defined and not asserted by the package.
