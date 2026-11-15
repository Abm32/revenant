"use client";

// Hero — the landing scene (revenant-hardening Requirement 14.1).
//
// A full-bleed night-graveyard atmosphere consistent with docs/banner.svg: a
// faint moonlight spotlight, slow parallax fog layers, subtle embers, and a
// silhouette graveyard horizon (hills, tombstones, a dead tree, a glowing moon)
// along the bottom. The title REVENANT reveals letter by letter with a faint
// glow; the tagline "Your package.json is haunted." follows. The scan input is
// a wide glass card with an animated border beam while idle and a pulsing
// primary button. Once a scan starts the hero shrinks smoothly to a compact
// header so results come into view.
//
// Accessibility & performance:
//   - The atmosphere (spotlight, fog, particles, horizon) is aria-hidden; it
//     only sets the scene (theme rule: it encodes nothing, so it stays minimal).
//   - Particles/spotlight render only while the hero is on screen (an
//     IntersectionObserver unmounts them when scrolled away), so the rAF loop
//     pauses off screen (Requirement 14.9).
//   - prefers-reduced-motion: the title, tagline, fog, and spotlight fall back
//     to a static, fully-visible state (Requirement 14.7); Motion's
//     reducedMotion policy keeps every `motion` child calm.
//   - The form is fully keyboard operable with visible focus and accessible
//     names (Requirement 14.8).

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { Particles } from "@/components/ui/particles";
import { Spotlight } from "@/components/ui/spotlight-new";
import { TextAnimate } from "@/components/ui/text-animate";
import { MagicCard } from "@/components/ui/magic-card";
import { BorderBeam } from "@/components/ui/border-beam";

/** A worked example the "paste a package.json" chip drops into the textarea. */
const EXAMPLE_MANIFEST = `{
  "dependencies": {
    "request": "^2.88.0",
    "left-pad": "^1.3.0",
    "react": "^19.0.0"
  }
}`;

const EXAMPLE_REPO = "https://github.com/expressjs/express";

const TITLE = "REVENANT";

/** The resurrection the hero features, with the true totals from its committed
 *  record (Requirement 15.13). Supplied by the server page; never invented. */
export interface FeaturedResurrection {
  name: string;
  version: string;
  status: string;
  functionsVerified: number;
  functionsTotal: number;
  inputsRun: number;
  advisoriesFixed: number;
  href: string;
}

export interface HeroProps {
  input: string;
  onInputChange: (value: string) => void;
  onSubmit: () => void;
  onExample: (value: string) => void;
  scanning: boolean;
  /** Once a scan has started (or finished) the hero shrinks to a compact
   *  header so the graveyard is in view (Requirement 14.1). */
  compact: boolean;
  /** The resurrection featured by the "Watch a resurrection" card. */
  featured?: FeaturedResurrection;
}

/** Observe whether an element is on screen, to pause the particle canvas when
 *  it is not (Requirement 14.9). */
function useOnScreen<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [onScreen, setOnScreen] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setOnScreen(entry?.isIntersecting ?? true),
      { rootMargin: "0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, onScreen];
}

export function Hero({
  input,
  onInputChange,
  onSubmit,
  onExample,
  scanning,
  compact,
  featured,
}: HeroProps) {
  const reduce = useReducedMotion();
  const [sceneRef, onScreen] = useOnScreen<HTMLElement>();

  // When the hero is compact (after a scan) the pasted manifest would otherwise
  // sit in a cramped multi-line textarea. Collapse it to a single-line summary
  // with an Edit affordance; expanding restores the full textarea. The full
  // hero always shows the textarea (Requirement 14.1, 14.7).
  const [editing, setEditing] = useState(false);
  const collapsed = compact && !editing && input.trim() !== "";
  const summary = input.trim().replace(/\s+/g, " ");

  return (
    <section
      ref={sceneRef}
      className={`relative isolate flex w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-sky-0 via-sky-2 to-sky-3 px-4 transition-[min-height,padding] duration-700 ease-out sm:px-8 ${
        compact ? "min-h-0 py-10 sm:py-12" : "min-h-[85vh] py-16 sm:py-24"
      }`}
    >
      {/* Atmosphere — purely scene-setting, aria-hidden (Requirement 14.8). */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <Spotlight
          gradientFirst="radial-gradient(68.54% 68.72% at 55.02% 31.46%, hsla(222, 60%, 92%, .12) 0, hsla(222, 60%, 70%, .04) 50%, transparent 80%)"
          gradientSecond="radial-gradient(50% 50% at 50% 50%, hsla(222, 60%, 90%, .08) 0, transparent 80%)"
          gradientThird="radial-gradient(50% 50% at 50% 50%, hsla(28, 80%, 65%, .06) 0, transparent 80%)"
        />

        {/* Moon in the sky. Rendered in its own unclipped layer (not inside the
            bottom horizon SVG, whose `slice` crop sheared its glow): the glow is
            a radial gradient that fades fully to transparent.

            On narrow screens (<640px) the centred tagline runs nearly edge to
            edge, so a large moon would sit on top of "Your package.json is
            haunted." and make it unreadable. There the moon is small and tucked
            into the very top-right corner, above the eyebrow line, where no text
            reaches. From `sm` up (where the column is narrower than the
            viewport) it grows and drops to its usual place high in the sky,
            still clear of the scan card. It lives in the `-z-10` atmosphere
            layer, so it is behind every text element at every width. */}
        <div className="absolute right-[4%] top-[2%] h-28 w-28 sm:right-[8%] sm:top-[10%] sm:h-72 sm:w-72">
          {/* Soft glow — fades completely to transparent, no hard edge. */}
          <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_50%_50%,rgba(238,243,255,0.55)_0%,rgba(238,243,255,0.16)_34%,rgba(238,243,255,0)_70%)]" />
          {/* Moon disc with a faint crescent shadow. */}
          <div className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#eef3ff] opacity-90 shadow-[0_0_40px_10px_rgba(238,243,255,0.25)] sm:h-24 sm:w-24">
            <div className="absolute right-[-14%] top-[-10%] h-full w-full rounded-full bg-sky-0/55" />
          </div>
        </div>

        {/* Slow parallax fog layers drifting near the horizon. */}
        <div className="fog-layer-a absolute inset-x-[-10%] bottom-24 h-48 bg-[radial-gradient(60%_100%_at_50%_100%,rgba(120,140,180,0.18),transparent_70%)] blur-2xl motion-reduce:animate-none" />
        <div className="fog-layer-b absolute inset-x-[-10%] bottom-10 h-56 bg-[radial-gradient(70%_100%_at_50%_100%,rgba(90,110,150,0.22),transparent_70%)] blur-2xl motion-reduce:animate-none" />

        {onScreen && !compact && (
          <Particles
            className="absolute inset-0"
            quantity={reduce ? 24 : 110}
            color="#f0a35e"
            ease={70}
            size={0.5}
            vy={-0.06}
          />
        )}

        {/* Silhouette graveyard horizon: hills, tombstones, a dead tree, and a
            glowing moon, drawn full-bleed along the bottom. */}
        <svg
          className="absolute inset-x-0 bottom-0 h-[42%] w-full"
          viewBox="0 0 1440 320"
          preserveAspectRatio="xMidYMax slice"
        >
          {/* Far hill. */}
          <path
            d="M0,180 Q 240,130 520,165 T 1040,150 T 1440,170 L1440,320 L0,320 Z"
            fill="#0b1120"
            opacity="0.8"
          />
          {/* Near hill / ground line. */}
          <path
            d="M0,230 Q 360,200 720,224 T 1440,218 L1440,320 L0,320 Z"
            fill="#070a12"
          />
          {/* Dead tree. */}
          <g fill="#070a12" transform="translate(150,150)">
            <path d="M0,80 L6,20 L10,80 Z" />
            <path d="M6,40 L-18,18 M6,52 L26,26 M6,30 L-6,8 M6,34 L20,10" stroke="#070a12" strokeWidth="3" fill="none" />
          </g>
          {/* A few tombstone silhouettes along the ridge. */}
          <g fill="#070a12">
            <path d="M360,236 v-40 a16,16 0 0 1 32,0 v40 Z" />
            <path d="M430,240 v-30 a12,12 0 0 1 24,0 v30 Z" />
            <rect x="520" y="212" width="8" height="30" />
            <rect x="512" y="220" width="24" height="6" />
            <path d="M960,236 v-44 a18,18 0 0 1 36,0 v44 Z" />
            <rect x="1050" y="214" width="8" height="28" />
            <rect x="1042" y="222" width="24" height="6" />
            <path d="M1120,238 v-34 a14,14 0 0 1 28,0 v34 Z" />
          </g>
        </svg>
      </div>

      <div className="relative mx-auto w-full max-w-4xl text-center">
        <p
          className={`font-semibold uppercase tracking-[0.4em] text-ember/80 transition-all duration-500 ${
            compact ? "text-[10px]" : "text-xs sm:text-sm"
          }`}
        >
          Kiroween · Resurrection
        </p>

        {/* Letter-by-letter title reveal with a faint glow. The word REVENANT
            must never wrap at any width (320px up): it is a single
            whitespace-nowrap line of inline letter spans, and the font size is
            clamped to viewport width with enough headroom for the 0.1em
            letter-spacing so the whole word always fits inside the padding. */}
        <h1
          aria-label={TITLE}
          className={`mt-4 whitespace-nowrap font-display font-bold tracking-[0.1em] text-ink transition-all duration-700 ${
            compact
              ? "text-3xl sm:text-4xl"
              : "text-[clamp(2.5rem,11vw,8rem)] leading-none"
          }`}
          style={{ textShadow: "0 0 32px rgba(238,243,255,0.25)" }}
        >
          {reduce
            ? TITLE
            : TITLE.split("").map((ch, i) => (
                <span
                  key={i}
                  aria-hidden="true"
                  className="title-letter"
                  style={{ animationDelay: `${0.15 + i * 0.07}s` }}
                >
                  {ch}
                </span>
              ))}
        </h1>

        {!compact && (
          <>
            <TextAnimate
              as="p"
              by="word"
              animation="blurInUp"
              once
              className="mx-auto mt-6 max-w-2xl text-balance text-xl text-ink-dim sm:text-2xl md:text-3xl"
            >
              Your package.json is haunted.
            </TextAnimate>
            <p className="mx-auto mt-4 max-w-2xl text-sm text-ink-mute sm:text-base">
              Nothing is installed. Every verdict rests on public registry and
              advisory data, and every mark on a tombstone encodes a real datum.
            </p>
          </>
        )}

        {/* Scan input: a wide glass card with an idle border beam and a pulsing
            primary button (Requirement 14.1, 14.3). */}
        <MagicCard
          gradientColor="#1b2336"
          gradientFrom="#39ff9e"
          gradientTo="#f0a35e"
          className="relative mx-auto mt-8 w-full max-w-2xl rounded-[var(--radius-card)] border border-sky-4/70 bg-sky-1/40 text-left backdrop-blur-md"
        >
          {!scanning && !reduce && (
            <BorderBeam
              size={120}
              duration={9}
              colorFrom="#39ff9e"
              colorTo="#f0a35e"
              className="rounded-[var(--radius-card)]"
            />
          )}
          <form
            className="space-y-3 p-5 sm:p-6"
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
          >
            <label htmlFor="scan-input" className="block text-sm font-medium text-ink-dim sm:text-base">
              Paste a package.json or a GitHub repository URL
            </label>
            {collapsed ? (
              // Single-line summary of the scanned input with an Edit affordance
              // so the compact header stays tidy (Requirement 14.1).
              <div className="flex items-center gap-3 rounded-md border border-sky-4 bg-sky-0/80 p-3">
                <code className="min-w-0 flex-1 truncate font-mono text-sm text-ink-dim" title={summary}>
                  {summary}
                </code>
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="shrink-0 rounded-[var(--radius-chip)] border border-sky-4 bg-sky-1/80 px-3 py-1 text-xs font-medium text-ink-dim transition-colors hover:border-ember/60 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green sm:text-sm"
                >
                  Edit
                </button>
              </div>
            ) : (
              <textarea
                id="scan-input"
                value={input}
                onChange={(e) => onInputChange(e.target.value)}
                rows={5}
                spellCheck={false}
                placeholder={'{\n  "dependencies": { "request": "^2.88.0" }\n}'}
                aria-describedby="scan-help"
                className="w-full resize-y rounded-md border border-sky-4 bg-sky-0/80 p-3 font-mono text-sm text-ink placeholder:text-ink-mute/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green sm:text-[15px]"
              />
            )}
            <div className="flex flex-wrap items-center gap-2">
              <ExampleChip label="Paste package.json" onClick={() => onExample(EXAMPLE_MANIFEST)} />
              <ExampleChip label="GitHub URL" onClick={() => onExample(EXAMPLE_REPO)} />
              <ExampleChip label="Try request" onClick={() => onExample('{ "dependencies": { "request": "^2.88.0" } }')} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p id="scan-help" className="text-xs text-ink-mute sm:text-sm">
                Facts come from npm, deps.dev, and OSV.dev.
              </p>
              <motion.button
                type="submit"
                disabled={scanning || input.trim() === ""}
                animate={
                  scanning || reduce
                    ? {}
                    : {
                        boxShadow: [
                          "0 0 0 0 rgba(57,255,158,0)",
                          "0 0 22px 2px rgba(57,255,158,0.35)",
                          "0 0 0 0 rgba(57,255,158,0)",
                        ],
                      }
                }
                transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }}
                className="inline-flex items-center gap-2 rounded-md bg-edge-alive px-6 py-2.5 text-sm font-semibold text-ink ring-1 ring-inset ring-risen-green/50 transition-colors hover:bg-edge-alive/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green disabled:cursor-not-allowed disabled:opacity-50 sm:text-base"
              >
                {scanning && (
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-risen-green/40 border-t-risen-green motion-reduce:animate-none"
                  />
                )}
                {scanning ? "Scanning…" : "Enter the graveyard"}
              </motion.button>
            </div>
            <p className="mt-1 text-xs text-ink-mute sm:text-sm">
              Or{" "}
              <Link
                href={featured ? featured.href : "/ritual/querystringify/0.0.4"}
                className="font-semibold text-risen-green underline underline-offset-2 hover:text-risen-green/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-risen-green"
              >
                watch a resurrection
              </Link>{" "}
              — a replay of a real run.
            </p>
            {featured ? <WatchResurrectionCard featured={featured} /> : null}
          </form>
        </MagicCard>
      </div>
    </section>
  );
}

/** A seal-stamped card previewing the featured resurrection with its true
 *  totals, matching the ritual Rise act and the crypt cards (Requirement
 *  15.13). Every figure is a committed value passed in from the server. */
function WatchResurrectionCard({ featured }: { featured: FeaturedResurrection }) {
  return (
    <Link
      href={featured.href}
      className="group mt-4 block rounded-xl border border-sky-4 bg-sky-2/60 p-4 transition-colors hover:border-risen-green/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-risen-green"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-sm font-semibold text-ink">
          {featured.name}
          <span className="text-ink-mute">@{featured.version}</span>
        </span>
        <span className="shrink-0 rounded-lg border-2 border-risen-green/60 bg-risen-green/10 px-2.5 py-0.5 font-display text-[11px] font-bold uppercase tracking-[0.2em] text-risen-green">
          {featured.status}
        </span>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        <Stat value={`${featured.functionsVerified}/${featured.functionsTotal}`} label="functions" />
        <Stat value={String(featured.inputsRun)} label="inputs run" />
        <Stat value={String(featured.advisoriesFixed)} label="advisories fixed" />
      </dl>
      <p className="mt-3 text-xs font-semibold text-risen-green group-hover:underline">
        ▶ Watch the ritual — a replay of a real run
      </p>
    </Link>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <dd className="font-mono text-lg font-bold text-ink">{value}</dd>
      <dt className="text-[10px] uppercase tracking-wider text-ink-mute">{label}</dt>
    </div>
  );
}

function ExampleChip({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-[var(--radius-chip)] border border-sky-4 bg-sky-1/80 px-3 py-1 text-xs font-medium text-ink-dim transition-colors hover:border-ember/60 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green sm:text-sm"
    >
      {label}
    </button>
  );
}
