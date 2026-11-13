"use client";

// SummaryStrip — animated stat cards above the graveyard (revenant-hardening
// Requirement 14.4). A bento layout of the verdict counts and the worst
// advisories. Every figure is a true count from the scan (via the pure
// `tallyVerdicts` / `worstAdvisories`), never a decorative or invented number
// (theme rule). Each count has a text label beside it, so nothing is conveyed
// by colour alone (Requirement 14.8). The tickers fall back to their final
// value under reduced motion (Requirement 14.7, handled inside Ticker).

import type { Plot } from "@/lib/order";
import {
  tallyVerdicts,
  worstAdvisories,
  type VerdictTally,
} from "@/lib/presentation";
import { Ticker } from "@/components/Ticker";
import { BentoGrid } from "@/components/ui/bento-grid";

/** Verdict → the banner edge colour and a short text label (redundant with the
 *  figure's label, never the only signal). */
const VERDICT_CELLS: { key: keyof Omit<VerdictTally, "scanned">; label: string; tone: string }[] = [
  { key: "dead", label: "Dead", tone: "text-rose-300" },
  { key: "dying", label: "Dying", tone: "text-amber-300" },
  { key: "dormant", label: "Dormant", tone: "text-ink-dim" },
  { key: "alive", label: "Alive", tone: "text-emerald-300" },
];

export function SummaryStrip({ plots }: { plots: readonly Plot[] }) {
  const tally = tallyVerdicts(plots);
  const worst = worstAdvisories(plots);

  return (
    <section aria-label="Scan summary" className="space-y-3">
      <BentoGrid className="auto-rows-[6.5rem] grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {/* Scanned total spans two cells so it reads as the headline figure. */}
        <StatCard
          className="col-span-2"
          label="Scanned"
          value={tally.scanned}
          tone="text-ink"
          hint="dependencies with a verdict"
        />
        {VERDICT_CELLS.map((cell) => (
          <StatCard
            key={cell.key}
            label={cell.label}
            value={tally[cell.key]}
            tone={cell.tone}
          />
        ))}
      </BentoGrid>

      {worst.length > 0 && (
        <div className="rounded-[var(--radius-card)] border border-sky-4/70 bg-sky-2/60 p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-mute">
            Worst advisories
          </h3>
          <ul className="mt-2 flex flex-wrap gap-2 text-sm">
            {worst.map((w) => (
              <li
                key={`${w.name}@${w.version}`}
                className="rounded-[var(--radius-chip)] border border-rose-900/60 bg-rose-950/30 px-3 py-1"
              >
                <span className="font-mono text-ink-dim">{w.name}</span>
                <span className="text-ink-mute">@{w.version}</span>
                <span className="ml-2 font-semibold text-rose-200">
                  {w.advisories} open advisor{w.advisories === 1 ? "y" : "ies"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function StatCard({
  label,
  value,
  tone,
  hint,
  className = "",
}: {
  label: string;
  value: number;
  tone: string;
  hint?: string;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col justify-center rounded-[var(--radius-card)] border border-sky-4/70 bg-gradient-to-b from-sky-2 to-sky-1 px-4 py-3 shadow-[var(--shadow-stone)] ${className}`}
    >
      <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-mute">{label}</p>
      <p className={`mt-1 font-display text-3xl font-bold tabular-nums ${tone}`}>
        <Ticker value={value} />
      </p>
      {hint && <p className="mt-0.5 text-[11px] text-ink-mute">{hint}</p>}
    </div>
  );
}
