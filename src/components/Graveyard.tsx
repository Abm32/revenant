"use client";

// Graveyard: the input form plus the live scan view (tasks 8.3, 8.5, 8.6).
// Contract: Requirements 1.3, 4.1, 4.4, 4.5, 4.7 in
// .kiro/specs/revenant-core/requirements.md and the "UI components" section of
// .kiro/specs/revenant-core/design.md.
//
// Behaviour:
//   - POSTs the pasted manifest / repo URL to /api/scan and consumes the NDJSON
//     stream, rendering tombstones incrementally as each plot arrives and
//     showing progress while the scan runs (Requirement 4.4).
//   - Orders plots with the pure `orderPlots` on every render (Requirement 4.1).
//   - Rejects invalid input by surfacing the 400 message; a 429 shows the
//     retry delay (Requirements 1.3, 10.1). An empty manifest shows an
//     explanatory message, not an error (Requirement 1.4).
//   - Fully keyboard operable; every control has an accessible name; the live
//     region announces progress (Requirement 4.5).
//   - On mount, a `?repo=owner/name` query parameter triggers an automatic
//     scan so a scan URL is shareable (Requirement 4.7).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ScanLine, Skipped } from "@/lib/types";
import { orderPlots, type Plot } from "@/lib/order";
import { NdjsonDecoder } from "@/lib/ndjson";
import { Tombstone } from "./Tombstone";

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

export interface GraveyardProps {
  /** Scan time used for staleness encodings; defaults to now. Injectable for
   *  deterministic rendering/tests. */
  now?: Date;
  /** Keys (`name@version`) that have a crypt record, marked risen
   *  (Requirement 4.6). Supplied at build time by the page from
   *  `loadCryptRecords`. An array (not a Set) so it serializes cleanly across
   *  the server/client boundary; it is turned into a Set here. */
  risenKeys?: readonly string[];
}

export function Graveyard({ now, risenKeys }: GraveyardProps) {
  const risenSet = useMemo(() => new Set(risenKeys ?? []), [risenKeys]);
  const [input, setInput] = useState("");
  const [state, setState] = useState<GraveyardState>(INITIAL);
  const abortRef = useRef<AbortController | null>(null);
  // `now` is fixed for the lifetime of a scan so moss does not jitter between
  // incremental renders.
  const scanTimeRef = useRef<Date>(now ?? new Date());

  const runScan = useCallback(async (value: string) => {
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
  }, [now]);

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

  useEffect(() => () => abortRef.current?.abort(), []);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (input.trim() === "") return;
    void runScan(input);
  };

  const scanTime = scanTimeRef.current;
  const scanning = state.phase === "scanning";
  const showEmpty = state.phase === "done" && state.plots.length === 0 && state.skipped.length === 0;

  return (
    <div className="space-y-6">
      <form onSubmit={onSubmit} className="space-y-2">
        <label htmlFor="scan-input" className="block text-sm font-medium text-stone-300">
          Paste a package.json or a GitHub repository URL
        </label>
        <textarea
          id="scan-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={6}
          spellCheck={false}
          placeholder={'{\n  "dependencies": { "left-pad": "^1.0.0" }\n}'}
          className="w-full rounded-md border border-stone-700 bg-stone-950 p-3 font-mono text-sm text-stone-100 placeholder:text-stone-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-500"
          aria-describedby="scan-help"
        />
        <p id="scan-help" className="text-xs text-stone-500">
          Nothing is installed. Facts come from public registries and advisory
          databases.
        </p>
        <button
          type="submit"
          disabled={scanning || input.trim() === ""}
          className="rounded-md bg-emerald-800 px-4 py-2 text-sm font-semibold text-emerald-50 ring-1 ring-inset ring-emerald-600/50 hover:bg-emerald-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {scanning ? "Scanning…" : "Enter the graveyard"}
        </button>
      </form>

      {/* Live region: progress and status are announced to assistive tech
          (Requirement 4.5). */}
      <p role="status" aria-live="polite" className="text-sm text-stone-400">
        {scanning && `Exhuming dependencies… ${state.plots.length} unearthed so far.`}
        {state.phase === "done" &&
          !showEmpty &&
          `Scan complete: ${state.plots.length} dependencies, ${state.skipped.length} skipped.`}
        {state.phase === "error" && state.error}
      </p>

      {scanning && (
        <div
          aria-hidden="true"
          className="h-0.5 w-full overflow-hidden rounded bg-stone-800"
        >
          <div className="h-full w-1/3 animate-pulse bg-emerald-700 motion-reduce:animate-none" />
        </div>
      )}

      {showEmpty && (
        <p className="rounded-md border border-stone-800 bg-stone-900/50 p-4 text-sm text-stone-300">
          This manifest has no registry dependencies to scan. The graveyard is
          empty.
        </p>
      )}

      {state.truncated && (
        <p className="rounded-md border border-amber-900/50 bg-amber-950/30 p-3 text-xs text-amber-200">
          Only the first 200 dependencies were scanned; the rest were truncated.
        </p>
      )}

      {state.plots.length > 0 && (
        <div
          className="relative overflow-hidden rounded-lg border border-[#2a3350] bg-gradient-to-b from-[#0b0f1a] via-[#0d1322] to-[#141b2e] p-4 sm:p-6"
        >
          {/* Night-graveyard backdrop, palette from docs/banner.svg. Purely
              atmospheric layers are aria-hidden; they carry no datum, so they
              stay minimal (Requirement 9.6: no decoration that encodes nothing
              — these only set the scene the data-bearing tombstones stand in,
              matching the banner's sky/ground/fog). */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            {/* Stars */}
            <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1280 400" preserveAspectRatio="xMidYMid slice">
              <g fill="#c9d4f0">
                <circle cx="120" cy="60" r="1.3" opacity="0.7" />
                <circle cx="430" cy="48" r="1.4" opacity="0.6" />
                <circle cx="820" cy="54" r="1.2" opacity="0.6" />
                <circle cx="1120" cy="70" r="1.3" opacity="0.6" />
                <circle cx="640" cy="90" r="1" opacity="0.5" />
                <circle cx="260" cy="110" r="1" opacity="0.5" />
                <circle cx="980" cy="120" r="1" opacity="0.45" />
              </g>
              {/* Thin crescent moon, top-right, matching the banner. */}
              <g transform="translate(1210,60)">
                <mask id="graveyard-moon">
                  <circle cx="0" cy="0" r="24" fill="#fff" />
                  <circle cx="10" cy="-3" r="23" fill="#000" />
                </mask>
                <circle cx="0" cy="0" r="24" fill="#eef3ff" opacity="0.85" mask="url(#graveyard-moon)" />
              </g>
              {/* Ground line and mounds. */}
              <rect x="0" y="300" width="1280" height="100" fill="#0b1120" opacity="0.6" />
              <path d="M0,300 Q 320,286 640,300 T 1280,300 L1280,400 L0,400 Z" fill="#070a12" opacity="0.7" />
            </svg>
          </div>

          <ul
            className="relative grid grid-cols-1 items-stretch gap-x-5 gap-y-6 sm:grid-cols-2 lg:grid-cols-3"
            aria-label="Dependencies"
          >
            {state.plots.map((plot, i) => {
              const key = `${plot.facts.name}@${plot.facts.resolvedVersion}`;
              return (
                <li key={key} className="flex">
                  <Tombstone plot={plot} now={scanTime} risen={risenSet.has(key)} index={i} />
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {state.skipped.length > 0 && (
        <section aria-label="Skipped dependencies" className="text-xs text-stone-400">
          <h2 className="mb-1 font-semibold text-stone-300">Skipped</h2>
          <ul className="space-y-0.5">
            {state.skipped.map((s) => (
              <li key={s.name}>
                <span className="font-mono text-stone-300">{s.name}</span> — {s.reason}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
