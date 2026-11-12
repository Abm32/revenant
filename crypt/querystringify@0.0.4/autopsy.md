# Autopsy: querystringify@0.0.4

## Identity

- **Package name:** `querystringify`
- **Version:** `0.0.4`
- **Entry points:**
  - `main`: `index.js` (`corpse/package.json:5`)
  - `module`: not declared
  - `exports`: not declared (legacy package, pre-`exports`-field era)
  - `bin`: not declared (library only, no CLI)
- **Module format:** CommonJS. The file opens with `'use strict';` and attaches to `exports.stringify` / `exports.parse` (`corpse/index.js:1`, `corpse/index.js:56-57`).
- **Declared engines:** none. `package.json` has no `engines` field (`corpse/package.json`).

## Public API

Two functions are reachable from the entry point `index.js`:

### `stringify(obj, prefix)` — `exports.stringify` (`corpse/index.js:56`)

Defined as `function querystringify(obj, prefix)` (`corpse/index.js:40`).

- `obj: Object` — the object to serialize into a query string.
- `prefix: String` *(optional)* — a prefix string prepended to the output; defaults to `''` and is coerced to `'?'` when a non-string is supplied.
- **Returns:** `String` — the serialized query string (`corpse/index.js:52`).

### `parse(query)` — `exports.parse` (`corpse/index.js:57`)

Defined as `function querystring(query)` (`corpse/index.js:11`).

- `query: String` — the query string to parse.
- **Returns:** `Object` — a flat map of decoded key/value pairs (`corpse/index.js:33`).

## Behaviour (EARS)

### parse

- WHEN `parse` is called with a `key=value` query string THE PACKAGE SHALL return an object mapping each decoded key to its decoded value, iterating via the regex `/([^=?&]+)=?([^&]*)/g` (`corpse/index.js:12`, `corpse/index.js:24-28`).
- WHEN a pair appears as a bare key with no `=` THE PACKAGE SHALL set that key to the empty string, because the value capture group `([^&]*)` matches nothing (`corpse/index.js:12`, `corpse/index.js:27`).
- WHEN keys or values contain percent-encoded sequences THE PACKAGE SHALL decode them with `decodeURIComponent` before storing them (`corpse/index.js:27`).
- WHEN the query string contains a leading `?` THE PACKAGE SHALL skip it, because `?` is excluded from the key character class `[^=?&]+` (`corpse/index.js:12`).
- WHEN `parse` is called with an empty string or a string containing no matchable token THE PACKAGE SHALL return an empty object `{}` (`corpse/index.js:13`, `corpse/index.js:24-30`).
- WHEN a value contains a percent sequence that is not valid UTF-8 (e.g. `%`) THE PACKAGE SHALL throw a `URIError` from `decodeURIComponent` (`corpse/index.js:27`).

### stringify

- WHEN `stringify` is called with an object THE PACKAGE SHALL return a string of `encodeURIComponent(key)=encodeURIComponent(value)` pairs joined by `&`, iterating only own enumerable properties (`hasOwnProperty` guard) (`corpse/index.js:48-50`, `corpse/index.js:43`).
- WHEN the object has no own enumerable properties THE PACKAGE SHALL return the empty string `''`, ignoring any prefix (`corpse/index.js:52`).
- WHEN `prefix` is a string THE PACKAGE SHALL prepend it to the non-empty result (`corpse/index.js:41`, `corpse/index.js:52`).
- WHEN `prefix` is omitted (falsy) THE PACKAGE SHALL default it to the empty string, producing no prefix (`corpse/index.js:41`).
- WHEN `prefix` is supplied but is not of type `string` (and is truthy) THE PACKAGE SHALL coerce it to `'?'` (`corpse/index.js:46`).
- WHEN a value is a non-string (number, boolean, null, nested object) THE PACKAGE SHALL coerce it via `encodeURIComponent`'s string conversion (e.g. objects become `[object Object]`) (`corpse/index.js:49`).

## Cause of death

- **Abandonment / version:** this is `0.0.4`, a very early release. The package was superseded by later `querystringify` majors (1.x/2.x) that added array handling, `stringify` prefix safety, and prototype-pollution hardening in `parse`.
- **Dead dependencies:** no runtime dependencies. `devDependencies` pin old majors: `mocha@2.4.x`, `istanbul@0.4.x`, `assume@1.4.x`, `pre-commit@1.1.x` (`corpse/package.json:34-39`). These are test-only and do not affect runtime behaviour.
- **Known advisory evidence:** `parse` writes directly to `result[decodeURIComponent(part[1])]` with no guard against `__proto__`/`constructor`/`prototype` keys (`corpse/index.js:27`). This is the prototype-pollution class of issue that later versions of `querystringify` explicitly fixed. No advisory file is present in the corpse, but the code pattern is the evidence.
- **Node.js version assumptions:** relies on global `encodeURIComponent`/`decodeURIComponent` and `Object.prototype.hasOwnProperty` only; runs on essentially any Node version. No `engines` constraint.

## Uncertainties

- No `README` is present in the corpse, so documented (as opposed to code-observed) behaviour could not be cross-checked. All EARS statements above are derived from code.
- No `test.js` is present in the corpse, though `package.json:7` references `mocha test.js`. The package's own test expectations could not be read; behaviour statements rely solely on the implementation.
- Behaviour of `stringify` for nested objects / array values is inferred from `encodeURIComponent` string coercion, not from tests. Exact round-trip guarantees between `stringify` and `parse` for non-string values are not asserted by any observable spec in the corpse.
