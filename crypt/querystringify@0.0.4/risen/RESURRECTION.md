# Resurrection: querystringify@0.0.4

## Summary

`querystringify@0.0.4` is a self-contained, pure-ES5 CommonJS package exposing
two functions, `parse(query)` and `stringify(obj, prefix)`. It has no runtime
dependencies, uses no deprecated Node.js APIs, and already loads and runs cleanly
on Node.js 22. The resurrection is therefore deliberately conservative: the
behaviour-bearing source code is preserved **unchanged**, and modernization is
confined to packaging, type declarations, tests, and documentation.

The automated trial comparing corpse and risen should find **no differences**.
A local differential run of 40,000 randomized inputs (20,000 for `parse`, 20,000
for `stringify`, including malformed percent-encodings, lone surrogates, and
varied prefix types) produced zero differences.

## What changed

### `index.js` — unchanged
Byte-for-byte identical to `corpse/index.js` (verified with `diff`). The parsing
and serialization algorithms are the sacred behaviour described in `surface.json`
and `autopsy.md`, use only current built-ins (`RegExp.exec`,
`decodeURIComponent`, `encodeURIComponent`, `Object.prototype.hasOwnProperty`,
`for...in`), and require no modernization. Both exports (`parse`, `stringify`)
keep their names, arities (1 and 2), return types, and the `URIError` they
propagate from the built-in URI codecs.

### `package.json` — modernized packaging only
- Added `"engines": { "node": ">=18" }`. The corpse declared no engines; this
  documents the supported floor without constraining the behaviour.
- Added a conditional `"exports"` map. The `"require"` and `"default"`
  conditions both resolve to `./index.js`, so existing `require('querystringify')`
  consumers keep working exactly as before (rule 2). `./package.json` is also
  exported to avoid breaking tooling that reads it.
- Added `"files"` to ship only `index.js`, `index.d.ts`, and `LICENSE`.
- Added `"types": "index.d.ts"`.
- Replaced the test/coverage scripts. The old scripts used `mocha` and
  `istanbul`; see "Dependencies" below. New `"test"` script is
  `node --test` (Node's built-in runner).
- Removed all `devDependencies` (see below). No runtime dependencies existed or
  were added.
- Left `name`, `version`, `description`, `main`, `author`, `license`,
  `repository`, `bugs`, `homepage`, and `keywords` unchanged.

### `index.d.ts` — added
TypeScript declarations matching the observed signatures from `surface.json`:
`stringify(obj, prefix?)` and `parse(query)`. Declarations only; no runtime effect.

### `test.js` — restored
The corpse shipped a `test` script referencing `test.js`, but the file was absent
from `corpse/` (noted in the autopsy's uncertainties). A new suite was authored
against Node's built-in `node:test` + `node:assert` that pins the behaviour
documented in `autopsy.md`: decoding, leading-`?` stripping, empty/missing values,
empty input, `URIError` on malformed percent-encoding, encoding, prefix handling
(falsy, string, non-string-truthy coercion to `'?'`), empty-object output,
own-vs-inherited property filtering, `URIError` on lone surrogates, and a
round-trip. All 14 tests pass on Node 22 with `--throw-deprecation`. No existing
test was deleted or weakened because none was present.

## Dependencies replaced

No **runtime** dependencies existed; none were added.

The corpse's dev-only dependencies were all old major lines and are replaced by
the standard library — no third-party replacement was introduced:

| Removed (dev) | Replaced with | Why |
|---|---|---|
| `mocha@2.4.x` | `node:test` (Node stdlib) | 2015-era major; stdlib runner needs no install. |
| `istanbul@0.4.x` | *(dropped)* | Deprecated in favour of `nyc`/`c8`; coverage not required for the trial and avoids adding a dependency. Node's `--experimental-test-coverage` is available if desired. |
| `assume@1.4.x` | `node:assert/strict` (Node stdlib) | Replaced by the standard assertion library. |
| `pre-commit@1.1.x` | *(dropped)* | Git-hook tooling, irrelevant to package behaviour or install. |

Per rule 3, no new third-party dependency was added; everything maps to the
Node.js standard library.

## Advisories addressed

**None applicable to this version, and therefore no exorcism was declared.**

`querystringify` has a historical ReDoS advisory (CVE-2021-3803 /
GHSA-8mh9-rp39-pm5j) affecting versions whose `parse` regex used a nested
optional group of the form `/([^?=&]+)(=([^&]*))?/g`. The corpse at `0.0.4` uses
a *different*, non-nested regex: `/([^=?&]+)=?([^&]*)/g`. This form has
non-overlapping negated character classes around the literal `=?` and exhibits
**linear** scanning, not catastrophic backtracking.

This was verified empirically: running the corpse regex against inputs of 1k,
5k, 20k, and 50k repeated characters completed in well under a millisecond each,
with no super-linear growth. The advisory's vulnerable pattern is not present in
this version.

Because no security fix was needed, no observable behaviour was changed for any
input, and so there is **no `risen/exorcisms.json`** — creating one would violate
rule 4 (an exorcism must correspond to a real security or correctness fix, never
hide an unexplained difference).

## Could not modernize / preserved deliberately

- **The source code itself.** It is already modern-compatible ES5. Rewriting it
  (e.g. to use `URLSearchParams`) would change observable behaviour — for
  example `URLSearchParams` treats `+` as a space on parse, collapses repeated
  keys differently, and does not reproduce the `=c` fragment quirk seen in
  `parse('a&b=&=c&d') => { a:'', b:'', c:'', d:'' }`. Behaviour is sacred
  (rule 1), so the algorithm is kept as-is.
- **Known behavioural quirks are preserved intentionally**, including: a key
  fragment with no name but a value (`=c`) being parsed with the value text as
  the key; last-write-wins on repeated keys; and propagation of `URIError` from
  the built-in codecs rather than any custom error class.
- **LICENSE** is preserved byte-for-byte, including its original copyright line
  and trailing blank line. No authorship was added (rule 5).

## Verification performed

- `diff corpse/index.js risen/index.js` — identical.
- `diff corpse/LICENSE risen/LICENSE` — identical.
- `node --throw-deprecation --test` in `risen/` — 14/14 pass, no deprecations.
- `node --throw-deprecation -e 'require("./index.js")'` — loads clean on Node 22.
- Differential trial, 40,000 randomized inputs across both exports — 0 diffs.
