# RESURRECTION.md — querystring@0.2.1

## Summary

`querystring@0.2.1` is a userland CommonJS copy of Node's legacy `querystring`
module ("for all engines"). The corpse already loads and runs on Node.js 22
without modern-syntax problems, has **no runtime dependencies**, and already
carries the one security mitigation relevant to this package (the `maxKeys`
pair-count cap). The resurrection is therefore a behaviour-preserving
modernization: the risen package is byte-for-byte equivalent in observable
behaviour and differs only in source style, dead-code/type hygiene, and
packaging metadata.

**No behaviour changed. There are no exorcisms** (see "Security advisories"
below), so `risen/exorcisms.json` was intentionally not created.

## Verification

- All four exports in `surface.json` are preserved with identical names,
  arities, aliasing, return values, and thrown error classes:
  `decode === parse`, `encode === stringify`.
- A differential trial of **80,000 calls** (20,000 iterations × 4 exports) with
  randomized inputs — including malformed percent sequences, lone surrogates,
  custom `sep`/`eq`, `maxKeys` edge cases (0, negative, 1, 1000), non-object
  inputs, nested arrays, non-finite numbers, `undefined`/object values, and
  prototype-polluting keys like `hasOwnProperty` — reported **0 differences**
  between corpse and risen.
- The behavioural test suite (`risen/test/`) runs clean on Node v22.22.2 with
  `node --throw-deprecation --test`: 23/23 pass, confirming no deprecation
  warnings originate from the package's own code.

## What changed and why

### Runtime code (behaviour-preserving)

- **`decode.js`** — rewritten with `const`/`let` and no deprecated string
  methods. `String.prototype.substr` (a deprecated/legacy API) was replaced
  with `String.prototype.substring`. In this code the arguments are always
  non-negative (`idx >= 0`), so `substr(0, idx)` ≡ `substring(0, idx)` and
  `substr(idx + 1)` ≡ `substring(idx + 1)`. The substitution is exactly
  behaviour-preserving for the only argument ranges reachable here. Logic,
  `maxKeys` default of `1000`, `+`→space handling, duplicate-key array
  promotion, and the safe `Object.prototype.hasOwnProperty.call` guard are all
  unchanged.
- **`encode.js`** — rewritten with `function` declarations and `const`/`let`;
  control flow and output identical. The quirk where a finite number is
  returned as a **number** (not a string) from the primitive stringifier was
  preserved verbatim; `encodeURIComponent` coerces it downstream, so output is
  unchanged. A comment now documents this deliberately.
- **`index.js`** — unchanged except formatting. Still CommonJS; `require()`
  returns the same four exports with the same aliasing.

### Types (type-only; no runtime effect)

- **`decode.d.ts`** — removed the `options.decodeURIComponent` parameter from
  the type. The autopsy flagged that the published types advertised this hook
  but the runtime has **never** read it (it always uses the global
  `decodeURIComponent`). Honoring the option at runtime would change behaviour
  and violate rule 1, so instead the dead option was removed from the
  declaration to make the type match reality. A note records this.
- **`encode.d.ts`, `index.d.ts`** — unchanged.

### Packaging

- **`package.json`**
  - Removed the three dead `devDependencies` (`test ~0.x.0`, `retape ~0.x.0`,
    `tape ~0.1.5`) — all abandoned test tooling (autopsy "Dead dependencies").
    No runtime dependencies existed and none were added.
  - Added `"types": "index.d.ts"` so the shipped type definitions are actually
    referenced (autopsy noted they were orphaned).
  - Replaced the broken `scripts.test` (it pointed at a `test/` directory that
    never shipped) with `node ./test/index.js`, which runs the new suite.
  - `version`, `name`, `author`, `license`, `engines`, `repository`, and `bugs`
    are unchanged.
- **`README.md`, `CHANGELOG.md`, `LICENSE`** — copied unchanged, preserving all
  copyright and author attribution. Nothing was added attributing the
  resurrection to anyone.

### Tests (new)

- The corpse's `package.json` referenced a `test/` directory, but **no tests
  shipped** in the tarball (autopsy "Missing test suite"). There was therefore
  no original test to keep, weaken, or delete. A new behavioural suite derived
  from the autopsy's EARS statements was added under `risen/test/`, using only
  the Node.js standard library (`node:test`, `node:assert`). No test was relaxed
  to pass.

## Dependencies replaced

None. The corpse had zero runtime dependencies and the risen package adds zero
third-party dependencies. Dead dev-only tooling was removed (see above); the new
tests rely solely on the Node.js standard library.

## Security advisories addressed

- **Query-string parse DoS (unbounded key count).** Node's historic
  `querystring` DoS class is mitigated by the `maxKeys` default of `1000`, which
  the corpse **already implements** (`decode.js`) and the risen package
  preserves identically. Because this guard is unchanged relative to the corpse,
  it introduces **no observable difference**, and therefore no exorcism is
  warranted or declared.

No other advisory is evidenced by the shipped corpse (it has no runtime deps and
no network/filesystem/`Buffer` behaviour). Per rule 4, an exorcism is only valid
to declare a security- or correctness-fix difference described in the autopsy;
since the risen package introduces no such difference, `risen/exorcisms.json`
was deliberately **not** created.

## Could not modernize / left as-is

- **`engines.node: ">=0.4.x"`** was left unchanged to avoid a packaging-level
  behaviour change. The code runs on Node 22; the field reflects the original
  author's minimum and narrowing it could break the trial's expectations around
  packaging metadata. It is a declaration only and does not affect runtime
  behaviour.
- **Legacy/"all engines" framing.** The package exists to shim Node core for old
  engines; modern code should prefer `URLSearchParams` (autopsy "Cause of
  death"). Migrating consumers to `URLSearchParams` is out of scope — it would
  change the public API and violate rule 1. The resurrection keeps the existing
  API intact.
- **`options.decodeURIComponent` / encoder override hooks.** Not implemented at
  runtime in the corpse; left unimplemented to preserve behaviour (the dead type
  was removed, as noted). Adding real override hooks would be a new feature and a
  potential behavioural change, so it was not done.
