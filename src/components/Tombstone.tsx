// Tombstone: one plot in the graveyard (tasks 8.4, 8.5).
// Contract: Requirements 4.2, 4.3, 4.5, 4.6 in
// .kiro/specs/revenant-core/requirements.md and the "UI components" section of
// .kiro/specs/revenant-core/design.md.
//
// A tombstone shows package name, resolved version, last-publish date, weekly
// downloads, open-advisory count, and the verdict reasons (Requirement 4.2).
// Every visual distinction is also stated in text (Requirement 4.3): the
// verdict is a text label, moss/cracks/glow each sit beside the datum they
// encode. Decoration encodes data only (.kiro/steering/product.md theme rule).
//
// Styling is a restrained night graveyard: muted stone, a thin glow, no
// cartoon imagery. Animations are gated behind `motion-safe:` so a visitor who
// prefers reduced motion sees a still tombstone (Requirement 4.5).

import type { Verdict } from "@/lib/types";
import type { Plot } from "@/lib/order";
import Link from "next/link";
import {
  VERDICT_LABEL,
  VERDICT_MEANING,
  cracksFor,
  glowFor,
  isTombstone,
  mossFor,
  resolvedPublishText,
} from "@/lib/presentation";

/** Verdict → restrained night-graveyard palette. Colour is redundant with the
 *  text label, never the only signal (Requirement 4.3). */
const VERDICT_TONE: Record<Verdict, string> = {
  dead: "border-stone-700 bg-stone-900/70 text-stone-200",
  dying: "border-amber-900/60 bg-stone-900/60 text-amber-100",
  dormant: "border-stone-800 bg-stone-900/40 text-stone-300",
  alive: "border-emerald-900/50 bg-stone-900/30 text-emerald-100",
};

/** Glow intensity → box-shadow class. The glow is the log-scaled download
 *  encoding; intensity 0 (or unknown) gets no glow. */
const GLOW_CLASS = [
  "",
  "shadow-[0_0_8px_-2px_rgba(148,163,184,0.5)]",
  "shadow-[0_0_14px_-2px_rgba(148,163,184,0.55)]",
  "shadow-[0_0_20px_-1px_rgba(148,163,184,0.6)]",
  "shadow-[0_0_28px_0px_rgba(148,163,184,0.7)]",
];

export interface TombstoneProps {
  plot: Plot;
  /** Scan time, injected so staleness (moss) is deterministic. */
  now: Date;
  /** When true, the dependency has a crypt record: show the risen badge and
   *  link to its trial report (Requirement 4.6). */
  risen?: boolean;
}

export function Tombstone({ plot, now, risen = false }: TombstoneProps) {
  const { facts, verdict } = plot;
  const label = VERDICT_LABEL[verdict.verdict];
  const moss = mossFor(facts, now);
  const cracks = cracksFor(facts);
  const glow = glowFor(facts);
  const grave = isTombstone(verdict);

  const glowClass = glow.intensity ? GLOW_CLASS[glow.intensity] : "";

  // Accessible summary read as the article's label: states the verdict, its
  // meaning, and the headline data so screen-reader users get the same signal
  // the imagery conveys to sighted users (Requirement 4.3, 4.5).
  const accessibleName =
    `${facts.name} ${facts.resolvedVersion}: ${label} — ${VERDICT_MEANING[verdict.verdict]}. ` +
    `${moss.text}, ${cracks.text}, ${glow.text}.`;

  return (
    <article
      aria-label={accessibleName}
      className={`rounded-t-3xl rounded-b-sm border p-4 transition-shadow motion-reduce:transition-none ${VERDICT_TONE[verdict.verdict]} ${glowClass}`}
    >
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="font-mono text-sm font-semibold break-all">
          {facts.name}
          <span className="ml-1 text-stone-400">@{facts.resolvedVersion}</span>
        </h3>
        <span
          className="shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide ring-1 ring-inset ring-stone-600/50"
          // The verdict text label is the non-colour equivalent of the tone.
        >
          {label}
        </span>
      </header>

      {/* Moss strip: width encodes staleness; the text beside it states the
          exact age. Hidden from AT because the accessible name already says it. */}
      {grave && moss.level !== null && (
        <div className="mt-2 flex items-center gap-2" aria-hidden="true">
          <span className="text-[10px] uppercase tracking-wide text-stone-500">moss</span>
          <span className="h-1.5 flex-1 overflow-hidden rounded bg-stone-800">
            <span
              className="block h-full bg-emerald-800/70"
              style={{ width: `${(moss.level / 3) * 100}%` }}
            />
          </span>
        </div>
      )}

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-stone-300">
        <dt className="text-stone-500">Last publish</dt>
        <dd>{moss.text}</dd>
        <dt className="text-stone-500">Resolved</dt>
        <dd>{resolvedPublishText(facts)}</dd>
        <dt className="text-stone-500">Downloads</dt>
        <dd>{glow.text}</dd>
        <dt className="text-stone-500">Advisories</dt>
        <dd>
          {/* Cracks: one mark per advisory (capped); the count is stated too. */}
          {cracks.count !== null && cracks.count > 0 && (
            <span aria-hidden="true" className="mr-1 text-rose-400/80">
              {"†".repeat(cracks.count)}
            </span>
          )}
          {cracks.text}
        </dd>
      </dl>

      {verdict.reasons.length > 0 && (
        <details className="mt-3 text-xs text-stone-400">
          <summary className="cursor-pointer text-stone-300">
            Why {label.toLowerCase()} ({verdict.reasons.length})
          </summary>
          <ul className="mt-1 space-y-0.5">
            {verdict.reasons.map((r, i) => (
              <li key={`${r.fact}-${i}`}>
                <span className="text-stone-500">{r.source}:</span> {r.note}
              </li>
            ))}
          </ul>
        </details>
      )}

      {risen && (
        <p className="mt-3">
          <Link
            href={`/trial/${encodeURIComponent(facts.name)}/${encodeURIComponent(facts.resolvedVersion)}`}
            className="inline-flex items-center gap-1 rounded bg-emerald-900/50 px-2 py-1 text-xs font-semibold text-emerald-100 ring-1 ring-inset ring-emerald-700/50 hover:bg-emerald-900/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            Risen — view trial report
          </Link>
        </p>
      )}

      {/* A dead or dying dependency without a crypt record: offer resurrection.
          Live runs are queued by the operator to stay within demo quotas, so
          the control explains that and offers the exact local command
          (Requirement 10.3). It is a <details> so it is keyboard-operable and
          adds no layout noise until opened. */}
      {!risen && grave && (
        <details className="mt-3 text-xs">
          <summary className="inline-flex cursor-pointer items-center gap-1 rounded bg-stone-800 px-2 py-1 font-semibold text-stone-100 ring-1 ring-inset ring-stone-600/50 hover:bg-stone-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400">
            Resurrect
          </summary>
          <div className="mt-2 space-y-2 text-stone-400">
            <p>
              Live resurrections are queued by the operator to stay within the
              demo&rsquo;s quotas and Kiro credits. You can run this one locally:
            </p>
            <pre className="overflow-x-auto rounded border border-stone-800 bg-stone-950 p-2 font-mono text-[11px] text-stone-200">
              <code>{`npm run resurrect -- ${facts.name}@${facts.resolvedVersion}`}</code>
            </pre>
          </div>
        </details>
      )}
    </article>
  );
}
