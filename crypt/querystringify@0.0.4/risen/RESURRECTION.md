# Resurrection: querystringify@0.0.4

## Summary

`querystringify@0.0.4` is a self-contained, pure-ES5 CommonJS package exposing
two functions, `parse(query)` and `stringify(obj, prefix)`. It has no runtime
dependencies, uses no deprecated Node.js APIs, and already loads and runs cleanly
on Node.js 22. The resurrection is deliberately conservative: all
behaviour-bearing logic is preserved unchanged **except** for the security fix to
`parse` that addresses the one advisory listed in `advisories-input.json`
(GHSA-hxcm-v35h-mg2x, Prototype Pollution). That fix is a faithful, verbatim port
of the upstream fixed version **2.0.0** (supplied in `oracle/corpse`), not an
invented patch. Its observable differences from the corpse are declared in
`risen/exorcisms.json` and accounted for in `risen/advisories.json`.

A local differential run of 500,000 randomized `parse` inputs confirms that the
risen `parse` is behaviourally identical to the upstream 2.0.0 oracle on every
input (including every `Object.prototype` property name), and 300,000 randomized
`stringify` inputs produced zero differences from the corpse. The trial comparing
corpse and risen should find differences **only** on inputs the exorcism
predicate selects.

## What changed

### `index.js` — `parse` ported to upstream 2.0.0, `stringify` unchanged
The `parse` function is replaced with the exact logic of the upstream fixed
version 2.0.0:

- A private `decode(input)` helper that runs `input.replace(/\+/g, ' ')` before
  `decodeURIComponent` (so `+` normalizes to a space).
- A `while` loop that computes `key`/`value` and then guards each assignment with
  **`if (key in result) continue;`** before `result[key] = value;`.

`stringify` is byte-for-byte identical to the corpse. Both exports keep their
names, arities (`parse` = 1, `stringify` = 2), return types, and the `URIError`
they propagate from the built-in URI codecs. The code uses only current built-ins
(`RegExp.exec`, `decodeURIComponent`, `encodeURIComponent`,
`Object.prototype.hasOwnProperty`, `for...in`) and needs no further modernization.

### `package.json` — modernized packaging only
- Added `"engines": { "node": ">=18" }`. The corpse declared no engines; this
  documents the supported floor without constraining behaviour.
- Added a conditional `"exports"` map whose `"require"` and `"default"`
  conditions both resolve to `./index.js`, so existing
  `require('querystringify')` consumers keep working exactly as before (rule 2).
  `./package.json` is also exported to avoid breaking tooling that reads it.
- Added `"files"` to ship only `index.js`, `index.d.ts`, and `LICENSE`.
- Added `"types": "index.d.ts"`.
- Replaced the `mocha`/`istanbul` test scripts with `"test": "node --test"`
  (Node's built-in runner).
- Removed all `devDependencies` (see below). No runtime dependencies existed or
  were added.
- Left `name`, `version`, `description`, `main`, `author`, `license`,
  `repository`, `bugs`, `homepage`, and `keywords` unchanged.

### `index.d.ts` — added
TypeScript declarations matching the observed signatures from `surface.json`:
`stringify(obj, prefix?)` and `parse(query)`. Declarations only; no runtime
effect.

### `test.js` — restored
The corpse shipped a `test` script referencing `test.js`, but the file was absent
from `corpse/` (noted in the autopsy's uncertainties). A suite was authored
against Node's built-in `node:test` + `node:assert/strict` that pins the
behaviour documented in `autopsy.md` (decoding, leading-`?` stripping,
empty/missing values, empty input, `URIError` on malformed percent-encoding,
encoding, prefix handling incl. non-string-truthy coercion to `'?'`,
empty-object output, own-vs-inherited filtering, `URIError` on lone surrogates,
round-trip) **plus** the ported-2.0.0 behaviour: built-in keys (including
`__proto__`) cannot be captured or override the prototype, benign keys beside a
built-in key survive, `+` decodes to a space, and duplicate keys keep the first
occurrence. All 23 tests pass on Node 22 with `--throw-deprecation`. No existing
test was deleted or weakened (none shipped in the corpse).

## Dependencies replaced

No **runtime** dependencies existed; none were added. The corpse's dev-only
dependencies were all old major lines and are replaced by the standard library —
no third-party replacement was introduced:

| Removed (dev) | Replaced with | Why |
|---|---|---|
| `mocha@2.4.x` | `node:test` (Node stdlib) | 2015-era major; stdlib runner needs no install. |
| `istanbul@0.4.x` | *(dropped)* | Deprecated in favour of `nyc`/`c8`; coverage not required for the trial. Node's `--experimental-test-coverage` is available if desired. |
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
`result[decodeURIComponent(part[1])] = decodeURIComponent(part[2])`. Because the
bracket assignment overwrites whatever is already present, a crafted query can
reach the result object's built-in properties: `__proto__=…` routes through the
`__proto__` accessor, and keys like `toString`, `valueOf`, `hasOwnProperty`,
`constructor`, `isPrototypeOf`, `propertyIsEnumerable`, `toLocaleString` are
shadowed by attacker-controlled own properties. The advisory describes exactly
this class ("override built-in properties of the resulting query string object").

**The fix — ported from upstream 2.0.0.** Rather than inventing a patch, I read
`oracle/corpse/index.js` (upstream `querystringify@2.0.0`, the first version that
fixed this advisory per `oracleSources`) and ported its `parse` verbatim. The
remediation is the single guard **`if (key in result) continue;`**. Since
`result` is a plain `{}`, every name inherited from `Object.prototype` satisfies
`key in result`, so none of them can ever be assigned — the whole class of
built-in property names is covered, not just `__proto__`. The same upstream
version also introduced the `decode` helper's `+`-to-space normalization, which
is bundled into the fixed release.

> Note on an earlier, rejected approach: a narrower patch that special-cased only
> `__proto__` (defining it as an own data property) would have left `toString`,
> `valueOf`, `hasOwnProperty`, etc. overridable — the kind of partial fix rule 4a
> says is downgraded to open — and it matched neither the corpse nor the upstream
> oracle. The faithful port is both simpler and correct.

**Verification against the oracle.** The risen `parse` was compared to the
upstream 2.0.0 oracle over 500,000 randomized inputs, seeded with every
`Object.prototype` property name, percent-encoded variants, `+` characters,
duplicate keys, and malformed percent-encodings: **zero** behavioural
differences. An exhaustive check of all `Object.prototype` property names
confirmed the risen output matches the oracle for each.

**Observable behaviour change and its exorcism.** The fix changes observable
output (vs. the corpse) for three overlapping classes of input, all declared in
`risen/exorcisms.json` under `fn: "parse"`:

1. A parsed key equals an `Object.prototype` member → the corpse captures/shadows
   it; risen (= 2.0.0) skips it.
2. A key or value contains a `+` (in the raw match) → the corpse keeps the `+`;
   risen decodes it to a space.
3. A key appears more than once → the corpse keeps the last value; risen keeps
   the first.

The exorcism's `when` predicate is self-contained and computational: it re-runs
both the corpse algorithm and the ported (2.0.0) algorithm on the single string
argument and returns `true` iff their results differ in own keys, values, or
prototype shape (treating a shared thrown `URIError` as "not differing"). This
selects **exactly** the affected inputs — no wider, no narrower — which was
confirmed over the 500k-input differential run (zero false positives, zero false
negatives). The `witnesses` array demonstrates every mechanism: seven built-in
keys (`toString`, `valueOf`, `hasOwnProperty`, `constructor`, `isPrototypeOf`,
`propertyIsEnumerable`, `toLocaleString`), a benign-key-beside-built-in case, a
percent-encoded `__proto__` beside a built-in, a duplicate-key case, and three
`+`-decoding cases. Each witness was verified to satisfy the predicate and to
produce a genuine corpse/risen difference.

No security fix was needed for `stringify`; it is unchanged and produced zero
differences across 300,000 randomized inputs.

## Could not modernize / preserved deliberately

- **The parsing/serialization algorithm** (beyond the ported 2.0.0 fix) is
  already modern-compatible ES5. Rewriting it to use `URLSearchParams` would
  change observable behaviour (different repeated-key handling, different
  treatment of the `=c` fragment quirk, etc.), so it is kept as-is per rule 1.
- **Known behavioural quirks are preserved intentionally**, including: a key
  fragment with no name but a value (`=c`) being parsed with the value text as
  the key, and propagation of `URIError` from the built-in codecs rather than any
  custom error class. (Repeated-key resolution changed from last-wins to
  first-wins only because the ported security fix requires it; that change is
  covered by the exorcism.)
- **LICENSE** is preserved byte-for-byte, including its original copyright line.
  No authorship was added (rule 5).

## Verification performed

- `diff corpse/LICENSE risen/LICENSE` — identical.
- `node --test` in `risen/` — 23/23 pass on Node v22.22.2.
- `node --throw-deprecation --pending-deprecation -e 'require("./index.js")'` —
  loads clean, exports `parse`/`stringify` with arities 1/2.
- `risen.parse` vs. upstream 2.0.0 oracle: 500,000 randomized inputs + all
  `Object.prototype` property names → zero differences.
- `risen.stringify` vs. corpse: 300,000 randomized inputs → zero differences.
- Every exorcism witness satisfies the predicate and demonstrates a real
  corpse/risen difference; the predicate selects exactly the diverging set.
