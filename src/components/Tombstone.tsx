// Tombstone: one plot in the graveyard (tasks 8.4, 8.5; hardening task 9.2).
// Contract: Requirements 4.2, 4.3, 4.5, 4.6 in
// .kiro/specs/revenant-core/requirements.md and Requirement 9 in
// .kiro/specs/revenant-hardening/requirements.md (a real tombstone silhouette
// whose every visual encoding still carries data and keeps a text equivalent).
//
// A tombstone shows package name, resolved version, last-publish date, weekly
// downloads, open-advisory count, and the verdict reasons (Requirement 4.2).
// Every visual distinction is also stated in text (Requirement 4.3): the
// verdict is a text label, moss/cracks/glow each sit beside the datum they
// encode. Decoration encodes data only (.kiro/steering/product.md theme rule).
//
// The shape is a rounded-top stele drawn as an inline SVG silhouette (no raster
// asset, no new dependency), palette taken from docs/banner.svg (#2a3142 →
// #1b2130 stone, #39425a edge, #171d2b base). Animations are gated behind
// `motion-safe:` so a visitor who prefers reduced motion sees a still tombstone
// (Requirement 9.4 / revenant-core 4.5).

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
  sceneDepthFor,
} from "@/lib/presentation";

/** Verdict → restrained night-graveyard palette for the stone face and text.
 *  Colour is redundant with the text label, never the only signal
 *  (Requirement 4.3). The stone gradient itself comes from the banner. */
const VERDICT_TONE: Record<Verdict, string> = {
  dead: "text-stone-200",
  dying: "text-amber-100",
  dormant: "text-stone-300",
  alive: "text-emerald-100",
};

/** Verdict → the engraved edge colour of the stele, matching the banner's
 *  dead (red), risen/alive (green) and neutral stone strokes. Redundant with
 *  the text label. */
const VERDICT_EDGE: Record<Verdict, string> = {
  dead: "#6b2b33",
  dying: "#7a5a2b",
  dormant: "#39425a",
  alive: "#2b6b4b",
};

/** Glow intensity → drop-shadow filter on the stele. The glow is the
 *  log-scaled weekly-downloads encoding (how much the corpse still haunts the
 *  ecosystem); intensity 0 (or unknown) gets no glow. Colour matches the
 *  banner's green resurrection glow for risen-eligible stones. */
const GLOW_BLUR = [0, 4, 8, 14, 22];

export interface TombstoneProps {
  plot: Plot;
  /** Scan time, injected so staleness (moss) is deterministic. */
  now: Date;
  /** When true, the dependency has a crypt record: show the risen badge and
   *  link to its trial report (Requirement 4.6). */
  risen?: boolean;
  /** Position in the ordered graveyard, used only for scene depth placement
   *  (hardening Requirement 9.2). Defaults to the front row. */
  index?: number;
}

export function Tombstone({ plot, now, risen = false, index = 0 }: TombstoneProps) {
  const { facts, verdict } = plot;
  const label = VERDICT_LABEL[verdict.verdict];
  const moss = mossFor(facts, now);
  const cracks = cracksFor(facts);
  const glow = glowFor(facts);
  const grave = isTombstone(verdict);
  const depth = sceneDepthFor(index);

  const edge = VERDICT_EDGE[verdict.verdict];
  const glowBlur = glow.intensity ? GLOW_BLUR[glow.intensity] : 0;
  // A risen or alive stone glows green; others glow the neutral stone colour.
  const glowColor = risen || verdict.verdict === "alive" ? "rgba(57,255,158,0.55)" : "rgba(148,163,184,0.6)";

  // Accessible summary read as the article's label: states the verdict, its
  // meaning, and the headline data so screen-reader users get the same signal
  // the imagery conveys to sighted users (Requirement 4.3, 9.2, 9.3).
  const accessibleName =
    `${facts.name} ${facts.resolvedVersion}: ${label} — ${VERDICT_MEANING[verdict.verdict]}. ` +
    `${moss.text}, ${cracks.text}, ${glow.text}. ${depth.text}.`;

  return (
    <article
      aria-label={accessibleName}
      // Scene depth recedes back-row stones slightly (hardening 9.2); the shape
      // scales but text stays legible (9.5). Transform is disabled under
      // reduced motion only insofar as it is static — it never animates.
      style={{
        transform: depth.scale === 1 ? undefined : `scale(${depth.scale})`,
        transformOrigin: "bottom center",
      }}
      className="group relative flex h-full flex-col"
    >
      {/* Tombstone silhouette: a rounded-top stele on a base slab. Inline SVG,
          no raster asset, no new dependency (Requirement 9.2). It sits behind
          the content and is decorative (aria-hidden) because every datum it
          encodes is also written in the text below. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 220 300"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 top-0 h-full w-full"
        style={{ filter: glowBlur ? `drop-shadow(0 0 ${glowBlur}px ${glowColor})` : undefined }}
      >
        <defs>
          <linearGradient id={`stone-${index}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2a3142" />
            <stop offset="1" stopColor="#1b2130" />
          </linearGradient>
        </defs>
        {/* Base slab (matches the banner's #171d2b plinth). */}
        <rect x="8" y="276" width="204" height="22" rx="6" fill="#171d2b" />
        {/* Stele: a rounded-top headstone. Width 180, top radius 90. */}
        <path
          d="M20,300 L20,110 A90,90 0 0 1 200,110 L200,300 Z"
          fill={`url(#stone-${index})`}
          stroke={edge}
          strokeWidth="2.5"
        />
        {/* Cracks: one hairline fracture per open advisory (capped), the same
            datum as the "advisories" row below. Drawn only when advisories are
            known and present. */}
        {cracks.count !== null &&
          cracks.count > 0 &&
          Array.from({ length: cracks.count }).map((_, i) => {
            const x = 60 + i * 24;
            return (
              <path
                key={i}
                d={`M${x},150 l6,22 l-5,20 l7,24 l-4,30`}
                fill="none"
                stroke="#0a0d16"
                strokeWidth="1.5"
                strokeOpacity="0.7"
              />
            );
          })}
        {/* Moss: creeping growth up the base of the stone. Height encodes
            staleness (level 0–3), the same datum as the "last publish" row. */}
        {grave && moss.level !== null && moss.level > 0 && (
          <path
            d={`M20,300 L20,${300 - moss.level * 40} Q60,${300 - moss.level * 40 - 14} 110,${300 - moss.level * 30} Q160,${300 - moss.level * 40 - 10} 200,${300 - moss.level * 36} L200,300 Z`}
            fill="#1f6b43"
            fillOpacity="0.5"
          />
        )}
      </svg>

      {/* Content layer: real text, every encoding restated (Requirement 9.2). */}
      <div className={`relative flex h-full flex-col px-5 pb-8 pt-10 ${VERDICT_TONE[verdict.verdict]}`}>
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
            exact age. Mirrors the SVG moss; hidden from AT because the
            accessible name already says it. */}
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
            {/* Cracks: one mark per advisory (capped); the count is stated too.
                Mirrors the SVG fractures. */}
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
          <p className="mt-auto pt-3">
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
      </div>
    </article>
  );
}
