// Trial input generation (revenant-core task 9.3, 9.4; hardened in
// revenant-hardening task 4.5).
// Contract: see .kiro/specs/revenant-core/design.md ("Trial harness",
// `arbitraries.ts`), Requirement 7.2, 7.9, and
// .kiro/specs/revenant-hardening/design.md ("Arbitraries for
// optional/structured params"), Requirement 4.1, 4.2.
//
// Maps a parameter spec to a `fast-check` arbitrary that includes the boundary
// values called for by the design (empty string, 0, -0, NaN, large integers,
// empty array, nested objects). The generated values must be JSON-serializable
// so they can cross the IPC boundary to the package child processes.
//
// Seeded and reproducible (Requirement 7.9 / Property 12): `generateInputs`
// uses `fc.sample` with the given seed, so the same seed yields the same input
// sequence for the same export. Seeding behaviour is unchanged by hardening.

import fc from "fast-check";
import type {
  ExercisedParam,
  ExportPlan,
  ParamSpec,
  ScalarKind,
  VerifiableExport,
} from "./surface";

/** A large integer boundary that stays an exact IEEE-754 double. */
const BIG_INT = Number.MAX_SAFE_INTEGER;

/** Boundary-heavy number arbitrary. Includes 0, -0, NaN, ±Infinity, and large
 *  magnitudes so corpse/risen numeric edge cases are exercised (design.md). */
const numberArb: fc.Arbitrary<number> = fc.oneof(
  fc.constantFrom(0, -0, Number.NaN, Infinity, -Infinity, 1, -1, BIG_INT, -BIG_INT),
  fc.integer(),
  fc.double({ noDefaultInfinity: false, noNaN: false }),
);

/** Boundary-heavy string arbitrary: empty string, whitespace, unicode. */
const stringArb: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom("", " ", "\n", "0", "null", "undefined", "💀"),
  fc.string(),
);

/**
 * Security-relevant strings for the attack-input search (revenant-hardening
 * Requirement 11.5): the own property names of `Object.prototype` (for example
 * `toString`, `valueOf`, `hasOwnProperty`), plus `__proto__`, `constructor`,
 * and `prototype`. A prototype-pollution or built-in-override fix must behave
 * correctly on these keys; the corpse and the upstream fixed version differ on
 * exactly such inputs. Pure, deterministic (the set is fixed),
 * JSON-serializable.
 */
export function securityStrings(): string[] {
  const names = new Set<string>(Object.getOwnPropertyNames(Object.prototype));
  names.add("__proto__");
  names.add("constructor");
  names.add("prototype");
  return [...names];
}

const SECURITY_STRINGS = securityStrings();

/**
 * A string arbitrary biased toward the security-relevant strings, used only by
 * the attack-input search (Requirement 11.5). It draws either a bare
 * security-relevant key, that key folded into a `key=value` query fragment, or
 * an ordinary generated string, so generated query strings and object keys
 * exercise the built-in-override surface. Seeded like every other generator.
 */
export const attackStringArb: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(...SECURITY_STRINGS),
  fc.constantFrom(...SECURITY_STRINGS).map((k) => `${k}=pwned`),
  fc.constantFrom(...SECURITY_STRINGS).map((k) => `a=1&${k}=pwned&b=2`),
  stringArb,
);

/** A JSON-serializable scalar used inside generated arrays and objects. */
const jsonScalarArb: fc.Arbitrary<unknown> = fc.oneof(
  stringArb,
  numberArb,
  fc.boolean(),
  fc.constant(null),
);

/** Arrays include the empty array and arrays of mixed scalars. */
const arrayArb: fc.Arbitrary<unknown[]> = fc.oneof(
  fc.constant([] as unknown[]),
  fc.array(jsonScalarArb, { maxLength: 6 }),
);

/** Plain objects, including the empty object and one nested level. Used when an
 *  `object` parameter has no declared key shape. */
const objectArb: fc.Arbitrary<Record<string, unknown>> = fc.oneof(
  fc.constant({} as Record<string, unknown>),
  fc.dictionary(fc.string({ maxLength: 8 }), jsonScalarArb, { maxKeys: 5 }),
  fc.dictionary(
    fc.string({ maxLength: 8 }),
    fc.dictionary(fc.string({ maxLength: 6 }), jsonScalarArb, { maxKeys: 3 }),
    { maxKeys: 3 },
  ),
);

/** Map a single scalar/aggregate kind to its arbitrary. `unknown` has no
 *  mapping and must be filtered out before this is called (see `planExport`). */
export function arbitraryForKind(kind: Exclude<ScalarKind, "unknown">): fc.Arbitrary<unknown> {
  switch (kind) {
    case "string":
      return stringArb;
    case "number":
      return numberArb;
    case "boolean":
      return fc.boolean();
    case "array":
      return arrayArb;
    case "object":
      return objectArb;
  }
}

/**
 * Map one parameter spec to an arbitrary (Requirement 4.1).
 *
 *  - `literals` ⇒ a value drawn from the closed set (`fc.constantFrom`);
 *  - `object` with `keys` ⇒ a record over the known keys, each generated from
 *    its own spec, with optional keys sometimes absent (`requiredKeys`);
 *  - otherwise the scalar/aggregate arbitrary for `spec.kind`.
 *
 * The caller guarantees the spec is generatable (see `surface.isGeneratable`);
 * a bare `unknown` kind with no literals has no arbitrary and throws here.
 * All generated values remain JSON-serializable for the IPC boundary.
 */
export function arbitraryForSpec(spec: ParamSpec): fc.Arbitrary<unknown> {
  if (spec.literals && spec.literals.length > 0) {
    return fc.constantFrom(...spec.literals);
  }
  if (spec.kind === "object" && spec.keys && spec.keys.length > 0) {
    const shape: Record<string, fc.Arbitrary<unknown>> = {};
    const requiredKeys: string[] = [];
    for (const key of spec.keys) {
      shape[key.name] = arbitraryForSpec(key.spec);
      if (!key.spec.optional) requiredKeys.push(key.name);
    }
    return fc.record(shape, { requiredKeys });
  }
  if (spec.kind === "unknown") {
    throw new TypeError("arbitraryForSpec: cannot generate a value for an `unknown` kind");
  }
  return arbitraryForKind(spec.kind);
}

/**
 * Build one exercised parameter's arbitrary, wrapping optional-but-generatable
 * parameters so both the present and absent cases are exercised. An absent
 * optional is represented by the sentinel {@link OMIT}; `argsForPlan` drops
 * trailing omitted arguments so the call sees a shorter tuple (Requirement
 * 4.2). Present values and the tuple stay JSON-serializable.
 */
const OMIT = Symbol("omit");

function arbitraryForExercised(p: ExercisedParam): fc.Arbitrary<unknown> {
  const value = arbitraryForSpec(p.spec);
  if (p.spec.optional) {
    // `undefined` marks "omit this optional argument at this position".
    return fc.oneof(value, fc.constant(OMIT as unknown));
  }
  return value;
}

/** Trim trailing omitted optionals and map any interior omit to `undefined`
 *  (the only faithful way to skip a middle argument in a positional call). */
function compactArgs(raw: unknown[]): unknown[] {
  let end = raw.length;
  while (end > 0 && raw[end - 1] === OMIT) end -= 1;
  const out = raw.slice(0, end);
  for (let i = 0; i < out.length; i++) {
    if (out[i] === OMIT) out[i] = undefined;
  }
  return out;
}

/** An arbitrary producing an argument tuple for one {@link ExportPlan}. Only
 *  exercised parameters are generated; omitted-because-ungeneratable optionals
 *  are never placed in the tuple, so the tuple length varies (Requirement
 *  4.2). */
export function planArgsArbitrary(plan: ExportPlan): fc.Arbitrary<unknown[]> {
  const exercised = [...plan.exercised].sort((a, b) => a.index - b.index);
  if (exercised.length === 0) return fc.constant([] as unknown[]);
  return fc.tuple(...exercised.map(arbitraryForExercised)).map(compactArgs);
}

/** An arbitrary producing a full argument tuple for one verifiable export
 *  (legacy signature used by the trial orchestrator). */
export function argsArbitrary(exp: VerifiableExport): fc.Arbitrary<unknown[]> {
  if (exp.params.length === 0) return fc.constant([] as unknown[]);
  return fc.tuple(...exp.params.map(arbitraryForSpec));
}

/**
 * Generate a reproducible sequence of argument tuples for one export
 * (Requirement 7.2: at least 200 inputs; 7.9: seeded repeats).
 *
 * Uses `fc.sample(arb, { seed, numRuns })`, which is deterministic for a given
 * seed (Property 12). The default count satisfies the ≥200-inputs requirement.
 */
export function generateInputs(
  exp: VerifiableExport,
  seed: number,
  numRuns = 200,
): unknown[][] {
  return fc.sample(argsArbitrary(exp), { seed, numRuns });
}

/** Generate a reproducible input sequence from an {@link ExportPlan}, honouring
 *  omitted and optional parameters (Requirement 4.2). Deterministic for a given
 *  seed. */
export function generatePlanInputs(
  plan: ExportPlan,
  seed: number,
  numRuns = 200,
): unknown[][] {
  return fc.sample(planArgsArbitrary(plan), { seed, numRuns });
}

/** The security-biased arbitrary for one parameter spec, used by the
 *  attack-input search (Requirement 11.5). A `string` parameter draws from
 *  {@link attackStringArb} so query strings carry built-in-override keys; an
 *  `object` parameter with no declared keys draws a dictionary whose keys are
 *  security-relevant strings; every other kind falls back to its ordinary
 *  arbitrary. Values stay JSON-serializable. */
function attackArbitraryForSpec(spec: ParamSpec): fc.Arbitrary<unknown> {
  if (spec.literals && spec.literals.length > 0) {
    return fc.constantFrom(...spec.literals);
  }
  if (spec.kind === "string") return attackStringArb;
  if (spec.kind === "object" && !(spec.keys && spec.keys.length > 0)) {
    return fc.dictionary(attackStringArb, jsonScalarArb, { maxKeys: 4 });
  }
  return arbitraryForSpec(spec);
}

/** An argument-tuple arbitrary for one verifiable export, biased toward
 *  security-relevant strings/keys (Requirement 11.5). Same arity and shape as
 *  {@link argsArbitrary}, only the string/object generators differ. */
export function attackArgsArbitrary(exp: VerifiableExport): fc.Arbitrary<unknown[]> {
  if (exp.params.length === 0) return fc.constant([] as unknown[]);
  return fc.tuple(...exp.params.map(attackArbitraryForSpec));
}

/**
 * Generate a reproducible sequence of attack-candidate inputs for one export
 * (Requirement 11.5). Deterministic for a given seed, like
 * {@link generateInputs}, but using the security-biased generators so the
 * corpse-vs-upstream difference search is likely to find built-in-override
 * inputs such as `toString=pwned`.
 */
export function generateAttackInputs(
  exp: VerifiableExport,
  seed: number,
  numRuns = 200,
): unknown[][] {
  return fc.sample(attackArgsArbitrary(exp), { seed, numRuns });
}
