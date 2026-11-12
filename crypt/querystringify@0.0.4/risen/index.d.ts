/**
 * Transform an object into a query string.
 *
 * @param obj Object that should be transformed.
 * @param prefix Optional prefix. A string is prepended to a non-empty result;
 *               a non-string, truthy value is coerced to `'?'`.
 * @returns The serialized query string, or `''` when `obj` has no own
 *          enumerable properties.
 */
export function stringify(obj: Record<string, unknown>, prefix?: string): string;

/**
 * Parse a query string into a plain object.
 *
 * @param query The query string that needs to be parsed.
 * @returns An object mapping each URL-decoded key to its URL-decoded value.
 */
export function parse(query: string): Record<string, string>;
