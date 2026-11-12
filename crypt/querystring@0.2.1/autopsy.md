# Autopsy: querystring@0.2.1

## Identity

- **Package name:** `querystring`
- **Version:** `0.2.1`
- **Description:** "Node's querystring module for all engines."
- **Entry points:**
  - `main`: `index.js` (`package.json:9`)
  - `module`: not declared
  - `exports`: not declared (no `exports` field in `package.json`)
  - `bin`: none declared
- **Module format:** CommonJS. `index.js` uses `exports.x = require(...)` and `module.exports = function(...)` in `decode.js`/`encode.js`. No ESM/`import`/`export` in the runtime code. (`index.js:1-4`, `decode.js:25,34`, `encode.js:24,38`)
- **Declared engines:** `node: ">=0.4.x"` (`package.json`, `engines`)
- **License:** MIT (`package.json`, `LICENSE`)
- **TypeScript types:** `index.d.ts`, `decode.d.ts`, `encode.d.ts` ship with the package but are not referenced by a `types`/`typings` field in `package.json`.

## Public API

The resolved entry point `index.js` re-exports two implementation modules under four names (two pairs of aliases):

| Export name | Alias of | Underlying module | Signature (as observed) |
|---|---|---|---|
| `decode` | — | `./decode` | `(qs?: string, sep?: string, eq?: string, options?: { maxKeys?: number }) => object` |
| `parse` | `decode` | `./decode` | same as `decode` |
| `encode` | — | `./encode` | `(obj?, sep?: string, eq?: string, name?) => string` |
| `stringify` | `encode` | `./encode` | same as `encode` |

Source of aliasing: `index.js:3-4`
```js
exports.decode = exports.parse = require('./decode');
exports.encode = exports.stringify = require('./encode');
```

### `decode` / `parse` — parse a query string into an object
- Declared signature `(qs, sep, eq, options)` (`decode.js:34`).
- Returns a plain object mapping decoded keys to decoded values.
- `options.maxKeys` (number) limits how many pairs are parsed (`decode.js:40-43`).
- Type doc also advertises `options.decodeURIComponent` (`decode.d.ts:7,15-17`), but the code never reads it — see Uncertainties / Cause of death.

### `encode` / `stringify` — serialize an object into a query string
- Declared signature `(obj, sep, eq, name)` (`encode.js:38`).
- Returns a string (`encode.js:40-58`).

## Behaviour

EARS statements derived from code and docs. Line citations are to files under `corpse/`.

### decode / parse (`decode.js`)
- WHEN `sep` is falsy (omitted/empty) THE PACKAGE SHALL use `'&'` as the pair separator. (`decode.js:35`)
- WHEN `eq` is falsy (omitted/empty) THE PACKAGE SHALL use `'='` as the key/value separator. (`decode.js:36`)
- WHEN `qs` is not a string OR `qs` has length `0` THE PACKAGE SHALL return an empty object `{}`. (`decode.js:38-40`)
- WHEN parsing each pair THE PACKAGE SHALL replace every `'+'` with `'%20'` before decoding. (`decode.js:36,50`)
- WHEN a pair contains `eq` THE PACKAGE SHALL split the substring before the first `eq` as the key and the remainder as the value. (`decode.js:52-55`)
- WHEN a pair does not contain `eq` THE PACKAGE SHALL treat the whole substring as the key and use `''` as the value. (`decode.js:56-59`)
- WHEN a key or value is extracted THE PACKAGE SHALL decode it with `decodeURIComponent`. (`decode.js:61-62`)
- WHEN a key appears once THE PACKAGE SHALL store its value directly. (`decode.js:64-65`)
- WHEN a key already maps to an array THE PACKAGE SHALL push the new value onto that array. (`decode.js:66-67`)
- WHEN a key already maps to a non-array value THE PACKAGE SHALL replace it with a two-element array `[existing, new]`. (`decode.js:68-69`)
- WHEN `options.maxKeys` is a number THE PACKAGE SHALL use it as the key limit instead of the default `1000`. (`decode.js:41-43`)
- WHEN the effective `maxKeys` is greater than `0` AND the number of pairs exceeds it THE PACKAGE SHALL parse only the first `maxKeys` pairs. (`decode.js:46-49`)
- WHEN the effective `maxKeys` is less than or equal to `0` THE PACKAGE SHALL parse all pairs without limit. (`decode.js:47`, comment `decode.js:46`)
- WHEN `obj.hasOwnProperty` is overridden on the parsed object THE PACKAGE SHALL still detect existing keys correctly by using `Object.prototype.hasOwnProperty.call`. (`decode.js:29-31`, used at `decode.js:64`)

### encode / stringify (`encode.js`)
- WHEN `sep` is falsy (omitted/empty) THE PACKAGE SHALL use `'&'` as the pair separator. (`encode.js:39`)
- WHEN `eq` is falsy (omitted/empty) THE PACKAGE SHALL use `'='` as the key/value separator. (`encode.js:40`)
- WHEN `obj` is `null` THE PACKAGE SHALL treat it as `undefined`. (`encode.js:41-43`)
- WHEN `obj` is an object (and not null) THE PACKAGE SHALL map each own enumerable key to `encodeURIComponent(key) + eq + encodeURIComponent(value)` and join the parts with `sep`. (`encode.js:45-57`)
- WHEN a value is an array THE PACKAGE SHALL emit one `key=value` pair per array element, joined with `sep`. (`encode.js:48-52`)
- WHEN a serialized key/value pair is an empty string THE PACKAGE SHALL drop it from the output (via `.filter(Boolean)`). (`encode.js:56`)
- WHEN `obj` is not an object AND `name` is falsy THE PACKAGE SHALL return `''`. (`encode.js:59`)
- WHEN `obj` is not an object AND `name` is truthy THE PACKAGE SHALL return `encodeURIComponent(name) + eq + encodeURIComponent(obj)`. (`encode.js:60-61`)
- WHEN serializing a primitive that is a string THE PACKAGE SHALL use it verbatim. (`encode.js:26-27`)
- WHEN serializing a boolean THE PACKAGE SHALL emit `'true'` or `'false'`. (`encode.js:29-30`)
- WHEN serializing a number THE PACKAGE SHALL emit the number if finite, otherwise `''`. (`encode.js:32-33`)
- WHEN serializing any other type (undefined, object nested value, symbol, function, bigint) THE PACKAGE SHALL emit `''`. (`encode.js:35-36`, default case)

### Error behaviour
- Neither `decode.js` nor `encode.js` contains an explicit `throw` statement. No input validation errors are raised by this package's own code.
- `decode` calls `decodeURIComponent` on key/value substrings (`decode.js:61-62`); a malformed percent sequence (e.g. `"%E0%A4%A"` or a lone `%`) will cause `decodeURIComponent` to throw a `URIError`. This throw originates in the host runtime, not in the package code, but it is reachable through normal `decode` input.
- `encode` calls `encodeURIComponent` (`encode.js:46,50,55,61`); for well-typed inputs these do not throw. `encodeURIComponent` throws a `URIError` only on lone surrogate code points in a string.

## Cause of death

- **Maintenance status:** The last release (`0.2.1`, 2021-02-15) was explicitly a "Maintanance update" (`CHANGELOG.md`). The README itself solicits help for "evolution of this package" and points to an open issue, indicating the author stepped back from active development.
- **Redundant with core:** The package is a userland copy of Node's built-in `querystring` module ("Node's querystring module for all engines"). Node core later deprecated `querystring` in favour of the WHATWG `URLSearchParams` API (`querystring` is "Legacy" in current Node docs). The whole package's reason to exist — shimming core for old/browser engines — is largely obsolete now that `URLSearchParams` is widely available.
- **Documented-but-dead option:** `decode.d.ts` and the README-style JSDoc advertise an `options.decodeURIComponent` hook, but `decode.js` hard-codes the global `decodeURIComponent` and never reads `options.decodeURIComponent` (`decode.js:34-70`). This is a behavioural gap between the published types and the runtime.
- **Encoding option gap:** `encode.js` hard-codes the global `encodeURIComponent` with no override hook, unlike later Node core versions which accept an `options.encodeURIComponent`.
- **Dead dependencies (dev only):** `devDependencies` reference `test ~0.x.0`, `retape ~0.x.0`, and `tape ~0.1.5` (`package.json`) — all very old/abandoned test tooling. These are not runtime dependencies; there are no runtime `dependencies`.
- **Missing test suite:** `package.json` `scripts.test` runs `node ./test/common-index.js` and `node ./test/tap-index.js`, but no `test/` directory is present in the corpse. The referenced tests cannot be executed from this package as shipped.
- **Node version assumptions:** `engines.node: ">=0.4.x"`. The code relies on `Array.isArray` (`decode.js:66`, `encode.js:48`), `Object.keys` (`encode.js:45`), and `Array.prototype.map/filter` — all available from Node 0.4+. No modern syntax (no arrow functions, no `const`/`let`, no template literals) is used, consistent with the "all engines" goal.
- **No known CVE evidence in the corpse:** Nothing in the shipped files evidences a specific advisory. Node core historically had a `querystring`-related DoS fixed by `maxKeys` (CVE class), and this package already implements the `maxKeys` default of `1000` (`decode.js:40`), so that mitigation is present.

## Uncertainties

Items that could not be determined by reading the corpse alone (no network, no execution):

- **`options.decodeURIComponent`:** Published types promise it; the code ignores it. Whether downstream consumers depend on this advertised-but-unimplemented behaviour is unknown.
- **Test suite behaviour:** The `test/` directory referenced by `scripts.test` is absent from the package, so the author's own intended test assertions could not be read or run.
- **Exact `decode`/`encode` output parity with the specific Node core version this was forked from:** cannot be confirmed without the upstream source; only this corpse's own behaviour is documented above.
- **Published advisory status on the npm registry** (deprecation flags, security advisories): not checkable offline.
- **AMD loader support:** `CHANGELOG.md` (0.0.3) mentions AMD support was added, but the current `index.js` is plain CommonJS with no AMD/UMD wrapper, so AMD support appears to have been dropped by 0.2.1. Not independently verifiable beyond the shipped code.
- **Return type of `decode` for duplicate keys** is dynamic (`string | string[]` per key); the `.d.ts` declares `Record<any, unknown>`, so static typing does not capture the array-on-duplicate behaviour.
