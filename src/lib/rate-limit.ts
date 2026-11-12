// Per-address rate limit for the scan endpoint.
// Contract: see .kiro/specs/revenant-core/design.md (`src/app/api/scan/route.ts`,
// "A per-address token bucket (in-memory) enforces the rate limit and returns
// HTTP 429 with Retry-After") and Requirements 10.1, 10.4 in
// .kiro/specs/revenant-core/requirements.md.
//
// A token bucket keyed by client address. The decision — allow or deny, and
// the retry delay when denied — is a pure function of the stored bucket state
// and the current time, so it can be tested without a clock (time is injected,
// never read here). The store is an in-memory `Map`; the hosted demo runs a
// single instance, which is enough for Requirement 10.1 (keep within free
// quotas). No client address or token is ever placed in a response.

/** Tokens granted per bucket. A scan is one request, so this is the number of
 *  scans an address may start in a window before being throttled. */
export const RATE_CAPACITY = 10;

/** Milliseconds to fully refill an empty bucket. One token is restored every
 *  `REFILL_MS / RATE_CAPACITY` ms (6 s at the defaults). */
export const REFILL_MS = 60_000;

interface Bucket {
  /** Tokens available, as a fractional value, at `updatedAt`. */
  tokens: number;
  /** Time the bucket was last refilled/charged (ms since epoch). */
  updatedAt: number;
}

export interface RateDecision {
  allowed: boolean;
  /** Whole seconds a denied caller should wait before retrying; 0 when
   *  allowed. Suitable for the `Retry-After` header (Requirement 10.4). */
  retryAfterSeconds: number;
}

export interface RateLimiterOptions {
  capacity?: number;
  refillMs?: number;
}

/**
 * In-memory token-bucket rate limiter. One instance guards one endpoint.
 *
 * `check(key, now)` refills the bucket for `key` by the time elapsed since its
 * last update, then spends one token when possible. The refill and spend are a
 * pure function of the stored state and `now`; the only side effect is writing
 * the updated bucket back to the map.
 */
export class RateLimiter {
  private readonly capacity: number;
  private readonly refillMs: number;
  private readonly buckets = new Map<string, Bucket>();

  constructor(options: RateLimiterOptions = {}) {
    this.capacity = options.capacity ?? RATE_CAPACITY;
    this.refillMs = options.refillMs ?? REFILL_MS;
  }

  /** Tokens restored per millisecond. */
  private get refillRate(): number {
    return this.capacity / this.refillMs;
  }

  /**
   * Charge one token for `key` at time `now`. Returns whether the request is
   * allowed and, when denied, how many whole seconds to wait for one token.
   */
  check(key: string, now: Date = new Date()): RateDecision {
    const nowMs = now.getTime();
    const prior = this.buckets.get(key);

    // A new address starts with a full bucket.
    const tokens = prior
      ? Math.min(
          this.capacity,
          prior.tokens + (nowMs - prior.updatedAt) * this.refillRate,
        )
      : this.capacity;

    if (tokens >= 1) {
      this.buckets.set(key, { tokens: tokens - 1, updatedAt: nowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }

    // Denied: time until the bucket holds one whole token. Record the refilled
    // (but un-spent) state so repeated denials do not reset the clock.
    this.buckets.set(key, { tokens, updatedAt: nowMs });
    const msUntilOne = (1 - tokens) / this.refillRate;
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(msUntilOne / 1000)) };
  }

  /** Drop all buckets. Exported behaviour for tests and process resets. */
  reset(): void {
    this.buckets.clear();
  }
}
