// Core scan logic for `POST /api/scan`, kept separate from the Next route so
// it can be tested without HTTP or the network (see .kiro/steering/testing.md).
// Contract: see .kiro/specs/revenant-core/design.md (`src/app/api/scan/route.ts`)
// and Requirements 1.2, 1.3, 1.4, 1.6, 4.4 in
// .kiro/specs/revenant-core/requirements.md.
//
// `scanStream(input, options)` is an async generator of `ScanLine`s:
//   - It validates with `parseInput` BEFORE any network call, so invalid input
//     yields nothing and triggers no source lookups (Requirement 1.3).
//   - A GitHub repo URL is resolved by fetching package.json from the default
//     branch, then re-parsed as a manifest (Requirement 1.2).
//   - Dependencies resolve with a concurrency cap of 8; each emits a `plot`
//     line as soon as it resolves, so the UI can render incrementally
//     (Requirement 4.4). A final `done` line reports skipped and truncated.
//
// Seams (`collectFacts`, `fetchManifestText`, `now`) are injected; the route
// passes the real ones, tests pass fakes.

import type { Dep, ParseResult, ScanLine } from "@/lib/types";
import { EXPECTED_MESSAGE, parseInput } from "@/lib/manifest";
import { collectFacts as realCollectFacts } from "@/lib/sources";
import { fetchManifestText as realFetchManifestText } from "@/lib/sources/github";
import { verdict } from "@/lib/verdict";

/** Dependencies resolved at a time (design.md: "Concurrency is capped at 8"). */
export const SCAN_CONCURRENCY = 8;

/** Error thrown by `resolveToManifest` when input cannot become a manifest.
 *  Carries the HTTP status the route should answer with. */
export class ScanInputError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ScanInputError";
  }
}

export interface ScanOptions {
  collectFacts?: typeof realCollectFacts;
  fetchManifestText?: typeof realFetchManifestText;
  /** Scan time, injected so verdicts and the cache are deterministic in tests. */
  now?: Date;
  /** Concurrency cap; defaults to `SCAN_CONCURRENCY`. */
  concurrency?: number;
}

/**
 * Turn raw input into a parsed manifest, fetching from GitHub when the input
 * is a repo URL. Throws `ScanInputError` for invalid input (400) or a repo
 * whose package.json could not be read (502-style; 400 here since the user
 * supplied the URL). Never performs a dependency-fact lookup.
 */
export async function resolveToManifest(
  input: string,
  options: ScanOptions = {},
): Promise<Extract<ParseResult, { kind: "manifest" }>> {
  const parsed = parseInput(input);

  if (parsed.kind === "invalid") {
    throw new ScanInputError(parsed.expected, 400);
  }

  if (parsed.kind === "manifest") {
    return parsed;
  }

  // kind === "repo": fetch package.json from the default branch, then parse the
  // fetched text as a manifest (Requirement 1.2).
  const fetchManifestText = options.fetchManifestText ?? realFetchManifestText;
  const text = await fetchManifestText(parsed.owner, parsed.repo);
  if (!text.known) {
    throw new ScanInputError(
      `Could not read package.json from ${parsed.owner}/${parsed.repo}: ${text.why}`,
      400,
    );
  }

  const inner = parseInput(text.value);
  if (inner.kind === "manifest") {
    return inner;
  }
  // A repo whose root package.json is itself a repo URL is nonsensical; treat a
  // non-manifest fetched body as invalid input naming what was expected.
  throw new ScanInputError(
    `package.json in ${parsed.owner}/${parsed.repo} is not a valid manifest. ${EXPECTED_MESSAGE}`,
    400,
  );
}

/**
 * Stream a scan as `ScanLine`s. Resolves the input (may fetch from GitHub),
 * then collects facts for each dependency with a bounded concurrency, emitting
 * a `plot` line per dependency as it resolves and a terminal `done` line.
 *
 * Invalid input surfaces as a thrown `ScanInputError` before anything is
 * yielded, so the route can answer 400 without having streamed a body.
 */
export async function* scanStream(
  input: string,
  options: ScanOptions = {},
): AsyncGenerator<ScanLine> {
  const collectFacts = options.collectFacts ?? realCollectFacts;
  const now = options.now ?? new Date();
  const concurrency = options.concurrency ?? SCAN_CONCURRENCY;

  const manifest = await resolveToManifest(input, options);
  const { deps, skipped, truncated } = manifest;

  // Empty manifest: no dependencies, no source calls, just a done line with an
  // explanatory (empty) result (Requirement 1.4). The caller shows the message.
  let scanned = 0;

  // Bounded, order-independent fan-out: keep at most `concurrency` lookups in
  // flight, yielding each result the moment it settles. A dependency whose
  // lookup rejects unexpectedly is skipped rather than aborting the stream;
  // collectFacts is designed never to throw, so this is a backstop.
  for await (const line of mapWithConcurrency(deps, concurrency, async (dep) => {
    const facts = await collectFacts(dep, now);
    return { type: "plot", facts, verdict: verdict(facts, now) } as ScanLine;
  })) {
    scanned += 1;
    yield line;
  }

  yield { type: "done", skipped, truncated, scanned };
}

/**
 * Run `fn` over `items` with at most `limit` concurrent calls, yielding each
 * result as it settles (not in input order). A rejected `fn` is swallowed so
 * one bad dependency cannot sink the whole scan.
 */
async function* mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): AsyncGenerator<R> {
  if (items.length === 0) return;

  const cap = Math.max(1, Math.min(limit, items.length));
  let next = 0;
  const inFlight = new Map<number, Promise<{ id: number; result: R | null }>>();

  const start = (id: number, item: T): void => {
    inFlight.set(
      id,
      fn(item)
        .then((result) => ({ id, result }))
        .catch(() => ({ id, result: null })),
    );
  };

  // Prime the pool.
  for (; next < cap; next++) {
    start(next, items[next]!);
  }

  while (inFlight.size > 0) {
    const { id, result } = await Promise.race(inFlight.values());
    inFlight.delete(id);
    if (result !== null) {
      yield result;
    }
    if (next < items.length) {
      start(next, items[next]!);
      next += 1;
    }
  }
}
