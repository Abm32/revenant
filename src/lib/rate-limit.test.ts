// Tests for the per-address rate limiter (task 7.2).
// Verifies: an address gets a burst up to capacity, is then denied with a
// positive Retry-After, and recovers as tokens refill (Requirements 10.1,
// 10.4). Time is injected; no clock, no network.

import { describe, expect, it } from "vitest";
import { RATE_CAPACITY, REFILL_MS, RateLimiter } from "./rate-limit";

describe("RateLimiter (Requirement 10.1)", () => {
  it("allows a burst up to capacity, then denies", () => {
    const limiter = new RateLimiter({ capacity: 3, refillMs: 3000 });
    const now = new Date("2026-01-01T00:00:00.000Z");
    expect(limiter.check("1.2.3.4", now).allowed).toBe(true);
    expect(limiter.check("1.2.3.4", now).allowed).toBe(true);
    expect(limiter.check("1.2.3.4", now).allowed).toBe(true);
    expect(limiter.check("1.2.3.4", now).allowed).toBe(false);
  });

  it("tracks addresses independently", () => {
    const limiter = new RateLimiter({ capacity: 1, refillMs: 1000 });
    const now = new Date("2026-01-01T00:00:00.000Z");
    expect(limiter.check("a", now).allowed).toBe(true);
    expect(limiter.check("a", now).allowed).toBe(false);
    // A different address still has a full bucket.
    expect(limiter.check("b", now).allowed).toBe(true);
  });
});

describe("Retry-After (Requirement 10.4)", () => {
  it("reports a positive whole-second retry delay when denied", () => {
    const limiter = new RateLimiter({ capacity: 1, refillMs: 60_000 });
    const now = new Date("2026-01-01T00:00:00.000Z");
    limiter.check("x", now);
    const denied = limiter.check("x", now);
    expect(denied.allowed).toBe(false);
    // 1 token / (1/60000 per ms) = 60000 ms = 60 s.
    expect(denied.retryAfterSeconds).toBe(60);
  });

  it("allows again once enough time has passed to refill a token", () => {
    const limiter = new RateLimiter({ capacity: 1, refillMs: 1000 });
    const t0 = new Date("2026-01-01T00:00:00.000Z");
    limiter.check("x", t0);
    expect(limiter.check("x", t0).allowed).toBe(false);
    const later = new Date(t0.getTime() + 1000);
    expect(limiter.check("x", later).allowed).toBe(true);
  });

  it("does not exceed capacity after a long idle period", () => {
    const limiter = new RateLimiter({ capacity: 2, refillMs: 1000 });
    const t0 = new Date("2026-01-01T00:00:00.000Z");
    limiter.check("x", t0);
    const muchLater = new Date(t0.getTime() + 10_000);
    // Only `capacity` requests should be allowed in a fresh burst.
    expect(limiter.check("x", muchLater).allowed).toBe(true);
    expect(limiter.check("x", muchLater).allowed).toBe(true);
    expect(limiter.check("x", muchLater).allowed).toBe(false);
  });
});

describe("defaults", () => {
  it("exposes the configured capacity and window", () => {
    expect(RATE_CAPACITY).toBeGreaterThan(0);
    expect(REFILL_MS).toBeGreaterThan(0);
    const limiter = new RateLimiter();
    const now = new Date();
    for (let i = 0; i < RATE_CAPACITY; i++) {
      expect(limiter.check("default", now).allowed).toBe(true);
    }
    expect(limiter.check("default", now).allowed).toBe(false);
  });
});
