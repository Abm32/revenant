# Autopsy: querystringify

## Identity

- **Package name:** `querystringify`
- **Version:** `0.0.4`
- **Entry points:**
  - `main`: `index.js` (`corpse/package.json:4`)
  - `module`: not declared
  - `exports`: not declared
  - `bin`: not declared
- **Module format:** CommonJS. Uses `'use strict'` and assigns to `exports.stringify` / `exports.parse` (`corpse/index.js:1`, `corpse/index.js:57-58`). No ESM syntax.
- **Declared engines:** none declared in `package.json`.

## Public API

Two functions are exported from `index.js`.

### `parse(query)` — exported as `exports.parse` (`corpse/index.js:58`)

- **Implementation:** `function querystring(query)` (`corpse/index.js:11`).
- **Signature:** `parse(query: string): object`.
- **Behaviour:** Parses a query string into a plain object using the regex `/([^=?&]+)=?([^&]*)/g`, decoding each key and value with `decodeURIComponent` (`corpse/index.js:12`, `corpse/index.js:24`).

### `stringify(obj, prefix)` — exported as `exports.stringify` (`corpse/index.js:57`)

- **Implementation:** `function querystringify(obj, prefix)` (`corpse/index.js:38`).
- **Signature:** `stringify(obj: object, prefix?: string): string`.
- **Behaviour:** Serializes an object's own enumerable keys into a `key=value&...` string, encoding keys and values with `encodeURIComponent` (`corpse/index.js:46`). The optional `prefix` is prepended; omitted/falsy prefix defaults to `''`, and a non-string prefix is replaced by `'?'` (`corpse/index.js:39`, `corpse/index.js:44`).

## Behaviour (EARS)

- WHEN `parse` is given a query string THE PACKAGE SHALL return a plain object mapping each decoded key to its decoded value, iterating via `RegExp.exec` on `/([^=?&]+)=?([^&]*)/g` until it returns `null` (`corpse/index.js:12`, `corpse/index.js:19-22`).
- WHEN a key or value in the query string is URL-encoded THE PACKAGE SHALL decode it with `decodeURIComponent` before storing it in the result (`corpse/index.js:24`).
- WHEN a key appears in the query string with no `=value` THE PACKAGE SHALL store an empty string for that key, because the second capture group `([^&]*)` matches empty (`corpse/index.js:12`).
- WHEN `parse` is given an empty string or a string with no matchable pairs THE PACKAGE SHALL return an empty object `{}` (`corpse/index.js:13`, `corpse/index.js:26`).
- WHEN `stringify` is called with an object THE PACKAGE SHALL include only the object's own properties, guarded by `Object.prototype.hasOwnProperty` (`corpse/index.js:45`), joining `encodeURIComponent(key)+'='+encodeURIComponent(value)` pairs with `&` (`corpse/index.js:46`, `corpse/index.js:50`).
- WHEN `stringify` is called without a `prefix` (or a falsy one) THE PACKAGE SHALL use `''` as the prefix (`corpse/index.js:39`).
- WHEN `stringify` is called with a `prefix` that is not a string THE PACKAGE SHALL replace it with `'?'` (`corpse/index.js:44`).
- WHEN `stringify` produces at least one pair THE PACKAGE SHALL return `prefix + pairs.join('&')`; WHEN it produces no pairs THE PACKAGE SHALL return the empty string `''` regardless of prefix (`corpse/index.js:50`).

### Error behaviour

- `parse` calls `decodeURIComponent`, which throws a `URIError` ("URI malformed") when the query contains an invalid percent-escape such as `%` or `%E0%A4%A` (`corpse/index.js:24`). No `try/catch` is present.
- `stringify` calls `encodeURIComponent`, which throws a `URIError` when a value is a lone surrogate code point (`corpse/index.js:46`).
- `parse` does not null-check `query`; passing `undefined` coerces to the string `"undefined"` via the regex engine rather than throwing. Passing `null` likewise. No explicit argument validation exists in either function.

## Cause of death

- **Deprecated APIs used:** none. The code uses only standard ECMAScript / global functions (`decodeURIComponent`, `encodeURIComponent`, `RegExp.exec`, `Object.prototype.hasOwnProperty`).
- **Dead dependencies:** no runtime dependencies. `devDependencies` are pinned to old majors (`assume@1.4.x`, `istanbul@0.4.x`, `mocha@2.4.x`, `pre-commit@1.1.x`), none of which affect runtime behaviour.
- **Known advisories:** the historically reported prototype-pollution class of issues affects `parse` because keys like `__proto__` are written directly onto the result object via `result[decodeURIComponent(part[1])] = ...` with no own-key guard (`corpse/index.js:24`). No lockfile or advisory metadata is present in the corpse to confirm a specific CVE, so this is an observation from the code, not a cited advisory.
- **Node.js version assumptions:** no `engines` field. Relies only on globals available since very old Node versions; no modern syntax. Effectively runs on any Node that supports `decodeURIComponent`/`encodeURIComponent` (all of them).

## Uncertainties

- The ground-truth export list was not restated inline in the prompt. I described both function exports found in the entry point (`stringify`, `parse`); if the trial's loaded list differs, this must be reconciled.
- No `test.js` is present in the corpse (referenced by `package.json` scripts but absent), so behaviour statements are derived only from code and the version/metadata, not from the package's own tests.
- No README is present in the corpse, so no documentation-sourced behaviour could be cited.
- The exact set of inputs that trigger `URIError` from the decode/encode calls depends on the host engine's implementation; the general conditions are documented above but the precise boundary is engine-defined.
