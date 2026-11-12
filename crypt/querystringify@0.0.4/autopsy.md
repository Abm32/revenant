# Autopsy: querystringify@0.0.4

## Identity

- Package name: `querystringify`
- Version: `0.0.4`
- Entry points:
  - `main`: `index.js` (package.json:5)
  - `module`: not declared
  - `exports`: not declared (legacy CommonJS package)
  - `bin`: not declared
- Module format: CommonJS. The entry sets `'use strict'` and attaches named exports via `exports.stringify` / `exports.parse` (index.js:1, index.js:58-59).
- Declared engines: none. `package.json` declares no `engines` field, so there is no explicit Node.js version constraint.

## Public API

Resolved entry point: `index.js`. Two function exports are reachable:

### `parse(query) => Object`

- Source: `exports.parse = querystring;` (index.js:59); definition `function querystring(query)` (index.js:10).
- Signature (observed): `parse(query: string): Record<string, string>`.
- Behaviour: Parses a query string into a plain object. Uses the regex `/([^=?&]+)=?([^&]*)/g` and iterates via `parser.exec`, assigning `result[decodeURIComponent(part[1])] = decodeURIComponent(part[2])` for each match (index.js:11-27). Keys and values are URL-decoded.

### `stringify(obj, prefix) => String`

- Source: `exports.stringify = querystringify;` (index.js:58); definition `function querystringify(obj, prefix)` (index.js:40).
- Signature (observed): `stringify(obj: object, prefix?: string): string`.
- Behaviour: Serializes an object's own enumerable properties into a `key=value` query string joined by `&`, URL-encoding each key and value (index.js:48-52). `prefix` is optional (index.js:41-47).

## Behaviour (EARS)

- WHEN `parse` is called with a well-formed query string of `key=value` pairs separated by `&` THE PACKAGE SHALL return an object mapping each URL-decoded key to its URL-decoded value. (index.js:11-27)
- WHEN `parse` encounters a key with no `=` or an empty value THE PACKAGE SHALL set that key's value to an empty string, because the value group `([^&]*)` matches empty and `decodeURIComponent('')` is `''`. (index.js:11, index.js:24)
- WHEN `parse` is given a string containing percent-encoded sequences THE PACKAGE SHALL decode both keys and values with `decodeURIComponent`. (index.js:24)
- WHEN `parse` is given a string beginning with `?` THE PACKAGE SHALL ignore the leading `?` because `?` is excluded from the key character class `[^=?&]+`. (index.js:11)
- WHEN `parse` is given an empty string or a string with no matching pairs THE PACKAGE SHALL return an empty object `{}`. (index.js:12, index.js:28)
- WHEN `stringify` is called with an object having one or more own enumerable properties THE PACKAGE SHALL return a string of `encodeURIComponent(key)=encodeURIComponent(value)` pairs joined by `&`. (index.js:48-52, index.js:54)
- WHEN `stringify` is called and `prefix` is a string THE PACKAGE SHALL prepend that string to the output (when the output is non-empty). (index.js:41, index.js:46-47, index.js:54)
- WHEN `stringify` is called and `prefix` is omitted or falsy THE PACKAGE SHALL use `''` as the prefix (no prefix). (index.js:41)
- WHEN `stringify` is called and `prefix` is a non-string, non-falsy value THE PACKAGE SHALL coerce the prefix to `'?'`. (index.js:46)
- WHEN `stringify` produces no pairs (object has no own enumerable properties) THE PACKAGE SHALL return an empty string `''`, regardless of prefix. (index.js:54)
- WHEN `stringify` iterates object properties THE PACKAGE SHALL include only own properties, filtered by `Object.prototype.hasOwnProperty`, skipping inherited keys. (index.js:3, index.js:49-51)

### Error behaviour

- WHEN `parse` is given a string containing a malformed percent-encoding (e.g. `%`) THE PACKAGE SHALL throw `URIError` from `decodeURIComponent`. (index.js:24)
- WHEN `stringify` is given an object whose value contains an unpaired UTF-16 surrogate THE PACKAGE SHALL throw `URIError` from `encodeURIComponent`. (index.js:50)
- The functions perform no explicit argument validation and throw no custom errors; all throwable errors originate from the built-in `encodeURIComponent` / `decodeURIComponent`.

## Cause of death

- Age and maintenance: version `0.0.4`, published with 2015-era tooling. No `engines`, `files`, or modern `exports` map.
- Dead/outdated devDependencies: `mocha@2.4.x`, `istanbul@0.4.x`, `assume@1.4.x`, `pre-commit@1.1.x` — all old major lines; `istanbul` is deprecated in favour of `nyc`/`c8`. These are dev-only and do not affect runtime.
- Deprecated runtime APIs: none. The code uses only `RegExp.exec`, `decodeURIComponent`, `encodeURIComponent`, `Object.prototype.hasOwnProperty`, and `for...in` — all still current.
- Runtime dependencies: none declared; the module is self-contained.
- Known advisories: none are visible from the files present in `corpse/` (no lockfile, no advisory metadata). Cannot confirm the absence of published advisories without network access.
- Node.js assumptions: pure ES5; runs on essentially any Node.js version. No ESM, no modern syntax.

## Uncertainties

- The prompt did not include the ground-truth export list (name + arity) that is normally provided. I derived the two exports (`stringify`, `parse`) directly from `exports.stringify` / `exports.parse` in `index.js`. If the loaded entry reports a different set, `surface.json` must be reconciled against it.
- The package's own test file (`test.js`, referenced in `package.json` scripts) is not present in `corpse/`, so behavioural statements are derived from code and inferred README semantics only, not from observed test assertions.
- README is not present in `corpse/`; documented semantics could not be cross-checked against prose.
- Exact round-trip fidelity between `stringify` and `parse` (e.g. handling of `+` vs `%20`, repeated keys) is determined by the browser/Node `encodeURIComponent`/`decodeURIComponent` semantics and the last-write-wins behaviour of object assignment; not independently verified by test here.
