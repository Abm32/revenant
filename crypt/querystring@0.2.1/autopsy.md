# Autopsy: querystring@0.2.1

## Identity

- **Package name:** `querystring`
- **Version:** `0.2.1`
- **Description:** "Node's querystring module for all engines." (`package.json:5`)
- **Entry points:**
  - `main`: `index.js` (`package.json:9`)
  - `module`: not declared
  - `exports`: not declared (no `exports` field in `package.json`)
  - `bin`: none declared
- **Resolved entry point:** `index.js`
- **Module format:** CommonJS. `index.js` uses `require(...)` and `exports.*` assignments (`index.js:3-4`); sub-modules use `module.exports = function(...)` (`decode.js:38`, `encode.js:38`). The `'use strict'` pragma is present in all three JS files.
- **TypeScript typings:** Hand-written `.d.ts` files present (`index.d.ts`, `decode.d.ts`, `encode.d.ts`) but there is no `types`/`typings` field in `package.json`.
- **Declared engines:** `node >=0.4.x` (`package.json:28`).
- **License:** MIT (`package.json`, `LICENSE`). Decode/encode source files carry the Joyent/Node contributors MIT header (`decode.js:1-21`, `encode.js:1-21`).

## Public API

All exports are reachable from `index.js`:

```js
exports.decode = exports.parse = require('./decode');   // index.js:3
exports.encode = exports.stringify = require('./encode'); // index.js:4
```

So there are two distinct underlying functions, each exposed under two names.

### `decode(qs, sep, eq, options)` — also exported as `parse`

Source: `decode.js:38`. Signature as observed: `function(qs, sep, eq, options)` (arity 4).

- `qs` — URL query string to parse (`decode.d.ts` `@param qs`).
- `sep` — pair separator, defaults to `'&'` (`decode.js:39`).
- `eq` — key/value separator, defaults to `'='` (`decode.js:40`).
- `options` — object; only `options.maxKeys` (number) is read (`decode.js:47-50`). The `.d.ts` also documents `options.decodeURIComponent`, but **the code never reads it** — decoding is always done with the global `decodeURIComponent` (`decode.js:66-67`).

Returns: a plain object (`Record<any, unknown>` per `decode.d.ts`) mapping decoded keys to decoded string values, or arrays of strings for repeated keys (`decode.js:69-75`).

### `encode(obj, sep, eq, name)` — also exported as `stringify`

Source: `encode.js:38`. Signature as observed: `function(obj, sep, eq, name)` (arity 4).

- `obj` — object to serialize (`encode.d.ts` `@param obj`).
- `sep` — pair separator, defaults to `'&'` (`encode.js:39`).
- `eq` — key/value separator, defaults to `'='` (`encode.js:40`).
- `name` — fallback key used only when `obj` is not an object (`encode.js:58-60`).

Returns: a query string (`string` per `encode.d.ts`).

## Behaviour (EARS)

### decode / parse

- WHEN `qs` is not a string OR is an empty string THE PACKAGE SHALL return an empty object `{}`. (`decode.js:42-44`)
- WHEN `sep` is falsy THE PACKAGE SHALL use `'&'` as the pair separator. (`decode.js:39`)
- WHEN `eq` is falsy THE PACKAGE SHALL use `'='` as the key/value separator. (`decode.js:40`)
- WHEN parsing each pair THE PACKAGE SHALL first replace every `'+'` with `'%20'` before locating the `eq` delimiter. (`decode.js:46,58`)
- WHEN a pair contains the `eq` substring THE PACKAGE SHALL split the pair at the first occurrence into key and value; otherwise THE PACKAGE SHALL treat the whole token as the key with an empty-string value. (`decode.js:60-66`)
- WHEN a key and value are extracted THE PACKAGE SHALL decode each with the global `decodeURIComponent`. (`decode.js:66-67`)
- WHEN a decoded key has not been seen THE PACKAGE SHALL store its value directly. (`decode.js:69-70`)
- WHEN a decoded key is seen again and its stored value is already an array THE PACKAGE SHALL push the new value onto that array. (`decode.js:71-72`)
- WHEN a decoded key is seen a second time THE PACKAGE SHALL convert the stored value into a two-element array `[old, new]`. (`decode.js:73-74`)
- WHEN `options.maxKeys` is a number THE PACKAGE SHALL use it as the key limit; otherwise THE PACKAGE SHALL default the limit to 1000. (`decode.js:48-50`)
- WHEN the limit is greater than 0 and the number of pairs exceeds it THE PACKAGE SHALL parse only the first `maxKeys` pairs. (`decode.js:52-56`)
- WHEN `options.maxKeys` is less than or equal to 0 THE PACKAGE SHALL impose no limit on the number of parsed keys. (`decode.js:54`)
- WHEN a stored key equals a shadowed `hasOwnProperty` THE PACKAGE SHALL still behave correctly, because membership is checked via `Object.prototype.hasOwnProperty.call`. (`decode.js:25-27,69`)

Error behaviour (decode): WHEN a token's key or value contains a malformed percent-encoding (e.g. `%E0%A4%A`) THE PACKAGE SHALL throw a `URIError`, because `decodeURIComponent` throws on invalid input (`decode.js:66-67`). No other errors are thrown by this function.

### encode / stringify

- WHEN `sep` is falsy THE PACKAGE SHALL use `'&'` as the pair separator. (`encode.js:39`)
- WHEN `eq` is falsy THE PACKAGE SHALL use `'='` as the key/value separator. (`encode.js:40`)
- WHEN `obj` is `null` THE PACKAGE SHALL treat it as `undefined`. (`encode.js:41-43`)
- WHEN `obj` is an object THE PACKAGE SHALL map each own enumerable key to `encodeURIComponent(key) + eq + encodeURIComponent(value)` and join the entries with `sep`. (`encode.js:45-57`)
- WHEN a value is an array THE PACKAGE SHALL emit one `key=value` entry per array element, joined by `sep`. (`encode.js:48-52`)
- WHEN an entry stringifies to an empty string THE PACKAGE SHALL drop it via `.filter(Boolean)` before joining. (`encode.js:56`)
- WHEN serializing a primitive value THE PACKAGE SHALL stringify a string as itself, a boolean as `'true'`/`'false'`, a finite number as its decimal form, and anything else (non-finite number, undefined, null, object-typed handled above) as an empty string. (`encode.js:25-36`)
- WHEN `obj` is not an object and `name` is falsy THE PACKAGE SHALL return an empty string. (`encode.js:59`)
- WHEN `obj` is not an object and `name` is truthy THE PACKAGE SHALL return a single `encodeURIComponent(name) + eq + encodeURIComponent(obj)` pair. (`encode.js:60-61`)

Error behaviour (encode): no explicit `throw`. `Object.keys` throws a `TypeError` only on `null`/`undefined`, but those are routed to the non-object branch, so normal inputs do not throw. (`encode.js:41-61`)

## Cause of death

- **Dormant, not broken.** The package is a verbatim backport of Node's legacy (pre-WHATWG) `querystring` module, frozen as a standalone npm package. The last publish (0.2.1) was 2021-02-15 and was only a "Maintenance update" (`CHANGELOG.md`).
- **Stale `engines`:** declares `node >=0.4.x` (`package.json:28`), a Node version line from ~2011. The code itself relies only on `Array.isArray`, `Object.keys`, `Object.prototype.hasOwnProperty`, `encodeURIComponent`/`decodeURIComponent`, and `String.prototype.substr` — all long-available, so it runs on modern Node despite the ancient engines claim.
- **Deprecated API usage:** uses `String.prototype.substr` (`decode.js:62-63`), which is a legacy/deprecated (Annex B) method, though still functional.
- **Shadowing / redundancy with the platform:** the package name collides with Node's built-in `querystring` module, which is itself marked "Legacy" (deprecated in favor of `URLSearchParams`) in modern Node docs. The README defers entirely to Node's docs.
- **`.d.ts` drift (latent defect):** `decode.d.ts` documents an `options.decodeURIComponent` hook, but `decode.js` never reads it — the typings promise behaviour the code does not implement.
- **No runtime dependencies:** `dependencies` is absent; `devDependencies` reference very old, unmaintained test tooling (`test ~0.x.0`, `retape ~0.x.0`, `tape ~0.1.5`) (`package.json:16-20`). These are dev-only and do not affect runtime.
- **No known advisory evidence** is present in the shipped files (no `npm audit` data, no advisory references).

## Uncertainties

- The exact list of function exports and their arities was **not** provided in this prompt's ground-truth section. I derived the four exports (`decode`, `parse`, `encode`, `stringify`) and arity 4 each by reading `index.js`, `decode.js`, and `encode.js`. If the ground-truth export list differs, `surface.json` must be reconciled to it.
- Test directory (`test/`) referenced by `package.json` scripts (`./test/common-index.js`, `./test/tap-index.js`) is **not present** in the unpacked corpse, so no behaviour could be confirmed from the package's own tests — all EARS statements above are derived from source and the README/`.d.ts`.
- Whether published npm tarballs differed from this unpacked snapshot (e.g. included `test/`) cannot be determined without network access, which is prohibited.
- `options.decodeURIComponent`: documented in `decode.d.ts` but unused in code; whether a consumer relied on it cannot be determined by reading. The trial should treat the global `decodeURIComponent` as the only decoder.
