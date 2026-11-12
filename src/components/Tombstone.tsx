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
// Layout contract (fixing the cramped-arch / uneven-grid defects):
//   - Every tombstone fills its grid cell to the same width and height
//     (`h-full`, no per-stone scale transform), so a row reads even.
//   - The arched top is a FIXED-HEIGHT zone reserved for the engraved package
//     name (truncated with an ellipsis + title when long) and the death year.
//     The verdict label sits BELOW the arch so nothing collides with the curve.
//   - The decorative SVG silhouette and the moss/cracks/glow sit BEHIND the
//     text (absolute, aria-hidden). Text runs on its own layer with its own
//     readable colour, so decoration never overlaps or clips the words.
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
  deathMarkFor,
  engraveName,
  glowFor,
  isTombstone,
  latestPublishText,
  mossFor,
  resolvedPublishText,
} from "@/lib/presentation";

/** Verdict → restrained night-graveyard palette for the verdict label.
 *  Colour is redundant with the text label, never the only signal
 *  (Requirement 4.3). All tones are chosen to clear WCAG AA on the dark stone
 *  face behind them. */
const VERDICT_LABEL_TONE: Record<Verdict, string> = {
  dead: "bg-rose-950/70 text-rose-100 ring-rose-700/60",
  dying: "bg-amber-950/70 text-amber-100 ring-amber-700/60",
  dormant: "bg-stone-800/80 text-stone-100 ring-stone-600/60",
  alive: "bg-emerald-950/70 text-emerald-100 ring-emerald-700/60",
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

/** Glow intensity → drop-shadow blur on the stele. The glow is the log-scaled
 *  weekly-downloads encoding (how much the corpse still haunts the ecosystem);
 *  intensity 0 (or unknown) gets no glow. */
const GLOW_BLUR = [0, 4, 8, 14, 22];

export interface TombstoneProps {
  plot: Plot;
  /** Scan time, injected so staleness (moss) is deterministic. */
  now: Date;
  /** When true, the dependency has a crypt record: show the risen badge and
   *  link to its trial report (Requirement 4.6). */
  risen?: boolean;
  /** Position in the ordered graveyard. Retained for API compatibility and
   *  used only to give each stone's SVG gradient a unique id. It no longer
   *  scales the stone: every tombstone in a row is the same size so the grid
   *  reads even (that was the uneven-grid defect). */
  index?: number;
}

export function Tombstone({ plot, now, risen = false, index = 0 }: TombstoneProps) {
  const { facts, verdict } = plot;
  const label = VERDICT_LABEL[verdict.verdict];
  const moss = mossFor(facts, now);
  const cracks = cracksFor(facts);
  const glow = glowFor(facts);
  const grave = isTombstone(verdict);

  const engraved = engraveName(facts.name);
  // The death mark (cross + year) is engraved only when the verdict means the
  // package is dead or dying (hardening Requirement 12); it is null for alive
  // and dormant stones, which therefore show no cross and no death year.
  const deathMark = deathMarkFor(verdict.verdict, facts);
  const living = verdict.verdict === "alive";

  const edge = VERDICT_EDGE[verdict.verdict];
  const glowBlur = glow.intensity ? GLOW_BLUR[glow.intensity] : 0;
  // A risen or alive stone glows green; others glow the neutral stone colour.
  const glowColor = risen || verdict.verdict === "alive" ? "rgba(57,255,158,0.55)" : "rgba(148,163,184,0.6)";

  // Accessible summary read as the article's label: states the verdict, its
  // meaning, and the headline data so screen-reader users get the same signal
  // the imagery conveys to sighted users (Requirement 4.3, 9.2, 9.3). Uses the
  // full (untruncated) name and the same unambiguous date labels as the visible
  // rows, so the dependency version is never implied to be fresher than it is.
  const accessibleName =
    `${facts.name} ${facts.resolvedVersion}: ${label} — ${VERDICT_MEANING[verdict.verdict]}. ` +
    `This version published ${resolvedPublishText(facts)}, package last published ${latestPublishText(facts)} ` +
    `(${moss.text}), ${cracks.text}, ${glow.text}.`;

  return (
    <article
      aria-label={accessibleName}
      className="group relative flex h-full w-full min-h-[22rem] flex-col"
    >
      {/* Decorative silhouette layer. Sits behind the content and is
          aria-hidden because every datum it encodes is also written in the text
          layer. preserveAspectRatio="none" lets the stele fill the card exactly,
          so its body edges land at fixed fractions of the card width (left
          18/220, right 202/220). The content layer below insets to those same
          fractions, which is what keeps every word inside the stone outline at
          any width (fixing the text-spills-past-the-edge defect). */}
      <svg
        aria-hidden="true"
        viewBox="0 0 220 320"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
        style={{ filter: glowBlur ? `drop-shadow(0 0 ${glowBlur}px ${glowColor})` : undefined }}
      >
        <defs>
          <linearGradient id={`stone-${index}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2a3142" />
            <stop offset="1" stopColor="#1b2130" />
          </linearGradient>
          {/* Clip so moss can only ever paint inside the stone body, never over
              the area the text occupies. */}
          <clipPath id={`body-${index}`}>
            <path d="M18,320 L18,96 A92,92 0 0 1 202,96 L202,320 Z" />
          </clipPath>
        </defs>
        {/* Base slab (matches the banner's #171d2b plinth). */}
        <rect x="6" y="298" width="208" height="22" rx="6" fill="#171d2b" />
        {/* Stele: a rounded-top headstone. */}
        <path
          d="M18,320 L18,96 A92,92 0 0 1 202,96 L202,320 Z"
          fill={`url(#stone-${index})`}
          stroke={edge}
          strokeWidth="2.5"
        />
        {/* Living treatment: an alive package has not died, so instead of moss
            and cracks it gets a soft living-green wash over the top of the
            stele (the banner's living/risen green). This is a restyle of the
            same silhouette — no layout change — and it is redundant with the
            "Alive" text label, so it carries no datum the text does not already
            state (theme rule). */}
        {living && (
          <g clipPath={`url(#body-${index})`}>
            <rect x="18" y="4" width="184" height="150" fill="#1f6b43" fillOpacity="0.16" />
          </g>
        )}
        {/* Moss: creeping growth confined to the bottom of the stone, clipped
            to the body and kept to the lower ~70px so it sits BEHIND the
            fact-list area only and never reaches the engraving or verdict.
            Height encodes staleness (level 0–3), the same datum as the "last
            publish" row. Low opacity keeps the text above it readable. */}
        {grave && moss.level !== null && moss.level > 0 && (
          <g clipPath={`url(#body-${index})`}>
            <path
              d={`M18,320 L18,${320 - moss.level * 22} Q70,${320 - moss.level * 22 - 10} 110,${320 - moss.level * 18} Q150,${320 - moss.level * 22 - 8} 202,${320 - moss.level * 20} L202,320 Z`}
              fill="#1f6b43"
              fillOpacity="0.38"
            />
          </g>
        )}
        {/* Cracks: one hairline fracture per open advisory (capped), the same
            datum as the "advisories" row. Drawn low on the stone, behind text. */}
        {cracks.count !== null &&
          cracks.count > 0 &&
          Array.from({ length: cracks.count }).map((_, i) => {
            const x = 56 + i * 24;
            return (
              <path
                key={i}
                d={`M${x},196 l6,20 l-5,18 l7,22 l-4,26`}
                fill="none"
                stroke="#0a0d16"
                strokeWidth="1.5"
                strokeOpacity="0.6"
                clipPath={`url(#body-${index})`}
              />
            );
          })}
      </svg>

      {/* Content layer: real text on its own plane above the silhouette.
          Horizontal padding is a percentage so the text column tracks the
          stele's body edges (which sit at 18/220 ≈ 8.2% from each side now that
          the SVG stretches with the card). 10% leaves a small inner margin, so
          labels and values never reach the stone outline at any width. */}
      <div className="relative flex h-full flex-col px-[10%] pb-6 pt-5">
        {/* Arch zone: fixed height, reserved for the engraved name + death year.
            Centered to follow the curve; nothing else lives here so the name
            never collides with the arch. */}
        <div className="flex h-24 flex-col items-center justify-center text-center">
          <h3
            title={engraved.truncated ? engraved.full : undefined}
            className="max-w-full truncate font-mono text-sm font-semibold text-stone-100"
          >
            {engraved.display}
            <span className="ml-1 font-normal text-stone-400">@{facts.resolvedVersion}</span>
          </h3>
          <p className="mt-1 font-mono text-xs text-stone-400">
            {deathMark ? (
              deathMark.text
            ) : living ? (
              // Living treatment: an alive package has not died, so no cross
              // and no year are shown; a short living label takes the arch slot
              // instead (redundant with the "Alive" verdict label below, so it
              // carries no datum the text does not already state). The green
              // tone is the banner's living/risen family.
              <span className="text-emerald-300/90">still living</span>
            ) : (
              // Dormant: inactive but not confirmed dead, so no death cross.
              <span className="text-stone-500">dormant</span>
            )}
          </p>
        </div>

        {/* Verdict label: sits BELOW the arch (fixing the collision defect).
            Text label is the non-colour equivalent of the tone (Req 4.3). */}
        <div className="flex justify-center">
          <span
            className={`rounded-full px-3 py-0.5 text-xs font-semibold uppercase tracking-wider ring-1 ring-inset ${VERDICT_LABEL_TONE[verdict.verdict]}`}
          >
            {label}
          </span>
        </div>

        {/* Fact rows: a single-column label/value list with unambiguous labels
            (fixing the untruthful-engraving defect). The engraved year comes
            from the resolved version (below); here both publish dates are shown
            in full so the row can never imply the depended-on version is fresh:
            "This version published" is the resolved version's date (the one the
            engraving uses), "Package last published" is the whole package's
            newest release with its staleness. Values may wrap under their label
            at narrow widths. Constrained with min-w-0 so nothing spills past the
            stone outline. */}
        <dl className="mt-4 space-y-1.5 text-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <dt className="shrink-0 text-stone-400">This version published</dt>
            <dd className="min-w-0 break-words text-right text-stone-200">{resolvedPublishText(facts)}</dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <dt className="shrink-0 text-stone-400">Package last published</dt>
            <dd className="min-w-0 break-words text-right text-stone-200">
              {latestPublishText(facts)}
              {moss.days !== null && (
                <span className="text-stone-400"> ({moss.days} days ago)</span>
              )}
            </dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <dt className="shrink-0 text-stone-400">Downloads</dt>
            <dd className="min-w-0 break-words text-right text-stone-200">{glow.text}</dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <dt className="shrink-0 text-stone-400">Advisories</dt>
            <dd className="min-w-0 break-words text-right text-stone-200">
              {cracks.count !== null && cracks.count > 0 && (
                <span aria-hidden="true" className="mr-1 text-rose-300">
                  {"†".repeat(cracks.count)}
                </span>
              )}
              {cracks.text}
            </dd>
          </div>
        </dl>

        {/* Moss gauge: width encodes staleness; the number is already stated in
            the "last publish" row above, so this bar is aria-hidden. It is part
            of the text layer (not over the stone text) so it cannot cover
            words. */}
        {grave && moss.level !== null && (
          <div className="mt-3 flex items-center gap-2" aria-hidden="true">
            <span className="text-[10px] uppercase tracking-wide text-stone-500">moss</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded bg-stone-800/80">
              <span
                className="block h-full bg-emerald-700"
                style={{ width: `${(moss.level / 3) * 100}%` }}
              />
            </span>
          </div>
        )}

        {verdict.reasons.length > 0 && (
          <details className="mt-3 text-xs text-stone-300">
            <summary className="cursor-pointer rounded text-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400">
              Why {label.toLowerCase()} ({verdict.reasons.length})
            </summary>
            <ul className="mt-1 space-y-0.5 text-stone-400">
              {verdict.reasons.map((r, i) => (
                <li key={`${r.fact}-${i}`}>
                  <span className="text-stone-500">{r.source}:</span> {r.note}
                </li>
              ))}
            </ul>
          </details>
        )}

        {risen && (
          <p className="mt-auto pt-4">
            <Link
              href={`/trial/${encodeURIComponent(facts.name)}/${encodeURIComponent(facts.resolvedVersion)}`}
              className="inline-flex items-center gap-1 rounded bg-emerald-900/60 px-2 py-1 text-xs font-semibold text-emerald-100 ring-1 ring-inset ring-emerald-600/60 hover:bg-emerald-900/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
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
            <summary className="inline-flex cursor-pointer items-center gap-1 rounded bg-stone-800 px-2 py-1 font-semibold text-stone-100 ring-1 ring-inset ring-stone-600/60 hover:bg-stone-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400">
              Resurrect
            </summary>
            <div className="mt-2 space-y-2 text-stone-300">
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
