# Autopsy: minimist@0.0.8

Line numbers refer to `corpse/index.js` unless stated otherwise. They were counted by hand from the file, so treat them as approximate (within a few lines).

## Identity

- Name: `minimist`
- Version: `0.0.8`
- `main`: `index.js` (`package.json`)
- `module`: not declared
- `exports`: not declared
- `bin`: not declared
- Module format: CommonJS (`module.exports = function ...`, line 1). No ESM syntax.
- Declared `engines`: none. `.travis.yml` tests Node 0.8 and 0.10 only.
- Runtime dependencies: none. Dev dependencies: `tape ~1.0.4`, `tap ~0.4.0`.
- License: MIT.

## Public API

The module has a single export: the function itself (`module.exports`). It has no named properties.

### `parseArgs(args, opts = {})`

- Observed signature: `function (args, opts)`, arity 2 (line 1). The README documents it as `parseArgs(args, opts={})`.
- `args`: an array of strings, normally `process.argv.slice(2)`. The code calls `args.indexOf`, `args.slice` and `args.length`. `test/dotted.js` passes `''` and the parse still succeeds.
- `opts` (optional, defaults to `{}`, line 2). Recognised keys:
  - `opts.boolean`: a string or an array of strings. Names that are always booleans.
  - `opts.string`: a string or an array of strings. Names that are always strings.
  - `opts.alias`: an object mapping a name to a string or an array of strings.
  - `opts.default`: an object mapping a name to a default value.
- Returns an object `argv`. `argv._` is an array of positional arguments. Other keys hold parsed options, and dotted keys create nested objects.

## Behaviour

- WHEN `opts` is falsy THE PACKAGE SHALL treat it as `{}`. (line 2)
- WHEN a name is listed in `opts.boolean` THE PACKAGE SHALL set it to its `opts.default` value, or `false` if there is no default, before parsing. (lines 6-8, 27-29)
- WHEN `opts.boolean` or `opts.string` is a single value or an array THE PACKAGE SHALL accept both, and SHALL ignore falsy entries. (lines 6, 10)
- WHEN `opts.alias` maps a key to one or more names THE PACKAGE SHALL treat all of them as mutually aliased. Setting any one of them SHALL set the others to the same value. (lines 14-22, 44-46)
- WHEN `args` contains `'--'` THE PACKAGE SHALL not parse anything after the first `'--'`, and SHALL append those items unchanged to `argv._` after parsing. (lines 33-36, 143-145; readme: "Any arguments after `'--'`...")
- WHEN an argument matches `--key=value` THE PACKAGE SHALL set `key` to `value`. The value may be empty and may contain newlines. (lines 52-57)
- WHEN an argument matches `--no-key` THE PACKAGE SHALL set `key` to `false`. (lines 59-61)
- WHEN an argument matches `--key` and the next argument exists, does not start with `-`, and `key` (and its alias) is not boolean THE PACKAGE SHALL consume the next argument as the value. (lines 63-70)
- WHEN `--key` is followed by the literal `true` or `false` THE PACKAGE SHALL set the boolean value and consume it. (lines 72-75)
- WHEN `--key` has no usable value THE PACKAGE SHALL set `key` to `true`, or to `''` if `key` is in `opts.string`. (lines 76-78)
- WHEN a short group such as `-abc` is given THE PACKAGE SHALL set each letter except the last to `true` (or `''` if it is a string option). (lines 80-107)
- WHEN a letter in a short group is followed by a numeric-looking tail (for example `-n5`) THE PACKAGE SHALL set that letter to the tail and stop processing the group. (lines 92-97; readme example `n: 5`)
- WHEN the next character in a short group is a non-word character THE PACKAGE SHALL set the current letter to the rest of the argument. (lines 99-103)
- WHEN the last letter of a short argument has no value attached THE PACKAGE SHALL consume the next argument as its value unless that argument starts with `-`, or the key is boolean. (lines 109-116)
- WHEN `-b 123` is given and `b` is in `opts.boolean` THE PACKAGE SHALL set `b` to `true` and push `'123'` (a string) to `argv._`. (`test/parse_modified.js`)
- WHEN the last short key is followed by an argument that contains `true` or `false` anywhere THE PACKAGE SHALL set `key` to `args[i+1] === 'true'` and consume it. (lines 117-120). This regex is unanchored.
- WHEN `-x '\t'` is given THE PACKAGE SHALL set `x` to `'\t'`. (`test/whitespace.js`)
- WHEN an argument is not an option THE PACKAGE SHALL push it to `argv._`, converted to a number if it looks numeric, unless `opts.string` includes `'_'`. (lines 126-130)
- WHEN a value looks numeric and the key is not in `opts.string` THE PACKAGE SHALL convert it with `Number`. Numeric means decimal, signed decimal, exponent, or `0x` hex. (lines 38-41, `isNumber` near the end of the file; readme: "Numeric-looking arguments will be returned as numbers")
- WHEN a key is set more than once THE PACKAGE SHALL collect the values into an array. The exception is an existing value that is `undefined` or a boolean, which is overwritten. (`setKey`)
- WHEN a key contains dots THE PACKAGE SHALL create nested objects, for example `--a.b 22` gives `argv.a.b === 22`. (`setKey`; `test/dotted.js`)
- WHEN a key in `opts.default` is not present in `argv` after parsing THE PACKAGE SHALL set it, and its aliases, to the default value. Dotted keys are supported. (lines 133-141; `test/dotted.js`)
- WHEN parsing finishes THE PACKAGE SHALL return `argv`, and SHALL always include the `_` array. (line 147)

### Error behaviour

- The code contains no `throw` statements and does not validate input.
- WHEN `args` is `undefined` or `null` THE PACKAGE SHALL throw a native `TypeError` at `args.indexOf` (line 33). This is inferred from the code and was not run.
- WHEN `args` is a number or a plain object without `indexOf` THE PACKAGE SHALL throw a native `TypeError` at the same line. This is also inferred.
- WHEN a key path passes through an existing non-object value (for example `--a=1 --a.b=2`) THE PACKAGE SHALL attempt to set a property on a primitive. In sloppy mode this fails silently. The file has no `'use strict'`, so no throw is expected. This is inferred.

## Cause of death

- No deprecated Node.js APIs are used. The code is ES3/ES5 style: `var`, `Array.prototype.forEach`, `Object.keys`, `Array.isArray`.
- `longest` is defined but never used (dead code).
- The package has no runtime dependencies, so it has no dead dependencies. The dev dependencies `tape ~1.0.4` and `tap ~0.4.0` are very old.
- Node.js assumptions: CI targets only Node 0.8 and 0.10. `package.json` declares no `engines`.
- `testling` browser config points to `ci.testling.com`, and `.travis.yml` uses `secure.travis-ci.org`. Both services are defunct.
- Visible code evidence of prototype pollution. `setKey` walks user-controlled dotted keys with `o[key]` and assigns without blocking `__proto__`, `constructor` or `prototype`. `hasKey` has the same walk. An argument such as `--__proto__.x=1` would therefore reach `Object.prototype`. This matches the publicly reported minimist prototype-pollution class of advisories. I can't confirm advisory IDs or affected ranges offline, so I list none.
- The unanchored `/true|false/` test (lines 117-120) is a behavioural quirk. For example, `-k xtruex` sets `k` to `false`.
- `/^--.+=/` with `[\s\S]` is a workaround for old regex limitations, which shows the age of the code.
- Other quirks:
  - `aliases[key] ? !flags.bools[aliases[key]]` coerces an array to a string, so only the first alias is checked reliably when there are several.
  - A `--` check on `args` uses `indexOf`, so a string `args` behaves differently from an array.

## Uncertainties

- The export names: the package exports one anonymous function (`module.exports`, arity 2). The trial's loader reports it under two names, `default` and `module.exports`, both arity 2. Both names refer to the same function, so `surface.json` lists both with identical params.
- `surface.json` types `opts.boolean` and `opts.string` as `array`, although the code also accepts a single string. This is a subset of accepted input, so the trial will not exercise the single-string form.
- I did not run any code, so the error behaviours above are read from the code and not observed.
- The exact advisory IDs and fixed versions are unknown, because I have no network access and the corpse contains no advisory data.
- I did not read the contents of `test/parse.js`, `test/dash.js`, `test/default_bool.js`, `test/long.js` or `test/short.js`. Only the behaviour of `index.js`, the README and three test files is cited above.
- Behaviour for an `args` that is a string (as in `test/dotted.js`) is only partly characterised. `''` yields no options.
- Behaviour when `opts.default` values are non-primitive, or when `opts.alias` contains cycles or non-string values, was not analysed.
- The README's `opts` documentation does not mention the `'_'` string option (line 128). The code supports it.
