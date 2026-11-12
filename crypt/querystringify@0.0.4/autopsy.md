# Autopsy: querystringify@0.0.4

## Identity

- **Package name:** `querystringify`
- **Version:** `0.0.4`
- **Entry points:**
  - `main`: `index.js` (package.json:5)
  - `module`: none declared
  - `exports`: none declared (legacy package, pre-dates the `exports` field)
  - `bin`: none declared
- **Module format:** CommonJS. `index.js` opens with `'use strict';` and attaches exports via `exports.stringify` / `exports.parse` (index.js:1, index.js:58–59).
- **Declared engines:** none. The `package.json` has no `engines` field.

## Public API

Reachable from the resolved entry point `index.js`:

### `parse(query)`
- Declared in code as `function querystring(query)` and re-exported as `exports.parse` (index.js:11, index.js:59).
- **Signature (observed):** `parse(query: string): Object`
- **Arity:** 1
- JSDoc: `@param {String} query` → `@returns {Object}` (index.js:6–8).

### `stringify(obj, prefix)`
- Declared in code as `function querystringify(obj, prefix)` and re-exported as `exports.stringify` (index.js:40, index.js:58).
- **Signature (observed):** `stringify(obj: Object, prefix?: string): string`
- **Arity:** 2
- JSDoc: `@param {Object} obj`, `@param {String} prefix Optional prefix`, `@returns {String}` (index.js:34–37).

## Behaviour (EARS)

### parse
- WHEN `parse` is given a query string THE PACKAGE SHALL iterate matches of the regex `/([^=?&]+)=?([^&]*)/g` and build a result object, assigning `decodeURIComponent(value)` to `decodeURIComponent(key)` for each match (index.js:12, index.js:22–25).
- WHEN a key appears in the query but has no `=` or an empty value THE PACKAGE SHALL set that key to the empty string, because the value capture group `([^&]*)` matches empty (index.js:12, index.js:24).
- WHEN the query string contains no parseable pairs (e.g. empty string) THE PACKAGE SHALL return an empty object `{}` (index.js:13, the loop never assigns).
- WHEN a key or value is percent-encoded THE PACKAGE SHALL decode it via `decodeURIComponent` (index.js:24).
- WHEN a key or value contains a malformed percent sequence (e.g. `%`, `%zz`) THE PACKAGE SHALL throw `URIError` because `decodeURIComponent` throws on invalid input (index.js:24; standard `decodeURIComponent` behaviour).
- WHEN the same key appears more than once THE PACKAGE SHALL keep the last occurrence, because assignment overwrites earlier keys (index.js:24).

### stringify
- WHEN `prefix` is omitted THE PACKAGE SHALL treat it as `''` via `prefix = prefix || ''`, so no prefix character is prepended (index.js:41).
- WHEN `prefix` is provided but is not a string THE PACKAGE SHALL replace it with `'?'` via `if ('string' !== typeof prefix) prefix = '?'` (index.js:48). Note: because `prefix || ''` runs first (index.js:41), falsy non-string values such as `0`, `false`, `null`, `undefined`, `NaN` become `''` (a string) and are therefore left as `''` rather than becoming `'?'`; only truthy non-string values (e.g. `1`, `true`, `{}`, `[]`) become `'?'`.
- WHEN the object has own enumerable properties THE PACKAGE SHALL build `encodeURIComponent(key)+'='+encodeURIComponent(obj[key])` pairs joined by `&` (index.js:50–53).
- WHEN the object has own enumerable properties THE PACKAGE SHALL prepend `prefix` to the joined pairs and return the result (index.js:55).
- WHEN the object has no own enumerable properties (empty object) THE PACKAGE SHALL return the empty string `''`, ignoring any prefix (index.js:55, `pairs.length ? ... : ''`).
- WHEN iterating the object THE PACKAGE SHALL skip inherited (prototype-chain) properties, because it guards each key with `Object.prototype.hasOwnProperty.call(obj, key)` (index.js:3, index.js:51).
- WHEN a value is a non-string (number, boolean, object) THE PACKAGE SHALL coerce it to string via `encodeURIComponent`, which calls `String(value)` internally (e.g. an object becomes `[object%20Object]`) (index.js:52).

## Cause of death

- **Abandoned / superseded:** This is `0.0.4`, a very early release. The package was later rewritten (the maintained line uses a different API shape and adds options). This exact version is effectively abandoned.
- **Deprecated APIs:** None used. `decodeURIComponent` / `encodeURIComponent` / `Object.prototype.hasOwnProperty` are all current standard globals.
- **Dead dependencies:** No runtime `dependencies`. `devDependencies` (`assume@1.4.x`, `istanbul@0.4.x`, `mocha@2.4.x`, `pre-commit@1.1.x`) are old and unmaintained but do not affect runtime behaviour.
- **Known advisories:** No advisory evidence is visible in the corpse itself (no lockfile, no runtime deps). None can be confirmed by reading.
- **Node.js version assumptions:** None declared (`engines` absent). The code is plain ES5 CommonJS and runs on any modern Node.

## Uncertainties

- No README or `test.js` is present in the corpse (only `package.json`, `LICENSE`, `index.js`), so behaviour is derived solely from source code. The documented `test`/`watch`/`coverage` scripts reference a `test.js` that is not shipped in this tarball; their assertions could not be consulted.
- `decodeURIComponent` / `encodeURIComponent` throwing on malformed input is standard-runtime behaviour, inferred rather than observed in a test here.
- Behaviour for keys that collide with the regex's excluded characters (`=`, `?`, `&`) inside values is bounded by the regex `([^&]*)`; edge cases involving stray `?` mid-string were not exhaustively traced.
