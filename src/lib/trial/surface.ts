// Trial surface model (revenant-core task 9.3; hardened in revenant-hardening
// task 4).
// Contract: see .kiro/specs/revenant-core/design.md ("Trial harness",
// `surface.ts`), Requirement 7.2, 7.6, and
// .kiro/specs/revenant-hardening/design.md ("Richer parameter specs"),
// Requirement 4.1, 4.5, 4.6.
//
// The coroner agent writes `surface.json` describing the corpse's public API:
// one entry per exported function with its arity and the inferred spec of each
// parameter. This module is the pure parser/validator of that file. It reads
// no clock and performs no I/O beyond being handed already-parsed JSON, so the
// classification/planning logic it drives can be property-tested.
//
// Backward compatibility (revenant-hardening Requirement 7, Property 10):
// `parseSurface` accepts both the legacy flat form, where each parameter is a
// kind string (`params: ParamKind[]`), and the new form, where each parameter
// is a `ParamSpec` object. Legacy kinds are normalised to `{ kind }`, so old
// `surface.json` files and existing callers keep working.

/** Scalar/aggregate kinds the coroner may infer for an argument.
 *  `unknown` means the kind could not be inferred; a *required* parameter of
 *  `unknown` kind cannot be generated and makes its function unverified
 *  (Requirement 4.5, preserving revenant-core 7.6). */
export const PARAM_KINDS = [
  "string",
  "number",
  "boolean",
  "array",
  "object",
  "unknown",
] as const;

export type ScalarKind = (typeof PARAM_KINDS)[number];

/** Backward-compatible alias for the pre-hardening flat kind type. */
export type ParamKind = ScalarKind;

/** A literal value a parameter may take (small closed set). JSON-serializable
 *  so it can cross the IPC boundary to the package child processes. */
export type ParamLiteral = string | number | boolean | null;

/** A rich per-parameter description (Requirement 4.1).
 *  - `optional` marks a parameter that may be omitted at call time.
 *  - `keys` describes a known-shape object (only meaningful for kind `object`).
 *  - `literals` lists a small closed set of values the parameter may take. */
export interface ParamSpec {
  kind: ScalarKind;
  optional?: boolean;
  keys?: { name: string; spec: ParamSpec }[];
  literals?: ParamLiteral[];
}

/** One exported function described by the coroner. `params` has one entry per
 *  positional argument (`params.length === arity`). After `parseSurface`,
 *  every parameter is a normalised {@link ParamSpec}. */
export interface SurfaceExport {
  name: string;
  arity: number;
  params: ParamSpec[];
}

/** The parsed `surface.json`: the module entry point (relative to the package
 *  root) and the list of exported functions to exercise. */
export interface Surface {
  entry: string;
  exports: SurfaceExport[];
}

/** An export the trial cannot exercise automatically, with the reason it was
 *  set aside (Requirement 4.5, preserving revenant-core 7.6). */
export interface UnverifiedExport {
  name: string;
  reason: string;
}

// --- parsing -------------------------------------------------------------

function isScalarKind(x: unknown): x is ScalarKind {
  return typeof x === "string" && (PARAM_KINDS as readonly string[]).includes(x);
}

function isParamLiteral(x: unknown): x is ParamLiteral {
  return (
    x === null ||
    typeof x === "string" ||
    typeof x === "number" ||
    typeof x === "boolean"
  );
}

/** Normalise one raw parameter (legacy kind string or new spec object) into a
 *  {@link ParamSpec}. Throws `TypeError` with a specific message on a bad shape
 *  so the autopsy stage can record which field failed (Requirement 3.1). */
function parseParamSpec(raw: unknown, where: string): ParamSpec {
  // Legacy flat form: a bare kind string.
  if (typeof raw === "string") {
    if (!isScalarKind(raw)) {
      throw new TypeError(`surface.json: ${where} is not a known parameter kind`);
    }
    return { kind: raw };
  }

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new TypeError(`surface.json: ${where} must be a kind string or a param spec object`);
  }
  const obj = raw as Record<string, unknown>;
  if (!isScalarKind(obj.kind)) {
    throw new TypeError(`surface.json: ${where}.kind must be a known parameter kind`);
  }
  const spec: ParamSpec = { kind: obj.kind };

  if ("optional" in obj && obj.optional !== undefined) {
    if (typeof obj.optional !== "boolean") {
      throw new TypeError(`surface.json: ${where}.optional must be a boolean`);
    }
    if (obj.optional) spec.optional = true;
  }

  if ("keys" in obj && obj.keys !== undefined) {
    if (!Array.isArray(obj.keys)) {
      throw new TypeError(`surface.json: ${where}.keys must be an array`);
    }
    spec.keys = obj.keys.map((k, i) => {
      if (typeof k !== "object" || k === null) {
        throw new TypeError(`surface.json: ${where}.keys[${i}] must be an object`);
      }
      const key = k as Record<string, unknown>;
      if (typeof key.name !== "string" || key.name.length === 0) {
        throw new TypeError(`surface.json: ${where}.keys[${i}].name must be a non-empty string`);
      }
      return { name: key.name, spec: parseParamSpec(key.spec, `${where}.keys[${i}].spec`) };
    });
  }

  if ("literals" in obj && obj.literals !== undefined) {
    if (!Array.isArray(obj.literals) || obj.literals.length === 0) {
      throw new TypeError(`surface.json: ${where}.literals must be a non-empty array`);
    }
    if (!obj.literals.every(isParamLiteral)) {
      throw new TypeError(
        `surface.json: ${where}.literals must contain only string, number, boolean, or null`,
      );
    }
    spec.literals = obj.literals as ParamLiteral[];
  }

  return spec;
}

/**
 * Parse and validate an already-JSON-decoded `surface.json` value.
 *
 * Accepts both the legacy flat `params: ParamKind[]` form and the new
 * `params: ParamSpec[]` form, normalising both to `ParamSpec[]` (Requirement
 * 4.1, 4.6; Property 10). Throws `TypeError` with a specific message when the
 * shape is wrong, so the worker can record a failed stage and name the
 * violation (Requirement 3.1). Pure: no I/O, no clock.
 */
export function parseSurface(raw: unknown): Surface {
  if (typeof raw !== "object" || raw === null) {
    throw new TypeError("surface.json: expected a JSON object");
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.entry !== "string" || obj.entry.length === 0) {
    throw new TypeError("surface.json: `entry` must be a non-empty string");
  }
  if (!Array.isArray(obj.exports)) {
    throw new TypeError("surface.json: `exports` must be an array");
  }
  const exports: SurfaceExport[] = obj.exports.map((e, i) => {
    if (typeof e !== "object" || e === null) {
      throw new TypeError(`surface.json: exports[${i}] must be an object`);
    }
    const entry = e as Record<string, unknown>;
    if (typeof entry.name !== "string" || entry.name.length === 0) {
      throw new TypeError(`surface.json: exports[${i}].name must be a non-empty string`);
    }
    if (!Array.isArray(entry.params)) {
      throw new TypeError(`surface.json: exports[${i}].params must be an array`);
    }
    const params = entry.params.map((p, j) =>
      parseParamSpec(p, `exports[${i}].params[${j}]`),
    );
    const arity = typeof entry.arity === "number" ? entry.arity : params.length;
    if (arity !== params.length) {
      throw new TypeError(
        `surface.json: exports[${i}].arity (${arity}) must equal params length (${params.length})`,
      );
    }
    return { name: entry.name, arity, params };
  });
  return { entry: obj.entry, exports };
}

// --- planning ------------------------------------------------------------

/** A parameter the trial will generate values for, with its originating index
 *  in the export's full parameter list. */
export interface ExercisedParam {
  index: number;
  spec: ParamSpec;
}

/**
 * What the trial will do with one export (Requirement 4.2–4.5).
 *
 * `planExport` decides, per parameter, whether it can be generated:
 *  - a *required* parameter that cannot be generated (an `unknown` kind with no
 *    literals) makes the whole function unverified (preserving revenant-core
 *    7.6);
 *  - an *optional* parameter that cannot be generated is omitted; the function
 *    stays verified and is exercised with that argument absent (Requirement
 *    4.2, 4.4).
 *
 * The argument tuple the trial generates covers only `exercised`, truncated at
 * the last exercised index so omitted trailing optionals are simply absent.
 */
export interface ExportPlan {
  name: string;
  arity: number;
  /** All required parameters are generatable. */
  verified: boolean;
  /** Parameters (with their original index) the trial will generate. */
  exercised: ExercisedParam[];
  /** Optional parameters skipped because they cannot be generated. */
  omitted: { index: number; reason: string }[];
  /** Set iff a required parameter cannot be generated. */
  unverifiedReason?: string;
}

/** Can the generator produce a value for this parameter spec?
 *  A closed set of literals is always generatable; otherwise an `unknown` kind
 *  is not. Other kinds are generatable. Pure. */
export function isGeneratable(spec: ParamSpec): boolean {
  if (spec.literals && spec.literals.length > 0) return true;
  return spec.kind !== "unknown";
}

/**
 * Plan how one export is exercised (Requirement 4.2–4.6). Pure function of the
 * parsed surface entry: no I/O, no clock.
 */
export function planExport(exp: SurfaceExport): ExportPlan {
  const exercised: ExercisedParam[] = [];
  const omitted: { index: number; reason: string }[] = [];
  let unverifiedReason: string | undefined;

  exp.params.forEach((spec, index) => {
    if (isGeneratable(spec)) {
      exercised.push({ index, spec });
      return;
    }
    // Un-generatable parameter.
    if (spec.optional) {
      omitted.push({
        index,
        reason: "optional parameter of unknown kind omitted; function still exercised",
      });
    } else if (unverifiedReason === undefined) {
      unverifiedReason = `required parameter #${index} is of unknown kind and cannot be generated`;
    }
  });

  const verified = unverifiedReason === undefined;
  return {
    name: exp.name,
    arity: exp.arity,
    verified,
    // A plan we cannot verify generates nothing.
    exercised: verified ? exercised : [],
    omitted: verified ? omitted : [],
    unverifiedReason,
  };
}

// --- backward-compatible partition (revenant-core 7.6) -------------------
//
// `partitionSurface` is retained as a thin, pure wrapper over `planExport` so
// the existing trial orchestrator (`index.ts`) and its tests keep compiling
// until revenant-hardening task 6 migrates them. New code should prefer
// `planExport`.

/** An export the trial can exercise. Its `params` are the exercised specs. */
export interface VerifiableExport {
  name: string;
  arity: number;
  params: ParamSpec[];
}

/** Partition of a surface into verifiable exports and unverified ones. */
export interface SurfacePartition {
  verifiable: VerifiableExport[];
  unverified: UnverifiedExport[];
}

/**
 * Partition a surface into verifiable and unverified exports, derived from
 * {@link planExport}. Backward-compatible with revenant-core 7.6. Pure.
 */
export function partitionSurface(surface: Surface): SurfacePartition {
  const verifiable: VerifiableExport[] = [];
  const unverified: UnverifiedExport[] = [];
  for (const exp of surface.exports) {
    const plan = planExport(exp);
    if (plan.verified) {
      verifiable.push({
        name: exp.name,
        arity: plan.exercised.length,
        params: plan.exercised.map((p) => p.spec),
      });
    } else {
      unverified.push({
        name: exp.name,
        reason: "has a parameter of unknown kind that cannot be generated",
      });
    }
  }
  return { verifiable, unverified };
}
