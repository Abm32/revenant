// Trial surface model (task 9.3).
// Contract: see .kiro/specs/revenant-core/design.md ("Trial harness",
// `surface.ts`) and Requirement 7.2, 7.6.
//
// The coroner agent writes `surface.json` describing the corpse's public API:
// one entry per exported function with its arity and the inferred kind of each
// parameter. This module is the pure parser/validator of that file. It reads
// no clock and performs no I/O beyond being handed already-parsed JSON, so the
// classification/marking logic it drives can be property-tested.

/** Parameter kinds the coroner may infer for an exported function's argument.
 *  `unknown` means the kind could not be inferred; any export with an
 *  `unknown` parameter cannot be exercised automatically and becomes
 *  unverified surface (Requirement 7.6). */
export const PARAM_KINDS = [
  "string",
  "number",
  "boolean",
  "array",
  "object",
  "unknown",
] as const;

export type ParamKind = (typeof PARAM_KINDS)[number];

/** One exported function described by the coroner. `params` has one entry per
 *  positional argument (`params.length === arity`). */
export interface SurfaceExport {
  name: string;
  arity: number;
  params: ParamKind[];
}

/** The parsed `surface.json`: the module entry point (relative to the package
 *  root) and the list of exported functions to exercise. */
export interface Surface {
  entry: string;
  exports: SurfaceExport[];
}

/** An export the trial can exercise: every parameter kind is serializable
 *  (not `unknown`). */
export interface VerifiableExport extends SurfaceExport {
  params: Exclude<ParamKind, "unknown">[];
}

/** An export the trial cannot exercise automatically, with the reason it was
 *  set aside (Requirement 7.6: non-serializable arguments, I/O, non-determinism). */
export interface UnverifiedExport {
  name: string;
  reason: string;
}

/** Partition of a surface into what the trial will run and what it reports as
 *  unverified without counting it toward equivalence. */
export interface SurfacePartition {
  verifiable: VerifiableExport[];
  unverified: UnverifiedExport[];
}

function isParamKind(x: unknown): x is ParamKind {
  return typeof x === "string" && (PARAM_KINDS as readonly string[]).includes(x);
}

/**
 * Parse and validate an already-JSON-decoded `surface.json` value.
 *
 * Throws `TypeError` with a specific message when the shape is wrong, so the
 * worker can record a failed stage. Keeps parsing pure: no I/O, no clock.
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
    if (!Array.isArray(entry.params) || !entry.params.every(isParamKind)) {
      throw new TypeError(
        `surface.json: exports[${i}].params must be an array of known parameter kinds`,
      );
    }
    const params = entry.params as ParamKind[];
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

/**
 * Partition a surface into verifiable and unverified exports (Requirement 7.6).
 *
 * An export is unverified when any parameter kind is `unknown`; such arguments
 * cannot be generated and are not counted toward equivalence. Pure function.
 */
export function partitionSurface(surface: Surface): SurfacePartition {
  const verifiable: VerifiableExport[] = [];
  const unverified: UnverifiedExport[] = [];
  for (const exp of surface.exports) {
    if (exp.params.includes("unknown")) {
      unverified.push({
        name: exp.name,
        reason: "has a parameter of unknown kind that cannot be generated",
      });
    } else {
      verifiable.push(exp as VerifiableExport);
    }
  }
  return { verifiable, unverified };
}
