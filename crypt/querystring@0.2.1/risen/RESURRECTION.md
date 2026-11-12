# RESURRECTION.md — `querystring@0.2.1`

Resurrected by the Necromancer stage of the Revenant pipeline. This document records
every change, the reasoning, and anything that could not be modernized.

## Summary

The corpse is **dormant, not broken** (per `autopsy.md`): a verbatim backport of
Node's legacy pre-WHATWG `querystring` module, frozen as a standalone CommonJS package
with **zero runtime dependencies**. The resurrection is therefore a conservative
modernization. Public behaviour is preserved exactly; it was verified against the
corpse over 12,000 generated inputs with **zero differences** (see "Trial" below).

## What changed

### 1. `decode.js` — deprecated API removed (`String.prototype.substr` → `slice`)

The only deprecated runtime API in the corpse was `String.prototype.substr`
(Annex B / legacy), used at the original `decode.js:62-63`:

```js
// corpse
kstr = x.substr(0, idx);
vstr = x.substr(idx + 1);
```

Replaced with `String.prototype.slice`:

```js
// risen
kstr = x.slice(0, idx);
vstr = x.slice(idx + 1);
```

This branch only runs when `idx = x.indexOf(eq) >= 0`, so both arguments are
non-negative. For non-negative indices, `substr(0, idx)` ≡ `slice(0, idx)` and
`substr(idx + 1)` ≡ `slice(idx + 1)`. Equivalence was proven exhaustively over the
delimiter/token shapes the code can produce; **no observable behaviour changes.**

### 2. `package.json` — modernized metadata (no runtime behaviour change)

- `engines.node`: `>=0.4.x` (a ~2011 version line) → `>=18`. The code uses only
  long-stable APIs (`Array.isArray`, `Object.keys`, `Object.prototype.hasOwnProperty`,
  `encodeURIComponent`/`decodeURIComponent`, `String.prototype.slice`), so it runs
  cleanly on Node.js 22.
- Added an `exports` map with explicit `require` (and `types`) conditions for `.`,
  `./decode`, `./encode`, and `./package.json`. `main` is retained so existing
  `require('querystring')` and `require('querystring/decode')` consumers keep working.
  Verified: `require()` of the package and both subpaths resolve to the same functions.
- Added `types: "index.d.ts"`. The hand-written `.d.ts` files already shipped but were
  never declared in `package.json` (noted in the autopsy as latent drift). Declaring
  them is a metadata-only change.
- Added a `files` allowlist so only the intended artifacts are packed.
- **Removed** the ancient, unmaintained `devDependencies`
  (`test ~0.x.0`, `retape ~0.x.0`, `tape ~0.1.5`). These are dev-only, do not affect
  runtime, and no longer install/resolve. They are replaced by Node's built-in test
  runner (`node --test`), which requires no third-party packages.
- `scripts.test`: the corpse pointed at `./test/common-index.js` and
  `./test/tap-index.js`, neither of which exists in the corpse snapshot (confirmed by
  the autopsy). Repointed to `node --test`.

### 3. Verbatim-preserved files

`index.js`, `encode.js`, all three `.d.ts` files, `README.md`, and `CHANGELOG.md` are
carried over unchanged (apart from the `decode.js` edit above). `encode.js` uses no
deprecated APIs, so it is byte-for-byte identical except for being a fresh copy.

## Dependencies

- **Replaced:** none at runtime — the corpse had no runtime dependencies.
- **Added:** none. The guard tests use only `node:test` and `node:assert`, both part of
  the Node.js standard library. No new third-party dependency was introduced.

## Security advisories addressed

**None — `advisories-input.json` lists zero advisories (`known: true`, empty `advisories` array).**

Per the pipeline rules, `advisories-input.json` is the only source of truth about
advisories for this version. It reports `known: true` with an **empty** `advisories`
array, i.e. advisory data was available and there are no advisories affecting
`querystring@0.2.1`.

- `risen/advisories.json` is written as an **empty array `[]`** — exactly one entry per
  supplied advisory id, and there are zero ids. No advisory id is invented or reasoned
  about.
- Because there is no advisory to fix, **no security fix changes observable behaviour**,
  so **`risen/exorcisms.json` is intentionally absent.** Creating an exorcism without a
  genuine advisory would be using it to mask an undeclared difference — prohibited.
- The obvious candidate for this family of packages is prototype pollution via a
  `__proto__` key in `decode`. This was investigated directly: in the corpse,
  `decode("__proto__=polluted")` returns `{}`, does **not** create an own `__proto__`
  property, and does **not** mutate `Object.prototype` (assigning a *string* through the
  `__proto__` setter on a plain object literal is a silent no-op). The risen code behaves
  identically (verified above). There is no advisory in `advisories-input.json` covering
  this and no observable vulnerability to fix, so behaviour is preserved unchanged.

## The package's own tests

The corpse's `package.json` referenced `./test/common-index.js` and
`./test/tap-index.js`, but **no `test/` directory was present** in the corpse snapshot
(confirmed in `autopsy.md` → "Uncertainties"). There were therefore no original tests
to carry over, delete, or weaken.

To guard the resurrection, a new behavioural suite was added at
`risen/test/querystring.test.js` using the Node.js built-in test runner. It encodes the
EARS behaviours from the autopsy (default `sep`/`eq`, `+`→space, first-`eq` split,
repeated-key arrays, `maxKeys` default/limit/unlimited, shadowed `hasOwnProperty`,
`URIError` on malformed percent-encoding, primitive coercion in `encode`, the
non-object `name` branch, and the `__proto__` non-pollution case). Run with:

```sh
cd risen && npm test   # == node --test
```

All 24 tests pass on Node.js 22.

## Trial (old-vs-new equivalence)

A differential harness ran `corpse` and `risen` with 12,000 identical generated inputs
(8,000 `decode`, 4,000 `encode`), covering random tokens, valid/invalid
percent-encodings, embedded delimiters, custom multi-char `sep`/`eq`, `maxKeys`
variants (including `0` and negative), arrays, non-finite numbers, `null`/`undefined`,
and the non-object `name` branch. Both return values and thrown error classes were
compared.

Result: **0 differences** across all 12,000 runs. The run was also executed under
`--throw-deprecation --pending-deprecation`, and the risen code emitted **no
deprecation warnings**.

## License and attribution

`LICENSE` is preserved **byte-for-byte** (verified with `diff`). The Joyent/Node
contributors MIT header at the top of `decode.js` and `encode.js` is kept unchanged.
The original author attribution in `package.json` is unchanged. The Necromancer added
itself to nothing.

## Could not modernize / known residue

- **`.d.ts` drift (left as-is deliberately):** `decode.d.ts` documents an
  `options.decodeURIComponent` hook that the code has never read; decoding always uses
  the global `decodeURIComponent`. Removing it from the typings is a compile-time-only
  change, but it could break consumers who reference that type member, so the typings
  are preserved verbatim and the drift is documented here instead. The runtime ignores
  that option exactly as the corpse did.
- **Two names per function:** `decode`/`parse` and `encode`/`stringify` remain the same
  function objects under two names, matching the corpse and `surface.json`.
- No export's behaviour was changed to make anything pass; rule 1 holds for all four
  exports.
