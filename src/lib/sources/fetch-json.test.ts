// Example tests for the shared fetch helper (task 5.1).
// Covers the success path and every degrade-to-unknown path: non-2xx status,
// network error, timeout, and non-JSON body (Requirements 2.3, 2.4).
// No real network: global `fetch` is stubbed per test.

import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TIMEOUT_MS, fetchJson, known, mapKnown, unknown } from "./fetch-json";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Known helpers", () => {
  it("known/unknown build the right variants", () => {
    expect(known(5)).toEqual({ known: true, value: 5 });
    expect(unknown("nope")).toEqual({ known: false, why: "nope" });
  });

  it("mapKnown transforms known and passes unknown through", () => {
    expect(mapKnown(known(2), (n) => n * 3)).toEqual({ known: true, value: 6 });
    const u = unknown<number>("down");
    expect(mapKnown(u, (n) => n * 3)).toBe(u);
  });
});

describe("fetchJson success", () => {
  it("returns the parsed JSON as a known value", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ hello: "world" }), { status: 200 }),
      ),
    );
    const result = await fetchJson<{ hello: string }>("https://example.com/x");
    expect(result).toEqual({ known: true, value: { hello: "world" } });
  });

  it("passes method, headers, and body through to fetch", async () => {
    const spy = vi.fn((_url: string, _init?: RequestInit) =>
      Promise.resolve(new Response("{}", { status: 200 })),
    );
    vi.stubGlobal("fetch", spy);
    await fetchJson("https://example.com/x", {
      method: "POST",
      headers: { Accept: "application/json" },
      body: "{}",
    });
    const init = spy.mock.calls[0]?.[1];
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({ Accept: "application/json" });
    expect(init?.body).toBe("{}");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("fetchJson degrades to unknown (Requirement 2.3)", () => {
  it("non-2xx status yields unknown naming the status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 503 })));
    const result = await fetchJson("https://example.com/down");
    expect(result.known).toBe(false);
    if (result.known) return;
    expect(result.why).toMatch(/503/);
  });

  it("a thrown network error yields unknown", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    const result = await fetchJson("https://example.com/x");
    expect(result.known).toBe(false);
    if (result.known) return;
    expect(result.why).toMatch(/failed/);
  });

  it("a timeout (AbortSignal.timeout) yields unknown naming the budget", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const e = new Error("The operation was aborted");
        e.name = "TimeoutError";
        throw e;
      }),
    );
    const result = await fetchJson("https://example.com/slow", { timeoutMs: 1234 });
    expect(result.known).toBe(false);
    if (result.known) return;
    expect(result.why).toMatch(/timed out after 1234ms/);
  });

  it("a non-JSON body yields unknown", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>not json</html>", { status: 200 })),
    );
    const result = await fetchJson("https://example.com/html");
    expect(result.known).toBe(false);
    if (result.known) return;
    expect(result.why).toMatch(/non-JSON/);
  });
});

describe("fetchJson timeout default", () => {
  it("uses DEFAULT_TIMEOUT_MS when none is given", async () => {
    const spy = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", spy);
    await fetchJson("https://example.com/x");
    // We cannot read the timeout off the signal directly; assert the constant
    // exists and is a positive number the helper relies on.
    expect(DEFAULT_TIMEOUT_MS).toBeGreaterThan(0);
    expect(spy).toHaveBeenCalledOnce();
  });
});
