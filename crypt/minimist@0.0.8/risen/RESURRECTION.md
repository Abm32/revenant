# Resurrection of minimist 0.0.8

## Changes
- `setKey` and a new `isConstructorOrProto` helper ported from upstream minimist 0.2.4 (`oracle/corpse/index.js`). Only the prototype-pollution guard was taken. Upstream's other changes (`opts['--']`, `allBools`, string aliases, `--key -x` handling) were NOT ported, to keep behaviour identical to 0.0.8.
- Removed the unused `longest` helper.
- Added `engines.node >=22`. Removed `.travis.yml` (it targeted Node 0.8/0.10).
- Still CommonJS; `require()` works. LICENSE is unchanged.

## Dependencies
No runtime dependencies, so none replaced or added. Dev dependencies (`tape`, `tap`) are unchanged. The existing tests pass (100/100) and were not modified.

## Advisories
- GHSA-vh95-rmgr-6w4m: fixed by the upstream guard (`__proto__` keys and `constructor` keys that resolve to a function are skipped; `Object/Number/String/Array.prototype` are never written to). Declared as an exorcism in `exorcisms.json`.
- GHSA-xvch-5gv4-984h: fixed by the same `setKey` port. Same exorcism.

## Not modernized
Source stays ES5 (`var`, function expressions) to avoid any behaviour drift. Dev dependencies are old.
