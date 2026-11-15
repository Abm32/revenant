# Resurrection: querystringify@0.0.4

## Summary

`risen/` is a modernized copy of `querystringify@0.0.4`. It keeps the public
API (`parse`, `stringify`), the CommonJS module format, and all behaviour of
the corpse, except for one declared security fix in `parse`.

## What changed

### `parse` — prototype-pollution guard (GHSA-hxcm-v35h-mg2x)

The corpse writes every parsed key directly onto the result object:

```js
result[decodeURIComponent(part[1])] = decodeURIComponent(part[2]);
```

A key that names a property inherited from `Object.prototype` (for example
`toString`, `valueOf`, `hasOwnProperty`, `constructor`, `isPrototypeOf`,
`propertyIsEnumerable`, `toLocaleString`, `__defineGetter__`,
`__defineSetter__`, `__lookupGetter__`, `__lookupSetter__`) is therefore
overridden by an attacker-controlled own property.

The risen `parse` skips assignment when the key is not already one of our own
keys yet still resolves on the result object — i.e. it is an inherited built-in:

```js
if (!has.call(result, key) && (key in result)) continue;
result[key] = value;
```

This blocks the whole class of built-in overrides while leaving every other
input untouched.

Behaviour deliberately preserved (not changed by the fix):

- Ordinary duplicate keys keep the corpse's "last value wins" rule. After the
  first assignment the key is an own property, so the guard lets later
  occurrences overwrite it (`a=1&a=2` -> `{ a: '2' }`).
- `__proto__=<string>` is a no-op in the corpse too (assigning a string to
  `__proto__` does not change the prototype and creates no own property), so
  corpse and risen agree and this key is **not** treated as vulnerable.
- `decodeURIComponent` is used exactly as in the corpse. The corpse's
  `URIError` on malformed escapes (`%`, `%E0%A4%A`, ...) is preserved.

### Minimal fix only — rejected upstream drift

The upstream fixed version (`2.0.0`, in `oracle/corpse`) bundles a second,
unrelated change: a private `decode()` helper that runs
`input.replace(/\+/g, ' ')` before `decodeURIComponent`, turning `+` into a
space. The advisory GHSA-hxcm-v35h-mg2x is about prototype pollution only; it
says nothing about `+` decoding. Porting that `+`-to-space change would alter
`parse` output on inputs the advisory never makes the corpse vulnerable on
(for example `a=1+2` -> `{ a: '1 2' }` instead of the corpse's `{ a: '1+2' }`).
That is drift, so it was **not** ported. Only the prototype-pollution guard was
taken from upstream, and it was adapted so that ordinary duplicate keys keep the
corpse's last-wins behaviour rather than upstream's first-wins behaviour (which
is a side effect of upstream's blunt `if (key in result) continue;`).

### `stringify`

Unchanged. The advisory does not concern it and its behaviour is preserved
byte-for-byte.

## Dependencies replaced

None. The corpse has no runtime dependencies, and none were added. The stale
`devDependencies` (`assume@1.4.x`, `istanbul@0.4.x`, `mocha@2.4.x`,
`pre-commit@1.1.x`) were dropped because they are 2015-era majors that do not
install cleanly or run on Node.js 22 and are not needed: the tests were
rewritten against Node's built-in test runner (`node:test` / `node:assert`),
which adds no third-party dependency.

## Advisories

`advisories-input.json` lists exactly one advisory for this version:

- **GHSA-hxcm-v35h-mg2x** — Prototype Pollution in querystringify (fixed in
  2.0.0). **Status: fixed.** The fix is the `parse` guard described above. It
  changes observable behaviour only for the vulnerable class of inputs, which is
  declared in `risen/exorcisms.json` (`fn: parse`). See `risen/advisories.json`.

No other advisory was considered or acted on.

## Exorcism

`risen/exorcisms.json` declares the single behaviour change for `parse`. Its
`when` predicate selects exactly the queries whose first occurrence of a key
resolves to an inherited built-in property (excluding `__proto__`, where
string assignment is a harmless no-op and corpse and risen agree). On those
inputs the corpse overrides a built-in and the risen package does not, so the
two genuinely differ; on every other input they are identical. Nine concrete
witnesses are included, each verified to match the predicate and to produce a
real corpse-vs-risen difference.

## Node.js 22

- Module format kept as CommonJS; `require('querystringify')` still works.
- `engines` set to `>=22`.
- Loads and runs with no deprecation warnings from the package's own code.

## Could not modernize

Nothing was left un-modernized. The corpse referenced a `test.js` in its
`package.json` scripts, but no such file existed in the corpse, so there were no
original tests to carry forward; a fresh suite covering the documented behaviour
and the security fix was added instead.
