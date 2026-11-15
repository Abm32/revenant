"use client";

// Tombstone: one plot in the graveyard (tasks 8.4, 8.5; hardening tasks 9.2,
// 15.6).
// Contract: Requirements 4.2, 4.3, 4.5, 4.6 in
// .kiro/specs/revenant-core/requirements.md and Requirements 9, 12, 14 in
// .kiro/specs/revenant-hardening/requirements.md.
//
// DATA (unchanged from revenant-core): a tombstone shows package name, resolved
// version, both distinctly labelled publish dates, weekly downloads, open
// advisory count, and the verdict reasons (Requirement 4.2). Every visual
// distinction is also stated in text (Requirement 4.3). The death mark (cross +
// year) is engraved only when the verdict is dead/dying (hardening Requirement
// 12). The risen green glow and the trial-report link are kept (Requirement
// 12.5). None of this logic changed in the redesign.
//
// DEPTH (hardening Requirement 14.3): the stone now sits inside a MagicCard that
// paints a pointer-following glare, a gentle transform-only 3D tilt on hover, a
// green BorderBeam only on a risen stone, and a restrained red/ember aura only
// on a dead stone (redundant with the "Dead" text label, so it carries no datum
// the text does not already state). The verdict reasons remain a keyboard-
// operable <details> that animates open. All motion is transform/opacity only
// and respects prefers-reduced-motion via the global MotionConfig plus the
// explicit guard here.

import { useRef, useState } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import type { Verdict } from "@/lib/types";
import type { Plot } from "@/lib/order";
import Link from "next/link";
import { MagicCard } from "@/components/ui/magic-card";
import { BorderBeam } from "@/components/ui/border-beam";
import {
  VERDICT_LABEL,
  VERDICT_MEANING,
  cracksFor,
  deathMarkFor,
  glowFor,
  isTombstone,
  latestPublishText,
  mossFor,
  npmPackageUrl,
  overridesSnippet,
  resolvedPublishText,
} from "@/lib/presentation";

/** Verdict → restrained night-graveyard palette for the verdict label. Colour
 *  is redundant with the text label, never the only signal (Requirement 4.3). */
const VERDICT_LABEL_TONE: Record<Verdict, string> = {
  dead: "bg-rose-950/70 text-rose-100 ring-rose-700/60",
  dying: "bg-amber-950/70 text-amber-100 ring-amber-700/60",
  dormant: "bg-stone-800/80 text-stone-100 ring-stone-600/60",
  alive: "bg-emerald-950/70 text-emerald-100 ring-emerald-700/60",
};

/** Verdict → engraved edge colour of the stele (banner strokes). */
const VERDICT_EDGE: Record<Verdict, string> = {
  dead: "#6b2b33",
  dying: "#7a5a2b",
  dormant: "#39425a",
  alive: "#2b6b4b",
};

/** Glow intensity → drop-shadow blur on the stele (log weekly downloads). */
const GLOW_BLUR = [0, 4, 8, 14, 22];

export interface TombstoneProps {
  plot: Plot;
  now: Date;
  risen?: boolean;
  /** When the risen build is published, `<scope>/<basename>@<version>`, so the
   *  stone shows the npm link and overrides snippet (revenant-hardening
   *  Requirement 16.11). `null`/absent means not published yet. */
  publishedAs?: string | null;
  index?: number;
  /** Briefly highlighted after being targeted from the worst-advisories panel
   *  (Requirement 14.4). A transient visual cue only; carries no datum. */
  highlighted?: boolean;
  /** Registers the card's root element with the parent so it can be scrolled
   *  to and focused. */
  registerRef?: (el: HTMLElement | null) => void;
}

export function Tombstone({
  plot,
  now,
  risen = false,
  publishedAs = null,
  index = 0,
  highlighted = false,
  registerRef,
}: TombstoneProps) {
  const { facts, verdict } = plot;
  const label = VERDICT_LABEL[verdict.verdict];
  const moss = mossFor(facts, now);
  const cracks = cracksFor(facts);
  const glow = glowFor(facts);
  const grave = isTombstone(verdict);

  const deathMark = deathMarkFor(verdict.verdict, facts);
  const living = verdict.verdict === "alive";
  const dead = verdict.verdict === "dead";

  // Overrides snippet for a published risen build (Requirement 16.11). Built
  // from the corpse name/version and the published name; empty when unpublished.
  const publishedOverrides = overridesSnippet({
    corpse: { name: facts.name, version: facts.resolvedVersion },
    risen: { publishedAs },
  });

  const edge = VERDICT_EDGE[verdict.verdict];
  const glowBlur = glow.intensity ? GLOW_BLUR[glow.intensity] : 0;
  const glowColor =
    risen || verdict.verdict === "alive" ? "rgba(57,255,158,0.55)" : "rgba(148,163,184,0.6)";

  // Pointer-driven 3D tilt (transform-only). Disabled under reduced motion.
  const reduce = useReducedMotion();
  const cardRef = useRef<HTMLDivElement>(null);
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const rotateX = useSpring(useTransform(py, [0, 1], [11, -11]), { stiffness: 200, damping: 18 });
  const rotateY = useSpring(useTransform(px, [0, 1], [-11, 11]), { stiffness: 200, damping: 18 });

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reduce) return;
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect) return;
    px.set((e.clientX - rect.left) / rect.width);
    py.set((e.clientY - rect.top) / rect.height);
  };
  const onLeave = () => {
    px.set(0.5);
    py.set(0.5);
  };

  const accessibleName =
    `${facts.name} ${facts.resolvedVersion}: ${label} — ${VERDICT_MEANING[verdict.verdict]}. ` +
    `This version published ${resolvedPublishText(facts)}, package last published ${latestPublishText(facts)} ` +
    `(${moss.text}), ${cracks.text}, ${glow.text}.`;

  return (
    <motion.div
      ref={(el) => {
        cardRef.current = el;
        registerRef?.(el);
      }}
      tabIndex={-1}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      style={reduce ? undefined : { rotateX, rotateY, transformPerspective: 900 }}
      className={`h-full w-full rounded-[var(--radius-card)] outline-none transition-[box-shadow] duration-500 ${
        highlighted ? "ring-2 ring-risen-green ring-offset-2 ring-offset-sky-2" : ""
      }`}
    >
      <MagicCard
        gradientColor={risen || living ? "#113826" : dead ? "#3a1420" : "#1b2336"}
        gradientFrom={risen || living ? "#39ff9e" : dead ? "#f05c5c" : "#39425a"}
        gradientTo="#1b2336"
        gradientOpacity={0.6}
        gradientSize={260}
        className="h-full w-full rounded-[var(--radius-card)]"
      >
        {/* Risen stones get the green border beam (Requirement 14.3, 12.5). */}
        {risen && !reduce && (
          <BorderBeam
            size={90}
            duration={7}
            colorFrom="#39ff9e"
            colorTo="#2b6b4b"
            className="rounded-[var(--radius-card)]"
          />
        )}
        <article
          aria-label={accessibleName}
          className="group relative flex h-full w-full min-h-[25rem] flex-col"
        >
          {/* A risen stone breathes a slow green glow and releases a few faint
              spirit wisps — opacity/transform only, paused under reduced
              motion. The glow is redundant with the "Risen" link below. */}
          {risen && (
            <>
              <div
                aria-hidden="true"
                className="risen-breathe pointer-events-none absolute inset-0 rounded-[var(--radius-card)]"
                style={{ boxShadow: "inset 0 -50px 70px -30px rgba(57,255,158,0.45)" }}
              />
              {!reduce && (
                <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-20 flex justify-center gap-6">
                  {[0, 1, 2].map((w) => (
                    <span
                      key={w}
                      className="spirit-wisp block h-6 w-1 rounded-full bg-risen-green/50 blur-[2px]"
                      style={{ animationDelay: `${w * 1.8}s` }}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {/* Dead stones get a restrained ember/red aura (redundant with the
              "Dead" label). */}
          {dead && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-[var(--radius-card)] opacity-60"
              style={{ boxShadow: "inset 0 -40px 60px -30px rgba(240,92,92,0.4)" }}
            />
          )}

          {/* Decorative silhouette layer (aria-hidden; every datum it encodes is
              written in the text layer). */}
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
              <clipPath id={`body-${index}`}>
                <path d="M18,320 L18,96 A92,92 0 0 1 202,96 L202,320 Z" />
              </clipPath>
            </defs>
            {/* Intentional full-width base plinth the stele stands on (spans
                the whole card width so there are no stray dark corner squares;
                it grounds the stone instead of appearing to float). */}
            <rect x="0" y="300" width="220" height="20" fill="#171d2b" />
            <rect x="0" y="300" width="220" height="3" fill="#20273a" />
            <path
              d="M18,320 L18,96 A92,92 0 0 1 202,96 L202,320 Z"
              fill={`url(#stone-${index})`}
              stroke={edge}
              strokeWidth="2.5"
            />
            {living && (
              <g clipPath={`url(#body-${index})`}>
                <rect x="18" y="4" width="184" height="150" fill="#1f6b43" fillOpacity="0.16" />
              </g>
            )}
            {grave && moss.level !== null && moss.level > 0 && (
              <g clipPath={`url(#body-${index})`}>
                <path
                  d={`M18,320 L18,${320 - moss.level * 22} Q70,${320 - moss.level * 22 - 10} 110,${320 - moss.level * 18} Q150,${320 - moss.level * 22 - 8} 202,${320 - moss.level * 20} L202,320 Z`}
                  fill="#1f6b43"
                  fillOpacity="0.38"
                />
              </g>
            )}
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

          {/* Content layer. */}
          <div className="relative flex h-full flex-col px-[10%] pb-7 pt-6">
            <div className="flex min-h-28 flex-col items-center justify-center text-center">
              {/* The package name is never truncated (Requirement 14.10): it
                  wraps and breaks long words, and shrinks a step for long names
                  so it still fits the arch. The version is a single nowrap unit
                  (Requirement 14.10): it never breaks mid-token, so when the
                  name and version do not fit on one line the whole "@version"
                  drops to its own line instead of splitting inside the number. */}
              <h3
                className={`w-full break-words font-display font-bold tracking-wide text-stone-100 ${
                  facts.name.length > 18 ? "text-base" : "text-lg"
                }`}
              >
                {facts.name}{" "}
                <span className="inline-block whitespace-nowrap font-mono text-sm font-normal text-stone-400">
                  @{facts.resolvedVersion}
                </span>
              </h3>
              <p className="mt-1.5 font-mono text-xs text-stone-400 sm:text-[13px]">
                {deathMark ? (
                  deathMark.text
                ) : living ? (
                  <span className="text-emerald-300/90">still living</span>
                ) : (
                  <span className="text-stone-500">dormant</span>
                )}
              </p>
            </div>

            <div className="flex justify-center">
              <span
                className={`rounded-full px-4 py-1 text-sm font-bold uppercase tracking-[0.2em] shadow-sm ring-1 ring-inset ${VERDICT_LABEL_TONE[verdict.verdict]}`}
              >
                {label}
              </span>
            </div>

            <dl className="mt-5 space-y-2.5 text-left text-[13px]">
              <div>
                <dt className="text-stone-400">This version published</dt>
                <dd className="mt-0.5 text-stone-200">{resolvedPublishText(facts)}</dd>
              </div>
              <div>
                <dt className="text-stone-400">Package last published</dt>
                <dd className="mt-0.5 text-stone-200">
                  {latestPublishText(facts)}
                  {moss.days !== null && <span className="text-stone-400"> ({moss.days} days ago)</span>}
                </dd>
              </div>
              <div>
                <dt className="text-stone-400">Downloads</dt>
                <dd className="mt-0.5 text-stone-200">{glow.text}</dd>
              </div>
              <div>
                <dt className="text-stone-400">Advisories</dt>
                <dd className="mt-0.5 text-stone-200">
                  {cracks.count !== null && cracks.count > 0 && (
                    <span aria-hidden="true" className="mr-1 text-rose-300">
                      {"†".repeat(cracks.count)}
                    </span>
                  )}
                  {cracks.text}
                </dd>
              </div>
            </dl>

            {grave && moss.level !== null && (
              <div className="mt-3 flex items-center gap-2" aria-hidden="true">
                <span className="text-[10px] uppercase tracking-wide text-stone-500">moss</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded bg-stone-800/80">
                  <span className="block h-full bg-emerald-700" style={{ width: `${(moss.level / 3) * 100}%` }} />
                </span>
              </div>
            )}

            {/* Action row pinned to the bottom so every stone in a row shares one
                baseline on the ground strip regardless of content height
                (Requirement 14.3, 14.5). */}
            <div className="mt-auto space-y-3 pt-4">
              {verdict.reasons.length > 0 && (
                <details className="group/details text-xs text-stone-300">
                  <summary className="cursor-pointer list-none rounded text-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green">
                    <span className="underline decoration-dotted underline-offset-2">
                      Why {label.toLowerCase()} ({verdict.reasons.length})
                    </span>
                  </summary>
                  {/* The reasons animate open: a transform/opacity-only reveal via
                      a grid-rows trick would thrash layout, so we animate opacity
                      and a small translate only; the content is always present in
                      the DOM, so keyboard and screen readers reach it. */}
                  <motion.ul
                    initial={reduce ? false : { opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: reduce ? 0 : 0.2 }}
                    className="mt-1 space-y-0.5 text-stone-400"
                  >
                    {verdict.reasons.map((r, i) => (
                      <li key={`${r.fact}-${i}`}>
                        <span className="text-stone-500">{r.source}:</span> {r.note}
                      </li>
                    ))}
                  </motion.ul>
                </details>
              )}

              {risen && (
                <p className="flex flex-wrap gap-2">
                  <Link
                    href={`/ritual/${encodeURIComponent(facts.name)}/${encodeURIComponent(facts.resolvedVersion)}`}
                    className="inline-flex items-center gap-1 rounded bg-emerald-900/70 px-2 py-1 text-xs font-semibold text-emerald-100 ring-1 ring-inset ring-emerald-500/60 hover:bg-emerald-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green"
                  >
                    <span aria-hidden="true">▶</span> Watch the ritual
                  </Link>
                  <Link
                    href={`/trial/${encodeURIComponent(facts.name)}/${encodeURIComponent(facts.resolvedVersion)}`}
                    className="inline-flex items-center gap-1 rounded bg-emerald-950/50 px-2 py-1 text-xs font-semibold text-emerald-200 ring-1 ring-inset ring-emerald-700/60 hover:bg-emerald-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green"
                  >
                    Trial report
                  </Link>
                </p>
              )}
              {risen &&
                (publishedAs ? (
                  <div className="space-y-1 text-[11px] text-stone-300">
                    <p>
                      Published as{" "}
                      <a
                        href={npmPackageUrl(publishedAs) ?? "#"}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-emerald-200 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green"
                      >
                        {publishedAs}
                      </a>
                    </p>
                    {publishedOverrides.published ? (
                      <pre className="overflow-x-auto rounded border border-stone-800 bg-stone-950 p-2 font-mono text-[11px] text-stone-200">
                        <code>{publishedOverrides.snippet}</code>
                      </pre>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-[11px] text-stone-400">
                    The risen build is not published yet, so no{" "}
                    <code className="text-stone-300">overrides</code> snippet is
                    shown; run the ritual locally to build it.
                  </p>
                ))}

              {!risen && grave && (
                <div className="space-y-2 text-xs text-stone-300">
                  <p>Resurrections run locally with Kiro CLI. Run this one:</p>
                  <CopyCommand command={`npm run resurrect -- ${facts.name}@${facts.resolvedVersion}`} />
                </div>
              )}
            </div>
          </div>
        </article>
      </MagicCard>
    </motion.div>
  );
}

/** The exact local resurrect command with a copy button (revenant-hardening
 *  Requirement 15.12). The command text is always visible so it works without
 *  the clipboard API; the button is a convenience and is keyboard operable. */
function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(command).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => {
        /* clipboard blocked: the command stays visible to copy by hand */
      },
    );
  };
  return (
    <div className="flex items-stretch gap-1">
      <pre className="min-w-0 flex-1 overflow-x-auto rounded border border-stone-800 bg-stone-950 p-2 font-mono text-[11px] text-stone-200">
        <code>{command}</code>
      </pre>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Command copied" : "Copy command"}
        className="shrink-0 rounded border border-stone-700 bg-stone-900 px-2 text-[11px] font-semibold text-stone-200 hover:bg-stone-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
