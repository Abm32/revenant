# RESURRECTION.md — querystringify@0.0.4

## Summary

`querystringify@0.0.4` is a small CommonJS query-string parser/serializer with two
public exports, `parse(query)` and `stringify(obj, prefix)`. It was resurrected to
remove the single advisory that affects this version while preserving every other
observable behaviour of the corpse exactly.

The corpse has no runtime dependencies and uses only standard ES5 / CommonJS
features, so it already loads on Node.js 22. The only substantive change is the
ported security fix; everything else is byte-for-byte behaviour preservation.

## What changed

### `index.js`

1. **Prototype-pollution guard (security fix, see Advisories).** The corpse's
   `parse` assigned every decoded key directly onto a fresh result object:

   ```js
   for (; part = parser.exec(query); result[decodeURIComponent(part[1])] = decodeURIComponent(part[2]));
   ```

   The risen `parse` rewrites this as an explicit `while` loop and skips any key
   that is **not yet an own property of the result but already resolves on its
   prototype chain**:

   ```js
   if (!has.call(result, key) && (key in result)) continue;
   result[key] = value;
   ```

   This prevents a malicious query string from overriding built-in properties
   (`toString`, `valueOf`, `hasOwnProperty`, `constructor`, `isPrototypeOf`,
   `propertyIsEnumerable`, `toLocaleString`, `__defineGetter__`, `__defineSetter__`,
   `__lookupGetter__`, `__lookupSetter__`) on the returned object.

2. No other logic changed. `stringify` is identical to the corpse.

### `package.json`

- Added `"type": "commonjs"` so `require()` keeps working regardless of any
  ancestor `package.json` that declares `"type": "module"`. Node 22 otherwise
  treats a bare `.js` file as ESM when an ancestor sets module type, which would
  break consumers of this CommonJS package.
- Replaced the old test tooling (`mocha` 2.4.x, `istanbul` 0.4.x, `pre-commit`
  1.1.x — all stale) with the Node.js built-in test runner. `npm test` now runs
  `node --test`. No third-party dependency is required.

### `test.js`

The unpacked corpse contained **no** `test.js` (the autopsy records that the
published README and test.js were absent). A fresh suite was written from the
corpse's observed behaviour plus the security fix, using `node:test` /
`node:assert`. No existing test was deleted or weakened. All 22 tests pass on
Node 22, including under `--throw-deprecation`.

## Dependencies replaced

No **runtime** dependencies existed, so none were replaced or inlined.

The stale **dev** dependencies (`mocha` 2.4.x, `istanbul` 0.4.x, `assume` 1.4.x,
`pre-commit` 1.1.x) were removed in favour of the Node.js standard-library test
runner (`node --test` with `node:test` / `node:assert`). No new third-party
dependency was added.

## Advisories

`advisories-input.json` lists exactly one advisory for this version. It is the
only source of truth used; no other advisory was considered.

### GHSA-hxcm-v35h-mg2x — Prototype Pollution in querystringify — **fixed**

- **Summary (from input):** It is possible to override built-in properties of the
  resulting query-string object if a malicious string is inserted in the query
  string. Fixed upstream in `2.0.0`.
- **Fix source:** Ported from the upstream fixed version `2.0.0`
  (`oracle/corpse/index.js`), as named in `advisories-input.json.oracleSources`.
- **What was ported:** Only the prototype-pollution guard. Upstream 2.0.0 bundled
  **two** changes into the same release:
  1. the prototype-pollution guard (the actual advisory fix), and
  2. an unrelated `+`-to-space decoding change (a new private `decode()` helper
     doing `input.replace(/\+/g, ' ')`).
  Per the "minimal security fix only" rule, change (2) was **deliberately not
  ported**: the risen `parse` still returns `{ a: "b+c" }` for `a=b+c`, exactly
  like the corpse.
- **Narrowed vs upstream:** Upstream used a broad `if (key in result) continue;`
  guard. That guard also changed duplicate **ordinary**-key precedence from the
  corpse's last-write-wins (`a=1&a=2` → `{ a: "2" }`) to first-write-wins
  (`{ a: "1" }`). That precedence flip is not required by the advisory and would
  be drift on non-vulnerable inputs, so the guard was narrowed to
  `if (!has.call(result, key) && (key in result)) continue;`. This blocks exactly
  the built-in overrides the advisory describes while preserving the corpse's
  last-write-wins behaviour for ordinary keys.
- **Verification:** A fuzz run of 500,000 random query strings confirmed that the
  set of inputs on which risen differs from the corpse is **exactly** the set on
  which the corpse overrides an inherited built-in property — no more, no less.
- **Observable behaviour change** is declared in `exorcisms.json` (see below).

`advisories.json` contains exactly one entry, for this id, marked `fixed` and
referencing the exorcism.

## Exorcism

Because the fix changes observable output for the vulnerable inputs (the corpse
exposes the overridden built-in as an own property of the result; the risen
package does not), the difference is declared in `exorcisms.json`:

- **fn:** `parse`
- **when:** a predicate that faithfully simulates the corpse's decode-key-and-value
  loop and returns `true` exactly when the corpse would reach and perform an
  override of an inherited built-in property. It returns `false` when decoding
  throws (the corpse and risen both throw `URIError` identically there, so they
  do not differ) and excludes `__proto__` (assigning a **string** to `__proto__`
  is ignored by the prototype setter, so the corpse is not actually vulnerable
  there and the two agree).
- **reason:** GHSA-hxcm-v35h-mg2x.
- **witnesses:** twelve concrete inputs (`toString=1`, `valueOf=2`,
  `hasOwnProperty=3`, `constructor=4`, `isPrototypeOf=5`, `propertyIsEnumerable=6`,
  `toLocaleString=7`, `__defineGetter__=8`, `__defineSetter__=9`,
  `__lookupGetter__=10`, `__lookupSetter__=11`, `foo=bar&toString=evil`), each of
  which the predicate matches and on each of which corpse and risen genuinely
  differ.

## Could not modernize / notes

- **Malformed percent sequences still throw `URIError`.** The corpse's `parse`
  throws `URIError` (unhandled) on input like `%E0%A4%A`. This is preserved
  unchanged — it is part of the corpse's observable contract and is not covered
  by the supplied advisory, so changing it would be drift.
- **No README in the corpse.** The unpacked corpse shipped only `package.json`,
  `LICENSE`, and `index.js`; there was no README or test.js to carry over.
- **LICENSE** is copied verbatim from the corpse. No copyright notice was altered
  and no new author/contributor was added.
