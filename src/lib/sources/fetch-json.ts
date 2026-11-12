// Shared network helper for every Revenant data source.
// Contract: see .kiro/specs/revenant-core/design.md (`src/lib/sources/`) and
// Requirements 2.3, 2.4 in .kiro/specs/revenant-core/requirements.md.
//
// Every external request in Revenant goes through this one module
// (see .kiro/steering/tech.md: "Every network call goes through one module in
// src/lib/sources/ and has a timeout and a typed result"). It uses the global
// `fetch` (no HTTP client dependency) with an `AbortSignal.timeout`, and never
// throws to its caller: a failure or timeout is returned as the unknown
// variant of `Known<T>` so the verdict engine degrades to "unknown" rather
// than to a wrong verdict (Requirement 2.3).

import type { Known } from "../types";

/** Default per-request timeout applied to every external call (Requirement
 *  2.4). Individual sources may pass a shorter/longer budget. */
export const DEFAULT_TIMEOUT_MS = 8000;

/** A known value. */
export function known<T>(value: T): Known<T> {
  return { known: true, value };
}

/** An unknown value with a human reason, recorded in the verdict reasons
 *  (Requirement 3.6). */
export function unknown<T>(why: string): Known<T> {
  return { known: false, why };
}

/** Map a known value; pass an unknown through unchanged. Lets a source parse a
 *  successful response while leaving failures as the unknown they already are. */
export function mapKnown<A, B>(k: Known<A>, f: (value: A) => B): Known<B> {
  return k.known ? known(f(k.value)) : k;
}

export interface FetchJsonOptions {
  timeoutMs?: number;
  /** Extra headers (e.g. Accept, Authorization). Values are sent verbatim. */
  headers?: Record<string, string>;
  /** HTTP method; defaults to GET. */
  method?: string;
  /** Request body for POST/PUT (already serialized). */
  body?: string;
}

/**
 * Fetch a URL and parse its JSON body, returning a `Known<T>`.
 *
 * Never throws. A non-2xx status, a network error, a timeout, or a body that
 * is not JSON all resolve to the unknown variant with a reason. The timeout is
 * enforced with `AbortSignal.timeout` (Requirement 2.4).
 *
 * The caller owns the shape `T`; this helper does not validate it beyond
 * "parsed as JSON". Sources narrow the parsed value themselves.
 */
export async function fetchJson<T>(
  url: string,
  options: FetchJsonOptions = {},
): Promise<Known<T>> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? "GET",
      headers: options.headers,
      body: options.body,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    return unknown<T>(describeError(err, timeoutMs));
  }

  if (!response.ok) {
    return unknown<T>(`HTTP ${response.status} from ${hostOf(url)}`);
  }

  try {
    const value = (await response.json()) as T;
    return known(value);
  } catch {
    return unknown<T>(`non-JSON response from ${hostOf(url)}`);
  }
}

/** Turn a thrown fetch error into a short, stable reason string. A timeout
 *  surfaces as a `TimeoutError` / `AbortError` from `AbortSignal.timeout`. */
function describeError(err: unknown, timeoutMs: number): string {
  if (err instanceof Error) {
    if (err.name === "TimeoutError" || err.name === "AbortError") {
      return `request timed out after ${timeoutMs}ms`;
    }
    return `request failed: ${err.message}`;
  }
  return "request failed";
}

/** Host portion of a URL for reason messages, falling back to the raw URL. */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
