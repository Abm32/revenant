# Autopsy: querystring@0.2.1

## Identity

- **Package name:** `querystring`
- **Version:** `0.2.1`
- **Entry points:**
  - `main`: `index.js` (`corpse/package.json:8`)
  - `module`: not declared
  - `exports`: not declared (no `exports` field in `package.json`)
  - `bin`: none
- **Module format:** CommonJS. `index.js` uses `require`/`module.exports`/`exports` (`corpse/index.js:3-4`). Each leaf module assigns `module.exports = function(...)` (`corpse/encode.js:34`, `corpse/decode.js:33`). TypeScript declaration files (`index.d.ts`, `encode.d.ts`, `decode.d.ts`) ship alongside but describe the same CJS surface.
- **Declared engines:** `node >=0.4.x` (`corpse/package.json`, `engines` field).

## Public API

The resolved entry point `index.js` re-exports two underlying functions under four names (`corpse/index.js:3-4`):

| Export name | Alias of | Underlying module | Arity |
|---|---|---|---|
| `decode` | — | `./decode` | 4 |
| `parse` | `decode` | `./decode` | 4 |
| `encode` | — | `./encode` | 4 |
| `stringify` | `encode` | `./encode` | 4 |

### `decode(qs, sep, eq, options)` / `parse(...)`

Signature from `corpse/decode.js:33` and `corpse/decode.d.ts:11-19`:

```
(qs?: string, sep?: string, eq?: string,
 options?: { decodeURIComponent?: Function; maxKeys?: number }) => Record<any, unknown>
```

Parses a URL query string into an object of key/value pairs. Repeated keys collapse to arrays.

### `encode(obj, sep, eq, name)` / `stringify(...)`

Signature from `corpse/encode.js:34` and `corpse/encode.d.ts:11-16`:

```
(obj?: Record<any, unknown>, sep?: string, eq?: string, name?: any) => string
```

Serializes an object into a query string. Non-finite numbers and non-scalar values coerce to empty strings.

## Behaviour (EARS)

### encode / stringify

- WHEN `sep` is falsy THE PACKAGE SHALL use `'&'` as the pair delimiter. (`corpse/encode.js:35`)
- WHEN `eq` is falsy THE PACKAGE SHALL use `'='` as the key/value delimiter. (`corpse/encode.js:36`)
- WHEN `obj` is `null` THE PACKAGE SHALL treat it as `undefined`. (`corpse/encode.js:37-39`)
- WHEN `obj` is an object THE PACKAGE SHALL map each own enumerable key to `encodeURIComponent(key) + eq + encodeURIComponent(value)` and join the pairs with `sep`. (`corpse/encode.js:41-52`)
- WHEN a value in `obj` is an array THE PACKAGE SHALL emit one `key=value` pair per array element, joined with `sep`. (`corpse/encode.js:43-47`)
- WHEN a mapped pair stringifies to an empty string THE PACKAGE SHALL drop it via `.filter(Boolean)` before joining. (`corpse/encode.js:52`)
- WHEN `obj` is not an object and `name` is falsy THE PACKAGE SHALL return the empty string `''`. (`corpse/encode.js:55`)
- WHEN `obj` is not an object and `name` is truthy THE PACKAGE SHALL return `encodeURIComponent(name) + eq + encodeURIComponent(obj)`. (`corpse/encode.js:56-57`)
- WHEN a value to stringify is a boolean THE PACKAGE SHALL render it as `'true'` or `'false'`. (`corpse/encode.js:28-29`)
- WHEN a value to stringify is a non-finite number THE PACKAGE SHALL render it as `''`. (`corpse/encode.js:31`)
- WHEN a value to stringify is neither string, boolean, nor number THE PACKAGE SHALL render it as `''`. (`corpse/encode.js:33`)

### decode / parse

- WHEN `sep` is falsy THE PACKAGE SHALL split on `'&'`. (`corpse/decode.js:34`)
- WHEN `eq` is falsy THE PACKAGE SHALL use `'='` to split keys from values. (`corpse/decode.js:35`)
- WHEN `qs` is not a string OR is empty THE PACKAGE SHALL return an empty object `{}`. (`corpse/decode.js:38-40`)
- WHEN parsing THE PACKAGE SHALL replace `+` with `%20` in each segment before decoding. (`corpse/decode.js:42,54`)
- WHEN a segment contains no `eq` delimiter THE PACKAGE SHALL use the whole segment as the key and `''` as the value. (`corpse/decode.js:56-62`)
- WHEN a key appears once THE PACKAGE SHALL store its decoded value directly. (`corpse/decode.js:67-68`)
- WHEN a key appears more than once THE PACKAGE SHALL collect its values into an array. (`corpse/decode.js:69-72`)
- WHEN `options.maxKeys` is a number THE PACKAGE SHALL parse at most that many segments. (`corpse/decode.js:46-52`)
- WHEN `options.maxKeys` is `<= 0` THE PACKAGE SHALL impose no key-count limit. (`corpse/decode.js:50`)
- WHEN `options` is absent THE PACKAGE SHALL default `maxKeys` to `1000`. (`corpse/decode.js:45`)
- WHEN the object's own `hasOwnProperty` has been overridden THE PACKAGE SHALL still test key presence correctly by calling `Object.prototype.hasOwnProperty`. (`corpse/decode.js:28-30`)

### Error behaviour

Neither function throws explicitly. Errors can only arise from the standard global helpers they call: `decodeURIComponent` throws `URIError` on malformed percent-encoding in `qs` (`corpse/decode.js:64-65`), and `encodeURIComponent` throws `URIError` when given a lone surrogate (`corpse/encode.js:42,56-57`). No custom error types are defined.

## Cause of death

- **Redundancy, not a defect.** This package is a userland port of Node's built-in `querystring` module ("Node's querystring module for all engines", `corpse/package.json:4`). Modern Node ships `querystring` natively and additionally recommends `URLSearchParams`, so the port has little reason to be installed. The README itself defers to Node's own docs (`corpse/README.md`).
- **Stale engine assumption.** `engines.node >=0.4.x` (`corpse/package.json`) targets Node versions that are long out of support.
- **Legacy `querystring` semantics.** `decodeURIComponent`/`encodeURIComponent` based coding, array-collapsing on repeated keys, and the `maxKeys` default of 1000 mirror the behaviour of Node's legacy `querystring`, which Node's own docs now soft-deprecate in favour of `URLSearchParams`.
- **Dead/loose dev dependencies.** `devDependencies` pin `test ~0.x.0`, `retape ~0.x.0`, `tape ~0.1.5` (`corpse/package.json`). These are very old, loosely ranged, and the referenced test entry points (`./test/common-index.js`, `./test/tap-index.js`) are not present in the corpse.
- **Runtime dependencies:** none. No `dependencies` field, so there are no dead production dependencies.
- **Known advisories:** no advisory evidence is visible in the corpse itself (no lockfile, no `node_modules`, no security notes in README/CHANGELOG).

## Uncertainties

- The prompt did not include the promised ground-truth list of function exports with arities. I derived the surface from the resolved entry point `index.js`: four function exports (`decode`, `parse`, `encode`, `stringify`), each arity 4, with `parse`/`decode` and `stringify`/`encode` being identical function objects. If the ground-truth list differs, `surface.json` must be reconciled to it.
- The `test` script references `./test/common-index.js` and `./test/tap-index.js`, which are absent from the corpse. I could not read the package's own tests, so the behaviour statements come only from the source, README, and `.d.ts` files.
- `options.decodeURIComponent` is documented in `decode.d.ts` but **not read** by `decode.js:33-74`; the code always uses the global `decodeURIComponent`. Whether the documented option was ever honoured in this version is unverifiable from the code (it is not).
- Exact behaviour of `encodeURIComponent`/`decodeURIComponent` on surrogate pairs and malformed input depends on the host engine and is not fixed by this package.
