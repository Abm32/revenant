// Tests for the data-source aggregator (task 5.6).
// Verifies: a failing source yields `unknown` while the others still resolve
// (Requirement 2.3), and the one-hour cache reuses facts (Requirement 2.5).
// Sources are injected as fakes; no network (see .kiro/steering/testing.md).

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Advisory, Dep, Known, RegistryFacts, RepoRef } from "../types";
import {
  CACHE_TTL_MS,
  type SourceClients,
  clearFactsCache,
  collectFacts,
} from "./index";

const dep: Dep = { name: "request", range: "^2.0.0" };

const goodRegistry: RegistryFacts = {
  resolvedVersion: "2.88.2",
  resolvedPublishedAt: "2020-02-11T16:35:36.000Z",
  latestPublishedAt: "2020-02-11T16:35:36.000Z",
  deprecated: "request has been deprecated",
  license: "Apache-2.0",
  tarballUrl: "https://registry.npmjs.org/request/-/request-2.88.2.tgz",
  integrity: "sha512-abc",
};

const advisory: Advisory = { id: "GHSA-x", summary: "ssrf", severity: "MODERATE" };
const repo: RepoRef = { owner: "request", repo: "request" };

/** A full set of clients that all succeed; individual tests override one. */
function okClients(overrides: Partial<SourceClients> = {}): Partial<SourceClients> {
  return {
    registry: vi.fn(async (): Promise<Known<RegistryFacts>> => ({
      known: true,
      value: goodRegistry,
    })),
    downloads: vi.fn(async (): Promise<Known<number>> => ({ known: true, value: 100 })),
    advisories: vi.fn(async (): Promise<Known<Advisory[]>> => ({
      known: true,
      value: [advisory],
    })),
    repoRef: vi.fn(async (): Promise<Known<RepoRef>> => ({ known: true, value: repo })),
    archived: vi.fn(async (): Promise<Known<boolean>> => ({ known: true, value: true })),
    ...overrides,
  };
}

beforeEach(() => {
  clearFactsCache();
});

describe("collectFacts: all sources succeed", () => {
  it("assembles a fully known facts record", async () => {
    const facts = await collectFacts(dep, new Date(), okClients());
    expect(facts.resolvedVersion).toBe("2.88.2");
    expect(facts.deprecated).toEqual({ known: true, value: "request has been deprecated" });
    expect(facts.repoArchived).toEqual({ known: true, value: true });
    expect(facts.advisories).toEqual({ known: true, value: [advisory] });
    expect(facts.weeklyDownloads).toEqual({ known: true, value: 100 });
    expect(facts.license).toEqual({ known: true, value: "Apache-2.0" });
  });
});

describe("collectFacts: one failing source (Requirement 2.3)", () => {
  it("yields unknown for the failing fact while the rest resolve", async () => {
    const clients = okClients({
      advisories: vi.fn(async (): Promise<Known<Advisory[]>> => ({
        known: false,
        why: "osv timed out",
      })),
    });
    const facts = await collectFacts(dep, new Date(), clients);
    expect(facts.advisories.known).toBe(false);
    // The others are unaffected.
    expect(facts.deprecated.known).toBe(true);
    expect(facts.weeklyDownloads).toEqual({ known: true, value: 100 });
    expect(facts.repoArchived.known).toBe(true);
  });

  it("leaves the archived flag unknown when the repo link is unknown", async () => {
    const archived = vi.fn(async (): Promise<Known<boolean>> => ({
      known: true,
      value: false,
    }));
    const clients = okClients({
      repoRef: vi.fn(async (): Promise<Known<RepoRef>> => ({
        known: false,
        why: "no source repo",
      })),
      archived,
    });
    const facts = await collectFacts(dep, new Date(), clients);
    expect(facts.repoArchived.known).toBe(false);
    // github must not be queried without a repo ref.
    expect(archived).not.toHaveBeenCalled();
  });

  it("returns an unresolved record (version-specific facts unknown) when the registry fails", async () => {
    const advisories = vi.fn(async (): Promise<Known<Advisory[]>> => ({
      known: true,
      value: [],
    }));
    const clients = okClients({
      registry: vi.fn(async (): Promise<Known<RegistryFacts>> => ({
        known: false,
        why: "range unsatisfied",
      })),
      advisories,
    });
    const facts = await collectFacts(dep, new Date(), clients);
    expect(facts.resolvedVersion).toBe("");
    expect(facts.deprecated.known).toBe(false);
    expect(facts.advisories.known).toBe(false);
    // Downloads are package-level and can still be known.
    expect(facts.weeklyDownloads).toEqual({ known: true, value: 100 });
    // Version-specific sources must not run without a resolved version.
    expect(advisories).not.toHaveBeenCalled();
  });
});

describe("collectFacts: one-hour cache (Requirement 2.5)", () => {
  it("reuses facts within the TTL instead of calling the sources again", async () => {
    const clients = okClients();
    const t0 = new Date("2026-01-01T00:00:00.000Z");
    await collectFacts(dep, t0, clients);

    const within = new Date(t0.getTime() + CACHE_TTL_MS - 1);
    await collectFacts(dep, within, clients);

    // An identical name@range request inside the TTL is served from cache with
    // no source calls at all (Requirement 2.5).
    expect(clients.registry).toHaveBeenCalledTimes(1);
    expect(clients.downloads).toHaveBeenCalledTimes(1);
    expect(clients.advisories).toHaveBeenCalledTimes(1);
    expect(clients.repoRef).toHaveBeenCalledTimes(1);
    expect(clients.archived).toHaveBeenCalledTimes(1);
  });

  it("shares the cache across two ranges that resolve to the same version", async () => {
    const clients = okClients();
    const t0 = new Date("2026-01-01T00:00:00.000Z");
    await collectFacts({ name: "request", range: "^2.0.0" }, t0, clients);
    // A different range string resolving to the same version (per the fake
    // registry) still has to resolve once, then reuses the version-keyed entry.
    await collectFacts({ name: "request", range: "2.x" }, t0, clients);

    expect(clients.advisories).toHaveBeenCalledTimes(1);
    expect(clients.repoRef).toHaveBeenCalledTimes(1);
  });

  it("refetches after the TTL expires", async () => {
    const clients = okClients();
    const t0 = new Date("2026-01-01T00:00:00.000Z");
    await collectFacts(dep, t0, clients);

    const after = new Date(t0.getTime() + CACHE_TTL_MS + 1);
    await collectFacts(dep, after, clients);

    expect(clients.registry).toHaveBeenCalledTimes(2);
  });
});
