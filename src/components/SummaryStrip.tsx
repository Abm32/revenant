"use client";

// SummaryStrip — animated stat cards above the graveyard (revenant-hardening
// Requirement 14.4). One card per verdict plus the scanned total, each with its
// verdict colour, an inline-SVG icon, a big number ticker, and a proportional
// bar showing that verdict's share of the scanned total — all true data from
// the pure `tallyVerdicts`. The worst-advisories panel is a proper card whose
// severity-coloured entries scroll to and highlight the matching stone when
// clicked (via `onFocusStone`). Every figure is a true count, never a
// decorative or invented number (theme rule). Each count keeps a text label, so
// nothing is conveyed by colour alone (Requirement 14.8). The tickers fall back
// to their final value under reduced motion (handled inside Ticker).

import type { Plot } from "@/lib/order";
import {
  tallyVerdicts,
  worstAdvisories,
  type VerdictTally,
} from "@/lib/presentation";
import { Ticker } from "@/components/Ticker";
import { BentoGrid } from "@/components/ui/bento-grid";

type IconKind = "scanned" | "skull" | "hourglass" | "moon" | "leaf";

/** An inline-SVG icon per card; aria-hidden (the label carries the meaning). */
function StatIcon({ kind, className }: { kind: IconKind; className?: string }) {
  const common = { className, viewBox: "0 0 24 24", "aria-hidden": true as const, fill: "currentColor" };
  switch (kind) {
    case "skull":
      return (
        <svg {...common}>
          <path d="M12 2a8 8 0 0 0-8 8v3.5c0 1 .6 1.9 1.5 2.3l.5.2V19a1 1 0 0 0 1 1h1v-2h2v2h4v-2h2v2h1a1 1 0 0 0 1-1v-3l.5-.2A2.5 2.5 0 0 0 20 13.5V10a8 8 0 0 0-8-8Zm-3 9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm6 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z" />
        </svg>
      );
    case "hourglass":
      return (
        <svg {...common}>
          <path d="M6 2h12v2l-5 6 5 6v2a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-2l5-6-5-6V2Zm2.2 2L12 8.5 15.8 4H8.2Z" />
        </svg>
      );
    case "moon":
      return (
        <svg {...common}>
          <path d="M20 14.5A8 8 0 0 1 9.5 4 7 7 0 1 0 20 14.5Z" />
        </svg>
      );
    case "leaf":
      return (
        <svg {...common}>
          <path d="M5 19c0-8 6-14 14-14 0 8-6 14-14 14Zm2-2c5-1 8-4 9-9-5 1-8 4-9 9Z" />
        </svg>
      );
    case "scanned":
      return (
        <svg {...common}>
          <path d="M10 2a8 8 0 1 0 5.3 14l5 5 1.4-1.4-5-5A8 8 0 0 0 10 2Zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z" />
        </svg>
      );
  }
}

/** Verdict → its edge colour, text label, icon, bar colour, and the tone class
 *  for the figure (redundant with the label, never the only signal). */
const VERDICT_CELLS: {
  key: keyof Omit<VerdictTally, "scanned">;
  label: string;
  icon: IconKind;
  tone: string;
  bar: string;
  ring: string;
}[] = [
  { key: "dead", label: "Dead", icon: "skull", tone: "text-rose-300", bar: "bg-rose-500/70", ring: "ring-rose-800/50" },
  { key: "dying", label: "Dying", icon: "hourglass", tone: "text-amber-300", bar: "bg-amber-500/70", ring: "ring-amber-800/50" },
  { key: "dormant", label: "Dormant", icon: "moon", tone: "text-ink-dim", bar: "bg-slate-400/60", ring: "ring-slate-700/50" },
  { key: "alive", label: "Alive", icon: "leaf", tone: "text-emerald-300", bar: "bg-emerald-500/70", ring: "ring-emerald-800/50" },
];

/** Severity tint for a worst-advisory entry, scaled by its open-advisory count
 *  (the count itself is the datum; colour is redundant with the number). */
function advisoryTone(count: number): string {
  if (count >= 3) return "border-rose-700/70 bg-rose-950/40 text-rose-100";
  if (count === 2) return "border-rose-800/60 bg-rose-950/25 text-rose-200";
  return "border-amber-800/60 bg-amber-950/25 text-amber-200";
}

export interface SummaryStripProps {
  plots: readonly Plot[];
  /** Scroll to and highlight the stone with this `name@version` key. */
  onFocusStone?: (key: string) => void;
}

export function SummaryStrip({ plots, onFocusStone }: SummaryStripProps) {
  const tally = tallyVerdicts(plots);
  const worst = worstAdvisories(plots);
  const total = tally.scanned;

  return (
    <section aria-label="Scan summary" className="space-y-4">
      <BentoGrid className="auto-rows-[9rem] grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {/* Scanned total spans two cells so it reads as the headline figure. */}
        <StatCard
          className="col-span-2 sm:col-span-3 lg:col-span-1"
          label="Scanned"
          value={total}
          tone="text-ink"
          bar="bg-moonlight/50"
          ring="ring-sky-4"
          icon="scanned"
          share={null}
          hint="dependencies with a verdict"
        />
        {VERDICT_CELLS.map((cell) => (
          <StatCard
            key={cell.key}
            label={cell.label}
            value={tally[cell.key]}
            tone={cell.tone}
            bar={cell.bar}
            ring={cell.ring}
            icon={cell.icon}
            share={total > 0 ? tally[cell.key] / total : 0}
          />
        ))}
      </BentoGrid>

      {worst.length > 0 && (
        <div className="rounded-[var(--radius-card)] border border-sky-4/70 bg-sky-2/60 p-5 shadow-[var(--shadow-stone)]">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-ink-mute">
            Worst advisories
          </h3>
          <p className="mt-1 text-xs text-ink-mute">
            Open advisory counts from OSV.dev. Select one to jump to its stone.
          </p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {worst.map((w) => {
              const key = `${w.name}@${w.version}`;
              const label = `${w.name} ${w.version}, ${w.advisories} open advisor${w.advisories === 1 ? "y" : "ies"}; jump to its stone`;
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => onFocusStone?.(key)}
                    aria-label={label}
                    className={`inline-flex items-center gap-2 rounded-[var(--radius-chip)] border px-3 py-1.5 text-sm ring-1 ring-inset transition-colors hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-risen-green ${advisoryTone(w.advisories)}`}
                  >
                    <span className="font-mono text-ink-dim">{w.name}</span>
                    <span className="font-mono text-ink-mute">@{w.version}</span>
                    <span className="font-semibold">
                      {w.advisories} open
                    </span>
                  </button>
                </li>
              );
            })}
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
  bar,
  ring,
  icon,
  share,
  hint,
  className = "",
}: {
  label: string;
  value: number;
  tone: string;
  bar: string;
  ring: string;
  icon: IconKind;
  /** This verdict's share of the scanned total (0..1) for the proportional
   *  bar, or null for the headline card (which has no share of itself). */
  share: number | null;
  hint?: string;
  className?: string;
}) {
  const pct = share === null ? null : Math.round(share * 100);
  return (
    <div
      className={`flex flex-col justify-between rounded-[var(--radius-card)] border border-sky-4/70 bg-gradient-to-b from-sky-2 to-sky-1 p-4 shadow-[var(--shadow-stone)] ring-1 ring-inset ${ring} ${className}`}
    >
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-mute">{label}</p>
        <StatIcon kind={icon} className={`h-5 w-5 ${tone}`} />
      </div>
      <p className={`font-display text-4xl font-bold tabular-nums ${tone}`}>
        <Ticker value={value} />
      </p>
      {pct !== null ? (
        <div>
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-sky-4/60"
            role="img"
            aria-label={`${pct}% of scanned dependencies`}
          >
            <div className={`h-full rounded-full ${bar}`} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-ink-mute">{pct}% of scanned</p>
        </div>
      ) : (
        hint && <p className="text-[11px] text-ink-mute">{hint}</p>
      )}
    </div>
  );
}
