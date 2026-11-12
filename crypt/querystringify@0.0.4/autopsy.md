# Autopsy: querystringify@0.0.4

## Identity

- **Package name:** `querystringify`
- **Version:** `0.0.4`
- **Entry points:**
  - `main`: `index.js` (package.json:4)
  - `module`: not declared
  - `exports`: not declared (legacy package, pre-`exports`-field)
  - `bin`: none
- **Module format:** CommonJS. The entry file is `'use strict';` and assigns to `exports.stringify` / `exports.parse` (index.js:1, index.js:59-60). No ESM syntax.
- **Declared engines:** none. `package.json` has no `engines` field.

## Public API

Two public functions are exported from `index.js`.

### `parse(query)` — exported as `exports.parse` (index.js:60)

- **Signature (observed):** `function querystring(query)` (index.js:11). Arity 1.
- **Returns:** `Object` — a plain object mapping decoded keys to decoded values.
- **Docs:** JSDoc `@param {String} query` / `@returns {Object}` / `@api public` (index.js:4-10).
- **Behaviour:** Iterates `query` with the regex `/([^=?&]+)=?([^&]*)/g`, URL-decoding each captured key and value and assigning them onto the result object (index.js:12-29).

### `stringify(obj, prefix)` — exported as `exports.stringify` (index.js:59)

- **Signature (observed):** `function querystringify(obj, prefix)` (index.js:38). Arity 2.
- **Returns:** `String` — a query string.
- **Docs:** JSDoc `@param {Object} obj` / `@param {String} prefix Optional prefix.` / `@returns {String}` / `@api public` (index.js:31-37).
- **Behaviour:** URL-encodes each own-enumerable key/value pair of `obj`, joins with `&`, and prepends `prefix` (index.js:38-56).

## Behaviour (EARS)

### parse

- WHEN `parse` is called with an empty string THE PACKAGE SHALL return an empty object `{}` — the regex finds no match and the loop body never runs (index.js:12-27).
- WHEN `parse` is called with a query like `"foo=bar"` THE PACKAGE SHALL return `{ foo: "bar" }` by capturing key and value and assigning the decoded value (index.js:12-28).
- WHEN a key appears in the query with no `=` and no value (e.g. `"foo"`) THE PACKAGE SHALL set that key to an empty string, because value group `([^&]*)` matches empty and `decodeURIComponent("")` is `""` (index.js:12-28).
- WHEN the query contains a leading `?` THE PACKAGE SHALL ignore the `?` character, because `?` is excluded from the key group `[^=?&]+` (index.js:13, index.js:26).
- WHEN keys or values contain percent-encoded sequences THE PACKAGE SHALL decode them via `decodeURIComponent` before storing (index.js:26).
- WHEN the query contains multiple `&`-separated pairs THE PACKAGE SHALL parse each pair in turn, exploiting `RegExp.exec`'s advancing `lastIndex` on the global regex (index.js:16-27).
- WHEN a key or value contains a malformed percent sequence (e.g. `"%E0%A4%A"`) THE PACKAGE SHALL throw a `URIError` ("URI malformed") propagated from `decodeURIComponent` (index.js:26). This is unhandled by the package.

### stringify

- WHEN `stringify` is called with an object of own enumerable key/value pairs and no prefix THE PACKAGE SHALL return the pairs URL-encoded and joined by `&`, with no leading character, because `prefix` defaults to `''` (index.js:39, index.js:49-55).
- WHEN `stringify` is called with a second argument that is a string THE PACKAGE SHALL prepend that string to the result (index.js:39, index.js:55).
- WHEN `stringify` is called with a second argument that is not a string (and is truthy enough to differ from the `''` default path) THE PACKAGE SHALL use `'?'` as the prefix, because `'string' !== typeof prefix` forces `prefix = '?'` (index.js:46). Note: a falsy non-string such as `0`, `false`, `null`, or `undefined` is first coerced to `''` by `prefix = prefix || ''` (index.js:39), making its `typeof` `"string"`, so the `'?'` branch is only reached for truthy non-strings (e.g. numbers, objects, `true`).
- WHEN `stringify` is called with an object that has no own enumerable keys (e.g. `{}`) THE PACKAGE SHALL return `''` (empty string), regardless of prefix, because `pairs.length` is 0 (index.js:55).
- WHEN the object has inherited (prototype-chain) properties THE PACKAGE SHALL skip them, because only `has.call(obj, key)` own properties are included (index.js:3, index.js:50).
- WHEN keys or values contain characters requiring encoding THE PACKAGE SHALL `encodeURIComponent` both the key and the value (index.js:51).
- WHEN a value is not a string THE PACKAGE SHALL coerce it to a string via `encodeURIComponent`'s `ToString` (e.g. numbers become their decimal string, `null`/`undefined` become `"null"`/`"undefined"`) (index.js:51).
- WHEN `stringify` is called with `obj` being `null` or `undefined` THE PACKAGE SHALL return `''`, because `for (var key in null/undefined)` iterates zero times and `pairs` stays empty (index.js:49-55). (It does not throw.)

## Cause of death

- **Deprecated APIs used:** none intrinsic to the code. `encodeURIComponent` / `decodeURIComponent` are standard and current.
- **Dead dependencies:** no runtime dependencies. Dev-only dependencies (`assume`, `istanbul`, `mocha`, `pre-commit`) are pinned to old ranges (`mocha` 2.4.x, `istanbul` 0.4.x) and are not shipped.
- **Known advisories:** no advisory evidence is present in the unpacked corpse (no lockfile, no advisory notes). The malformed-percent `URIError` (parse) is a latent robustness concern but not a published advisory I can observe here.
- **Node.js version assumptions:** no `engines` field. Code uses only broadly-supported CommonJS and ES5 features (`Object.prototype.hasOwnProperty`, `RegExp.exec`, `encodeURIComponent`). Runs on effectively any Node.js version. "Death" here is staleness/abandonment at `0.0.4`, not an incompatibility.

## Uncertainties

- The published README and `test.js` are **not present** in this unpacked corpse (only `package.json`, `LICENSE`, `index.js`). Behaviour statements are derived solely from `index.js`; I could not corroborate against the package's own tests or README. EARS statements above are code-grounded only.
- `module` and `exports` fields are absent; I cannot confirm any dual-package or ESM intent — treated as CommonJS-only.
- Whether downstream consumers relied on the empty-string vs `'?'` prefix edge cases (truthy non-string second argument) is undetermined from the corpse alone.
