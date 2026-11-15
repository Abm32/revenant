"use client";

// Graveyard: the hero input plus the live scan view (tasks 8.3, 8.5, 8.6;
// hardening Requirement 14.2, 14.3).
// Contract: Requirements 1.3, 4.1, 4.4, 4.5, 4.7 in
// .kiro/specs/revenant-core/requirements.md and the "UI components" section of
// .kiro/specs/revenant-core/design.md.
//
// Behaviour (unchanged from revenant-core):
//   - POSTs the pasted manifest / repo URL to /api/scan and consumes the NDJSON
//     stream, rendering tombstones incrementally as each plot arrives and
//     showing progress while the scan runs (Requirement 4.4).
//   - Orders plots with the pure `orderPlots` on every render (Requirement 4.1).
//   - Rejects invalid input by surfacing the 400 message; a 429 shows the
//     retry delay (Requirements 1.3, 10.1). An empty manifest shows an
//     explanatory message, not an error (Requirement 1.4).
//   - Fully keyboard operable; every control has an accessible name; the live
//     region announces progress (Requirement 4.5).
//   - On mount, a `?repo=owner/name` query parameter triggers an automatic scan
//     so a scan URL is shareable (Requirement 4.7).
//
// Redesign (hardening Requirement 14):
//   - The input lives in the animated Hero.
//   - A SummaryStrip of animated stat cards sits above the grid.
//   - Live number-ticker counters show scanned / dead / dying / dormant / alive.
//   - Tombstones rise with a staggered spring entrance (transform/opacity only)
//     and the grid animates its layout when filtered by verdict. All motion
//     respects prefers-reduced-motion via the global MotionConfig.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ScanLine, Skipped, Verdict } from "@/lib/types";
import { orderPlots, type Plot } from "@/lib/order";
import { NdjsonDecoder } from "@/lib/ndjson";
import { Tombstone } from "./Tombstone";
import { Hero, type FeaturedResurrection } from "./Hero";
import { SummaryStrip } from "./SummaryStrip";

type Phase = "idle" | "scanning" | "done" | "error";

interface GraveyardState {
  phase: Phase;
  plots: Plot[];
  skipped: Skipped[];
  truncated: boolean;
  error: string | null;
}

const INITIAL: GraveyardState = {
  phase: "idle",
  plots: [],
  skipped: [],
  truncated: false,
  error: null,
};

/** The verdict filter chips (Requirement 14.3: layout animates on filter). */
const FILTERS: { key: Verdict | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "dead", label: "Dead" },
  { key: "dying", label: "Dying" },
  { key: "dormant", label: "Dormant" },
  { key: "alive", label: "Alive" },
];

export interface GraveyardProps {
  /** Scan time used for staleness encodings; defaults to now. Injectable for
   *  deterministic rendering/tests. */
  now?: Date;
  /** Keys (`name@version`) that have a crypt record, marked risen
   *  (Requirement 4.6). */
  risenKeys?: readonly string[];
  /** Published builds keyed `name@version` -> `<scope>/<basename>@<version>`
   *  so a matching stone shows the npm link and overrides snippet
   *  (revenant-hardening Requirement 16.11). */
  publishedNames?: Record<string, string>;
  /** The resurrection the hero "Watch a resurrection" card features, with its
   *  true totals read from the committed record (Requirement 15.13). */
  featured?: FeaturedResurrection;
}

export function Graveyard({ now, risenKeys, publishedNames, featured }: GraveyardProps) {
  const risenSet = useMemo(() => new Set(risenKeys ?? []), [risenKeys]);
  const reduce = useReducedMotion();
  const [input, setInput] = useState("");
  const [filter, setFilter] = useState<Verdict | "all">("all");
  const [state, setState] = useState<GraveyardState>(INITIAL);
  const abortRef = useRef<AbortController | null>(null);
  const scanTimeRef = useRef<Date>(now ?? new Date());
  const resultsRef = useRef<HTMLDivElement>(null);

  // A registry of each rendered tombstone's root element, keyed by
  // `name@version`, so the worst-advisories panel can scroll to and briefly
  // highlight the matching stone (Requirement 14.4). The highlight is a short,
  // self-clearing visual cue; it carries no datum and respects reduced motion.
  const stoneRefs = useRef<Map<string, HTMLElement>>(new Map());
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const registerStone = useCallback((key: string, el: HTMLElement | null) => {
    if (el) stoneRefs.current.set(key, el);
    else stoneRefs.current.delete(key);
  }, []);

  const focusStone = useCallback(
    (key: string) => {
      const el = stoneRefs.current.get(key);
      if (!el) return;
      el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      el.focus({ preventScroll: true });
      setHighlightKey(key);
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
      highlightTimer.current = setTimeout(() => setHighlightKey(null), 2200);
    },
    [reduce],
  );

  const runScan = useCallback(
    async (value: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      scanTimeRef.current = now ?? new Date();

      setState({ ...INITIAL, phase: "scanning" });

      let res: Response;
      try {
        res = await fetch("/api/scan", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ input: value }),
          signal: controller.signal,
        });
      } catch {
        setState((s) => ({ ...s, phase: "error", error: "Could not reach the scanner." }));
        return;
      }

      if (!res.ok || !res.body) {
        let message = `Scan failed (HTTP ${res.status}).`;
        if (res.status === 429) {
          const retry = res.headers.get("retry-after");
          message = retry
            ? `Too many scans. Try again in ${retry} seconds.`
            : "Too many scans. Please retry shortly.";
        } else {
          try {
            const body = (await res.json()) as { error?: string };
            if (body.error) message = body.error;
          } catch {
            /* keep the generic message */
          }
        }
        setState((s) => ({ ...s, phase: "error", error: message }));
        return;
      }

      const reader = res.body.getReader();
      const textDecoder = new TextDecoder();
      const ndjson = new NdjsonDecoder();

      const apply = (lines: ScanLine[]) => {
        if (lines.length === 0) return;
        setState((s) => {
          let { plots, skipped, truncated, phase } = s;
          for (const line of lines) {
            if (line.type === "plot") {
              plots = orderPlots([...plots, { facts: line.facts, verdict: line.verdict }]);
            } else {
              skipped = line.skipped;
              truncated = line.truncated;
              phase = "done";
            }
          }
          return { ...s, plots, skipped, truncated, phase };
        });
      };

      try {
        for (;;) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          apply(ndjson.push(textDecoder.decode(chunk, { stream: true })));
        }
        apply(ndjson.flush());
      } catch {
        if (!controller.signal.aborted) {
          setState((s) => ({ ...s, phase: "error", error: "The scan stream ended unexpectedly." }));
          return;
        }
      }

      setState((s) => (s.phase === "scanning" ? { ...s, phase: "done" } : s));
    },
    [now],
  );

  // Shareable scan URL: ?repo=owner/name auto-runs a scan on mount
  // (Requirement 4.7).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const repo = params.get("repo");
    if (repo && /^[^/\s]+\/[^/\s]+$/.test(repo)) {
      const url = `https://github.com/${repo}`;
      setInput(url);
      void runScan(url);
    }
    // Run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
    },
    [],
  );

  // Once a scan starts, the hero shrinks to a compact header and the page
  // scrolls down to the graveyard so results come into view (Requirement
  // 14.1). Respect reduced motion by jumping instantly.
  const started = state.phase !== "idle";
  useEffect(() => {
    if (!started) return;
    const el = resultsRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [started, reduce]);

  const scanTime = scanTimeRef.current;
  const scanning = state.phase === "scanning";
  const showEmpty =
    state.phase === "done" && state.plots.length === 0 && state.skipped.length === 0;

  const visiblePlots =
    filter === "all" ? state.plots : state.plots.filter((p) => p.verdict.verdict === filter);

  return (
    <div>
      <Hero
        input={input}
        onInputChange={setInput}
        onSubmit={() => {
          if (input.trim() !== "") void runScan(input);
        }}
        onExample={(value) => setInput(value)}
        scanning={scanning}
        compact={started}
        featured={featured}
      />

      {/* Fluid results container: wide on large screens, generous padding. */}
      <div
        ref={resultsRef}
        className="mx-auto w-full max-w-7xl scroll-mt-20 space-y-8 px-4 py-10 sm:px-8 sm:py-12 lg:px-12"
      >
        {/* Live region: progress and status announced to assistive tech
            (Requirement 4.5). */}
        <p role="status" aria-live="polite" className="text-sm text-ink-mute sm:text-base">
          {scanning && `Exhuming dependencies… ${state.plots.length} unearthed so far.`}
          {state.phase === "done" &&
            !showEmpty &&
            `Scan complete: ${state.plots.length} dependencies, ${state.skipped.length} skipped.`}
          {state.phase === "error" && state.error}
        </p>

        {scanning && (
          <div
            aria-hidden="true"
            className="relative h-1 w-full overflow-hidden rounded-full bg-sky-4"
          >
            <div className="progress-shimmer absolute inset-y-0 left-0 w-1/3 rounded-full bg-gradient-to-r from-transparent via-risen-green to-transparent motion-reduce:animate-none motion-reduce:w-full motion-reduce:via-edge-alive" />
          </div>
        )}

        {showEmpty && (
          <p className="rounded-[var(--radius-card)] border border-sky-4 bg-sky-2/60 p-4 text-sm text-ink-dim sm:text-base">
            This manifest has no registry dependencies to scan. The graveyard is empty.
          </p>
        )}

        {state.truncated && (
          <p className="rounded-[var(--radius-card)] border border-amber-900/50 bg-amber-950/30 p-3 text-xs text-amber-200 sm:text-sm">
            Only the first 200 dependencies were scanned; the rest were truncated.
          </p>
        )}

        {state.plots.length > 0 && (
          <>
            {/* The single source of the verdict counts: the stat cards. The old
                inline counter row was removed so no figure appears twice
                (Requirement 14.4). A stone can be scrolled to and highlighted
                from the worst-advisories panel via `onFocusStone`. */}
            <SummaryStrip plots={state.plots} onFocusStone={focusStone} />

            {/* Verdict filter: the grid animates its layout as the set changes
                (Requirement 14.3). */}
            <div role="group" aria-label="Filter by verdict" className="flex flex-wrap gap-2">
              {FILTERS.map((f) => {
                const active = filter === f.key;
                return (
                  <button
                    key={f.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(f.key)}
                    className={`rounded-[var(--radius-chip)] border px-3.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green sm:text-sm ${
                      active
                        ? "border-risen-green/60 bg-edge-alive/30 text-ink"
                        : "border-sky-4 bg-sky-1/70 text-ink-dim hover:text-ink"
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            <div className="relative overflow-hidden rounded-[var(--radius-card)] border border-sky-4/70 bg-gradient-to-b from-sky-0 via-sky-2 to-sky-3 p-4 pb-0 sm:p-6 sm:pb-0">
              {/* Night-graveyard backdrop (palette from docs/banner.svg),
                  aria-hidden: it only sets the scene (Requirement 9.6). */}
              <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                <svg
                  className="absolute inset-0 h-full w-full"
                  viewBox="0 0 1280 400"
                  preserveAspectRatio="xMidYMid slice"
                >
                  <g fill="#c9d4f0">
                    <circle cx="120" cy="60" r="1.3" opacity="0.7" />
                    <circle cx="430" cy="48" r="1.4" opacity="0.6" />
                    <circle cx="820" cy="54" r="1.2" opacity="0.6" />
                    <circle cx="1120" cy="70" r="1.3" opacity="0.6" />
                    <circle cx="640" cy="90" r="1" opacity="0.5" />
                    <circle cx="260" cy="110" r="1" opacity="0.5" />
                    <circle cx="980" cy="120" r="1" opacity="0.45" />
                  </g>
                  <g transform="translate(1210,60)">
                    <mask id="graveyard-moon">
                      <circle cx="0" cy="0" r="24" fill="#fff" />
                      <circle cx="10" cy="-3" r="23" fill="#000" />
                    </mask>
                    <circle cx="0" cy="0" r="24" fill="#eef3ff" opacity="0.85" mask="url(#graveyard-moon)" />
                  </g>
                  <rect x="0" y="300" width="1280" height="100" fill="#0b1120" opacity="0.6" />
                  <path d="M0,300 Q 320,286 640,300 T 1280,300 L1280,400 L0,400 Z" fill="#070a12" opacity="0.7" />
                </svg>
              </div>

              {/* The stones sit on a grass/earth strip so they do not float
                  (Requirement 14.5: ground the row). */}
              <motion.ul
                layout={!reduce}
                className="relative grid items-stretch gap-x-6 gap-y-10 pb-10"
                style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}
                aria-label="Dependencies"
              >
                <AnimatePresence mode="popLayout">
                  {visiblePlots.map((plot, i) => {
                    const key = `${plot.facts.name}@${plot.facts.resolvedVersion}`;
                    return (
                      <motion.li
                        key={key}
                        layout={!reduce}
                        initial={reduce ? false : { opacity: 0, y: 48, scale: 0.94 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={reduce ? undefined : { opacity: 0, scale: 0.94 }}
                        transition={
                          reduce
                            ? { duration: 0 }
                            : { type: "spring", stiffness: 240, damping: 24, delay: Math.min(i, 14) * 0.05 }
                        }
                        className="flex h-full"
                      >
                        <Tombstone
                          plot={plot}
                          now={scanTime}
                          risen={risenSet.has(key)}
                          publishedAs={publishedNames?.[key] ?? null}
                          index={i}
                          highlighted={highlightKey === key}
                          registerRef={(el) => registerStone(key, el)}
                        />
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </motion.ul>

              {/* Earth/grass strip grounding the whole row. */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-12"
              >
                <div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-[#0a1a12] to-transparent" />
                <svg className="absolute inset-x-0 bottom-0 h-4 w-full" viewBox="0 0 1280 16" preserveAspectRatio="none">
                  <g stroke="#2b6b4b" strokeWidth="2" strokeLinecap="round" opacity="0.6">
                    {Array.from({ length: 64 }).map((_, i) => {
                      const x = i * 20 + 6;
                      return <path key={i} d={`M${x},16 l-2,-10 M${x + 5},16 l1,-8 M${x + 10},16 l3,-11`} />;
                    })}
                  </g>
                </svg>
              </div>
            </div>
          </>
        )}

        {state.skipped.length > 0 && (
          <section aria-label="Skipped dependencies" className="text-xs text-ink-mute sm:text-sm">
            <h2 className="mb-1 font-semibold text-ink-dim">Skipped</h2>
            <ul className="space-y-0.5">
              {state.skipped.map((s) => (
                <li key={s.name}>
                  <span className="font-mono text-ink-dim">{s.name}</span> — {s.reason}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
