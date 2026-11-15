# RESURRECTION.md — querystring@0.2.1

## Summary

`querystring@0.2.1` is a userland CommonJS port of Node's legacy `querystring`
module. It has **no runtime dependencies** and uses **no deprecated Node.js
APIs**, so the resurrection is a metadata-only modernization. Every line of
runtime source and every type declaration is byte-for-byte identical to the
corpse. Behaviour is unchanged.

## What changed

### Source code: nothing

`index.js`, `decode.js`, and `encode.js` are copied verbatim from the corpse.
Verified identical with `diff`. The functions use only `decodeURIComponent`,
`encodeURIComponent`, `Object.keys`, `Object.prototype.hasOwnProperty.call`,
`Array.isArray`, and `isFinite` — all current, warning-free APIs on Node.js 22+.
No modernization of the logic was needed, and none was made: with no advisories
to address (see below), rule 1 (behaviour is sacred) forbids changing it.

### Type declarations: nothing

`index.d.ts`, `decode.d.ts`, `encode.d.ts` copied verbatim.

### `package.json` (metadata only)

- **`engines.node`**: `>=0.4.x` → `>=18`. The original range targeted Node
  versions long out of support. `>=18` reflects the currently supported range
  and covers the Node.js 22 load requirement. This does not affect runtime
  behaviour.
- **`exports` field added**: maps `.` to `index.js` and exposes the `./decode`
  and `./encode` subpaths, each with its `.d.ts` types, plus `./package.json`.
  `main` is **kept** (`index.js`) and the root `default` condition points at
  `index.js`, so existing `require('querystring')` and
  `require('querystring/decode')` consumers keep working (verified).
- **`types` field added**: `index.d.ts`, so the shipped declarations are
  discoverable.
- **`devDependencies` removed**: `test ~0.x.0`, `retape ~0.x.0`,
  `tape ~0.1.5`. These were ancient, loosely ranged, and dead. The corpse's
  `test` script invoked `./test/common-index.js` and `./test/tap-index.js`,
  **neither of which shipped in the corpse** (no `test/` directory exists), so
  these dependencies had nothing to run.
- **`scripts`**: the two broken test scripts were replaced with a single
  `test` → `node ./test/index.js` that runs the new smoke tests (below).

## Dependencies replaced

None. The corpse declared no runtime `dependencies`, and nothing was inlined or
substituted. No new third-party dependency was added. The test suite uses only
the Node.js standard library (`node:test`, `node:assert`).

## Advisories

`advisories-input.json` reports `known: true` with an **empty `advisories`
array** and an **empty `oracleSources` array**. There are therefore **zero
advisory ids** affecting this version per the only authorized source of truth.

- `risen/advisories.json` is an empty array `[]` — exactly one entry per
  supplied id, and zero ids were supplied.
- No vulnerability was fixed, because none was listed.
- No `risen/exorcisms.json` was written: an exorcism only exists to declare an
  intended behaviour change from a security fix, and no security fix was made,
  so there is no behaviour change to declare.

No advisory not present in `advisories-input.json` was considered or reasoned
about.

## Tests (rule 6)

The corpse's own tests could **not** be preserved because they were not present:
`package.json` referenced `./test/common-index.js` and `./test/tap-index.js`,
but the corpse shipped no `test/` directory and no test files (confirmed in the
autopsy's "Uncertainties" section). No existing test was deleted or weakened —
there were none to begin with.

`risen/test/index.js` adds standard-library smoke tests that assert the public
surface from `surface.json`/`autopsy.md`: the four exports and their identities
(`parse === decode`, `stringify === encode`), parsing, repeated-key array
collapsing, `+`→space, missing-`=` handling, empty/non-string input, `maxKeys`
(including `<= 0` meaning no limit), the `URIError` on malformed percent-escapes,
encoding of arrays/booleans/non-finite numbers/non-scalars, `null` obj handling,
and the `name` fallback. All 17 pass on Node.js (verified with
`--throw-deprecation`, no warnings emitted).

## Could not modernize

- **The `options.decodeURIComponent` parameter is documented but never read.**
  `decode.d.ts` advertises an `options.decodeURIComponent` function, but
  `decode.js` always calls the global `decodeURIComponent` and ignores the
  option. This is a pre-existing discrepancy in the corpse. Honouring the option
  would change observable behaviour for callers that pass it, which rule 1
  forbids without an advisory-backed exorcism. Left as-is; the declaration was
  preserved verbatim rather than silently "fixed".

## License

`LICENSE` is preserved unchanged (byte-identical). All copyright headers in
`decode.js` and `encode.js` (Joyent, Inc. and other Node contributors) are
intact. No authorship was added anywhere.
