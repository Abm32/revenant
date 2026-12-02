# Resurrection: deep-extend 0.4.2

## Changes
- `lib/deep-extend.js`: replaced `new Buffer(n)` (DEP0005 deprecation warning on Node 22) with `Buffer.alloc(n)`. Both return a zero-filled buffer, and `val.copy` overwrites the contents, so behaviour is unchanged.
- Added a trailing semicolon after the exported function expression (cosmetic).
- `package.json`: `engines` is now `node >=22`, and the `iojs` entry is removed.
- The module is still CommonJS, so `require()` works as before. LICENSE and copyright notices are unchanged.

## Dependencies
None at runtime, and none added. The original package had no tests (they were removed from the npm package in 0.4.1), so there was no suite to run. I ran a small manual comparison against the corpse.

## Advisories
- **GHSA-hr2v-3952-633q** (prototype pollution): fixed. I ported only the upstream 0.5.1 guard, `safeGetProperty`. It returns `undefined` for the key `__proto__` when reading from both target and source. A source with an own `__proto__` key (for example from `JSON.parse`) used to merge into `Object.prototype`. Now the value read for that key is `undefined`, so nothing is merged into the prototype. Other upstream changes were not imported, such as the copyright year. Only the `Buffer.alloc` change was taken, and it is the same modernization described above. The fix is declared as an exorcism in `exorcisms.json`. Its predicate matches any input where a source, at any nesting depth, has an own `__proto__` key holding an object.

## Not modernized
Nothing known.
