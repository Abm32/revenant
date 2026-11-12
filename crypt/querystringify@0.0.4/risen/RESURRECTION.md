# Resurrection: querystringify@0.0.4

## Summary

`querystringify@0.0.4` is a self-contained, pure-ES5 CommonJS package exposing
two functions, `parse(query)` and `stringify(obj, prefix)`. It has no runtime
dependencies, uses no deprecated Node.js APIs, and already loads and runs cleanly
on Node.js 22. The resurrection is deliberately conservative: all
behaviour-bearing logic is preserved unchanged **except** for a single, narrow
security fix to `parse` that addresses the one advisory listed in
`advisories-input.json` (GHSA-hxcm-v35h-mg2x, Prototype Pollution). That fix
changes observable behaviour only for inputs that parse to a literal `__proto__`
key; the change is declared in `risen/exorcisms.json` and accounted for in
`risen/advisories.json`.

The automated trial comparing corpse and risen should find differences **only**
on inputs covered by the exorcism predicate. A local differential run of 600,000
randomized `parse` inputs (heavily seeded with `__proto__` keys, malformed
percent-encodings, and lone surrogates) and 200,000 `stringify` inputs produced
zero differences outside the exorcism-selected set, and zero `stringify`
differences.

## What changed

### `index.js` — one security fix to `parse`, otherwise unchanged
Identical to `corpse/index.js` except for the `parse` loop body, which now
performs a safe assignment for the `__proto__` key (see "Advisories addressed").
The parsing and serialization algorithms are otherwise the sacred behaviour
described in `surface.json` and `autopsy.md`, use only current built-ins
(`RegExp.exec`, `decodeURIComponent`, `encodeURIComponent`,
`Object.prototype.hasOwnProperty`, `Object.defineProperty`, `for...in`), and
require no further modernization. Both exports (`parse`, `stringify`) keep their
names, arities (1 and 2), return types, and the `URIError` they propagate from
the built-in URI codecs. `stringify` is byte-for-byte unchanged.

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
round-trip, plus the prototype-pollution security cases. All 19 tests pass on
Node 22 with `--throw-deprecation`. No existing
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

`advisories-input.json` is the only source of truth consulted, and it lists
exactly one advisory for this version. `risen/advisories.json` contains exactly
one entry, for that id, with no others.

### GHSA-hxcm-v35h-mg2x — Prototype Pollution — status: `fixed`

**The vulnerability.** The corpse's `parse` builds its result with
`result[decodeURIComponent(part[1])] = decodeURIComponent(part[2])`. When a
parsed key decodes to `__proto__`, the bracket assignment invokes the result
object's `__proto__` accessor. This is the surface the advisory describes
("override built-in properties of the resulting query string object"): the
`__proto__` key is handled through the prototype machinery instead of being
stored as ordinary data, and the entry is silently swallowed (the corpse returns
no `__proto__` key at all).

**The fix.** In `risen/index.js`, when the decoded key is exactly `__proto__`,
the value is stored with `Object.defineProperty(result, '__proto__', { value,
writable: true, enumerable: true, configurable: true })`. This defines
`__proto__` as a plain own, enumerable data property, bypassing the accessor
entirely, so the prototype chain can never be manipulated. All other keys keep
the original bracket assignment, so their behaviour is unchanged. The result
object deliberately keeps the normal `Object.prototype` (rather than
`Object.create(null)`) so that non-`__proto__` inputs remain observably
identical to the corpse — using a null prototype would have produced a prototype
mismatch on *every* input under strict deep-equality.

**Observable behaviour change and its exorcism.** The fix changes observable
output only for inputs that successfully parse and yield a literal `__proto__`
key: the corpse returns an object with no `__proto__` own key; risen returns one
with `__proto__` as a data property. This difference is declared in
`risen/exorcisms.json`:

- `fn`: `parse`
- `when`: a predicate that re-runs the parse regex over the single string
  argument, returns `false` if any key or value would throw a `URIError` (in
  which case corpse and risen both throw identically, so they do not differ),
  and otherwise returns `true` iff some key decodes to `__proto__`.
- `reason`: GHSA-hxcm-v35h-mg2x.
- `witnesses`: `"__proto__=x"`, `"a=b&__proto__=y&c=d"`,
  `"%5F%5Fproto%5F%5F=encoded"` (percent-encoded `__proto__`), `"__proto__"`
  (bare key, empty value), and `"?__proto__=lead"` (leading `?` stripped).
  Each was verified to satisfy the predicate and to produce a genuine corpse/risen
  difference.

The predicate was validated against 600,000 randomized `parse` inputs: it
selects an input if and only if corpse and risen actually differ on it — zero
false positives and zero false negatives.

No security fix was needed for `stringify`; it is unchanged and produced zero
differences across 200,000 randomized inputs.

## Could not modernize / preserved deliberately

- **The parsing/serialization algorithm.** Beyond the `__proto__` safety fix, it
  is already modern-compatible ES5. Rewriting it (e.g. to use
  `URLSearchParams`) would change observable behaviour — for example
  `URLSearchParams` treats `+` as a space on parse, collapses repeated keys
  differently, and does not reproduce the `=c` fragment quirk seen in
  `parse('a&b=&=c&d') => { a:'', b:'', c:'', d:'' }`. Behaviour is sacred
  (rule 1), so the algorithm is kept as-is.
- **Known behavioural quirks are preserved intentionally**, including: a key
  fragment with no name but a value (`=c`) being parsed with the value text as
  the key; last-write-wins on repeated keys; and propagation of `URIError` from
  the built-in codecs rather than any custom error class.
- **LICENSE** is preserved byte-for-byte, including its original copyright line
  and trailing blank line. No authorship was added (rule 5).

## Verification performed

- `diff corpse/LICENSE risen/LICENSE` — identical.
- `node --throw-deprecation --test` in `risen/` — 19/19 pass, no deprecations.
- `node --throw-deprecation -e 'require("./index.js")'` — loads clean on Node 22,
  exports `stringify`/`parse` with arities 2/1.
- Differential trial: 600,000 randomized `parse` inputs and 200,000 randomized
  `stringify` inputs. Every corpse/risen difference was selected by the exorcism
  predicate; no differences occurred outside it; `stringify` produced none.
- All five exorcism witnesses satisfy the predicate and demonstrate a real
  corpse/risen difference.
