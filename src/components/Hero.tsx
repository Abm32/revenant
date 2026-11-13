"use client";

// Hero — the landing scene (revenant-hardening Requirement 14.1).
//
// A night-graveyard atmosphere consistent with docs/banner.svg: a faint
// moonlight spotlight, drifting fog, and subtle embers, with the tagline
// "Your package.json is haunted." revealed by an animated text effect, and the
// scan input presented as a glowing, focused card with a primary action and
// example chips.
//
// Accessibility & performance:
//   - The atmosphere (spotlight, fog, particles) is aria-hidden; it only sets
//     the scene the data-bearing tombstones stand in (theme rule: it encodes
//     nothing, so it stays minimal and carries a text-free role).
//   - Particles/spotlight render only while the hero is on screen (an
//     IntersectionObserver unmounts them when scrolled away), so the rAF loop
//     pauses off screen (Requirement 14.9).
//   - prefers-reduced-motion: the spotlight CSS and the tagline fall back to a
//     static, fully-visible state (Requirement 14.7); particles still render
//     but Motion's reducedMotion policy keeps the page calm.
//   - The form is fully keyboard operable with visible focus and accessible
//     names (Requirement 14.8).

import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { Particles } from "@/components/ui/particles";
import { Spotlight } from "@/components/ui/spotlight-new";
import { TextAnimate } from "@/components/ui/text-animate";
import { MagicCard } from "@/components/ui/magic-card";

/** A worked example the "paste a package.json" chip drops into the textarea. */
const EXAMPLE_MANIFEST = `{
  "dependencies": {
    "request": "^2.88.0",
    "left-pad": "^1.3.0",
    "react": "^19.0.0"
  }
}`;

const EXAMPLE_REPO = "https://github.com/expressjs/express";

export interface HeroProps {
  input: string;
  onInputChange: (value: string) => void;
  onSubmit: () => void;
  onExample: (value: string) => void;
  scanning: boolean;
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

export function Hero({ input, onInputChange, onSubmit, onExample, scanning }: HeroProps) {
  const reduce = useReducedMotion();
  const [sceneRef, onScreen] = useOnScreen<HTMLElement>();

  return (
    <header
      ref={sceneRef}
      className="relative mb-10 overflow-hidden rounded-[var(--radius-card)] border border-sky-4/70 bg-gradient-to-b from-sky-0 via-sky-2 to-sky-3 px-6 py-12 shadow-[var(--shadow-stone)] sm:px-10 sm:py-16"
    >
      {/* Atmosphere — purely scene-setting, aria-hidden (Requirement 14.8). */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <Spotlight
          gradientFirst="radial-gradient(68.54% 68.72% at 55.02% 31.46%, hsla(222, 60%, 92%, .10) 0, hsla(222, 60%, 70%, .03) 50%, transparent 80%)"
          gradientSecond="radial-gradient(50% 50% at 50% 50%, hsla(222, 60%, 90%, .07) 0, transparent 80%)"
          gradientThird="radial-gradient(50% 50% at 50% 50%, hsla(28, 80%, 65%, .05) 0, transparent 80%)"
        />
        {/* Drifting moonlit haze near the ground. */}
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-sky-0/80 to-transparent" />
        {onScreen && (
          <Particles
            className="absolute inset-0"
            quantity={reduce ? 24 : 90}
            color="#f0a35e"
            ease={70}
            size={0.5}
            vy={-0.06}
          />
        )}
        {/* Faint ground line and mound, matching the banner. */}
        <svg
          className="absolute inset-x-0 bottom-0 h-24 w-full"
          viewBox="0 0 1280 96"
          preserveAspectRatio="none"
        >
          <path d="M0,40 Q 320,20 640,36 T 1280,34 L1280,96 L0,96 Z" fill="#070a12" opacity="0.8" />
        </svg>
      </div>

      <div className="relative mx-auto max-w-3xl text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.35em] text-ember/80">
          Kiroween · Resurrection
        </p>
        <h1 className="mt-4 font-display text-5xl font-bold tracking-[0.15em] text-ink sm:text-6xl">
          REVENANT
        </h1>
        {/* Animated tagline reveal. TextAnimate keeps the full phrase available
            to assistive tech (its sr-only span) and renders static under
            reduced motion via the global MotionConfig. */}
        <TextAnimate
          as="p"
          by="word"
          animation="blurInUp"
          once
          className="mt-5 text-balance text-xl text-ink-dim sm:text-2xl"
        >
          Your package.json is haunted.
        </TextAnimate>
        <p className="mx-auto mt-3 max-w-xl text-sm text-ink-mute">
          Nothing is installed. Every verdict rests on public registry and
          advisory data, and every mark on a tombstone encodes a real datum.
        </p>

        {/* Scan input: a glowing, focused card (Requirement 14.1). */}
        <MagicCard
          gradientColor="#1b2336"
          gradientFrom="#39ff9e"
          gradientTo="#f0a35e"
          className="mx-auto mt-8 w-full rounded-[var(--radius-card)] border border-sky-4/70 text-left"
        >
          <form
            className="space-y-3 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
          >
            <label htmlFor="scan-input" className="block text-sm font-medium text-ink-dim">
              Paste a package.json or a GitHub repository URL
            </label>
            <textarea
              id="scan-input"
              value={input}
              onChange={(e) => onInputChange(e.target.value)}
              rows={5}
              spellCheck={false}
              placeholder={'{\n  "dependencies": { "request": "^2.88.0" }\n}'}
              aria-describedby="scan-help"
              className="w-full resize-y rounded-md border border-sky-4 bg-sky-0/80 p-3 font-mono text-sm text-ink placeholder:text-ink-mute/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green"
            />
            <div className="flex flex-wrap items-center gap-2">
              <ExampleChip label="Paste package.json" onClick={() => onExample(EXAMPLE_MANIFEST)} />
              <ExampleChip label="GitHub URL" onClick={() => onExample(EXAMPLE_REPO)} />
              <ExampleChip label="Try request" onClick={() => onExample('{ "dependencies": { "request": "^2.88.0" } }')} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <p id="scan-help" className="text-xs text-ink-mute">
                Facts come from npm, deps.dev, and OSV.dev.
              </p>
              <button
                type="submit"
                disabled={scanning || input.trim() === ""}
                className="rounded-md bg-edge-alive px-5 py-2 text-sm font-semibold text-ink ring-1 ring-inset ring-risen-green/50 transition-colors hover:bg-edge-alive/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green disabled:cursor-not-allowed disabled:opacity-50"
              >
                {scanning ? "Scanning…" : "Enter the graveyard"}
              </button>
            </div>
          </form>
        </MagicCard>
      </div>
    </header>
  );
}

function ExampleChip({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-[var(--radius-chip)] border border-sky-4 bg-sky-1/80 px-3 py-1 text-xs font-medium text-ink-dim transition-colors hover:border-ember/60 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green"
    >
      {label}
    </button>
  );
}
