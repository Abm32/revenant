"use client";

// The ritual: a staged, viewport-height replay of one real resurrection
// (revenant-hardening Requirement 15.7-15.10). Driven ONLY by the ritual log
// (as a pure `Replay` model) plus the committed facts/diff the page reads at
// build time; it never runs a resurrection and never invents a value. Every
// figure, input, output, and line of code on screen comes from a log event,
// record.json, or a committed crypt file.
//
// One act fills the stage at a time (no long scroll while playing). Acts
// cross-fade with a short title card. A persistent top rail names the five
// acts and labels the run as a replay; a fixed bottom transport bar offers
// play/pause, step, speed 1x/2x/4x, restart, and skip, with visible keyboard
// shortcuts (space, ← →). "Skip animation — show everything" renders the full
// static document. Under prefers-reduced-motion nothing auto-plays and every
// act renders as a static, fully-visible document (Requirement 15.9). Motion
// is transform/opacity only (Requirement 15; globals.css backstops it).

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  ACT_ORDER,
  formatDuration,
  trialInputsByFunction,
  type ActId,
  type Replay,
  type ReplayAct,
} from "@/lib/ritual-replay";
import {
  actFirstContentMs,
  beatAt,
  buildSchedule,
  scaleSchedule,
  type Beat,
  type PacingSchedule,
} from "@/lib/ritual-pacing";
import { selectDiffFiles, type DiffSelection } from "@/lib/ritual-entry";
import { NightScene } from "@/components/NightScene";
import type { RitualEventOf } from "@/lib/ritual";
import type { DiffRow } from "@/lib/diff-lines";
import { npmPackageUrl } from "@/lib/presentation";
import { sideEffectText } from "@/lib/trial/side-effects";
import type { SideEffect } from "@/lib/trial/types";

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-risen-green rounded";

/** Extra facts the page read from committed files (never invented). */
export interface RitualFacts {
  license: string | null;
  recordedAt: string | null;
  publishedAs: string | null;
}

/** One source file's precomputed corpse-vs-risen diff (Requirement 15.11),
 *  with which side(s) it exists on so the Modernize act can feature the entry
 *  file and label a one-sided file rather than present it as the main diff. */
export interface RitualSourceFile {
  file: string;
  rows: DiffRow[];
  stat: { added: number; removed: number };
  inCorpse: boolean;
  inRisen: boolean;
}

// --- "no replay available" panel (Requirement 15.5, 15.7) ------------------

export function NoReplay({
  name,
  version,
  hasRecord,
}: {
  name: string;
  version: string;
  hasRecord: boolean;
}) {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-3xl flex-col items-center gap-6 px-4 py-24 text-center sm:px-8">
      <span aria-hidden="true" className="text-5xl text-ink-mute">
        ⚰
      </span>
      <h1 className="font-display text-3xl font-bold">No replay available</h1>
      <p className="max-w-prose text-ink-dim">
        There is no recorded ritual for{" "}
        <span className="font-mono text-ink">
          {name}@{version}
        </span>
        . A ritual is written only when the resurrection worker runs locally
        with Kiro CLI; the deployed site replays runs it already holds.
      </p>
      {hasRecord ? (
        <Link
          href={`/trial/${encodeURIComponent(name)}/${encodeURIComponent(version)}`}
          className={`inline-flex items-center gap-2 rounded-lg border border-edge-alive/60 bg-sky-3 px-4 py-2 text-sm font-semibold text-ink ${FOCUS}`}
        >
          Read the trial report
        </Link>
      ) : null}
      <Link href="/crypt" className={`text-sm text-ink-mute underline ${FOCUS}`}>
        Back to the crypt
      </Link>
    </main>
  );
}

// --- outcome / value rendering ---------------------------------------------

/** The outcome shape as it appears in a ritual log: the zod schema keeps it
 *  permissive (`{ kind: string }` plus passthrough), so this reads the common
 *  fields defensively rather than assuming the full `Outcome` union. */
type LooseOutcome = { kind: string; [k: string]: unknown } | null;

function outcomeText(o: LooseOutcome): string {
  if (o === null || o === undefined) return "—";
  const se = sideEffectText(o.sideEffects as SideEffect[] | undefined);
  const suffix = se ? `; ${se}` : "";
  switch (o.kind) {
    case "return":
      return `${JSON.stringify(o.value)}${suffix}`;
    case "throw":
      return `throws ${String(o.errorClass)}: ${String(o.message)}${suffix}`;
    case "timeout":
      return "timed out";
    case "crash":
      return `crashed: ${String(o.message)}`;
    default:
      return o.kind;
  }
}

/** Two log outcomes equal iff their JSON is identical. Pure; used to decide
 *  whether the risen result matched the upstream fix on an attack. */
function outcomeEquals(a: LooseOutcome, b: LooseOutcome): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Render an argument list as a readable call: `fn(arg0, arg1)`. */
function callText(fn: string, input: unknown[]): string {
  return `${fn}(${input.map((a) => JSON.stringify(a)).join(", ")})`;
}

/** The first sentence of a (possibly long) reason, for a compact notice. */
function firstSentence(text: string): string {
  const m = text.match(/^(.*?[.!?])(\s|$)/s);
  return (m?.[1] ?? text).trim();
}

// --- the replay ------------------------------------------------------------

export function Ritual({
  replay,
  corpseName,
  corpseVersion,
  trialReportHref,
  facts,
  sourceFiles,
  corpseEntry,
  risenEntry,
}: {
  replay: Replay;
  corpseName: string;
  corpseVersion: string;
  trialReportHref: string;
  facts: RitualFacts;
  sourceFiles: RitualSourceFile[];
  corpseEntry: string;
  risenEntry: string;
}) {
  const reduce = useReducedMotion();
  const [showEverything, setShowEverything] = useState<boolean>(false);
  const staticMode = reduce === true || showEverything;

  // Choose the entry diff to feature and the secondary diffs (Requirement
  // 15.11); pure, so it is safe to compute in the client from the data the
  // server passed. The featured diff is the package entry (index.js resolved
  // from `main`), never the necromancer's test.js.
  const diff = useMemo(
    () =>
      selectDiffFiles(
        sourceFiles.map((f) => ({
          file: f.file,
          stat: f.stat,
          inCorpse: f.inCorpse,
          inRisen: f.inRisen,
        })),
        { main: corpseEntry },
        { main: risenEntry },
      ),
    [sourceFiles, corpseEntry, risenEntry],
  );
  const sourceByName = useMemo(
    () => new Map(sourceFiles.map((f) => [f.file, f])),
    [sourceFiles],
  );

  return (
    <main className="bg-sky-1 text-ink">
      {staticMode ? (
        <StaticDocument
          replay={replay}
          corpseName={corpseName}
          corpseVersion={corpseVersion}
          trialReportHref={trialReportHref}
          facts={facts}
          diff={diff}
          sourceByName={sourceByName}
          showEverything={showEverything}
          onPlay={() => setShowEverything(false)}
        />
      ) : (
        <AnimatedReplay
          replay={replay}
          corpseName={corpseName}
          corpseVersion={corpseVersion}
          trialReportHref={trialReportHref}
          facts={facts}
          diff={diff}
          sourceByName={sourceByName}
          onShowEverything={() => setShowEverything(true)}
        />
      )}
    </main>
  );
}

/** The one-line provenance label shown on the top rail and the static
 *  document. Only facts present in the log/record appear. */
function provenanceLabel(replay: Replay, facts: RitualFacts): string {
  const parts = ["Replay of a real run"];
  if (replay.seed !== null) parts.push(`seed ${replay.seed}`);
  if (replay.kiroCliVersion) parts.push(replay.kiroCliVersion);
  if (facts.recordedAt) parts.push(`recorded ${formatDate(facts.recordedAt)}`);
  parts.push(`real duration ${formatDuration(replay.totalMs)}`);
  return parts.join(" · ");
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

// --- animated, staged replay -----------------------------------------------

/** The number of changed diff rows in the featured entry file, so the pacing
 *  schedule can let the Modernize lines light in sequence. Pure. */
function changedRowCount(rows: DiffRow[] | undefined): number {
  if (!rows) return 0;
  return rows.filter((r) => r.kind !== "ctx").length;
}

function AnimatedReplay({
  replay,
  corpseName,
  corpseVersion,
  trialReportHref,
  facts,
  diff,
  sourceByName,
  onShowEverything,
}: {
  replay: Replay;
  corpseName: string;
  corpseVersion: string;
  trialReportHref: string;
  facts: RitualFacts;
  diff: DiffSelection;
  sourceByName: Map<string, RitualSourceFile>;
  onShowEverything: () => void;
}) {
  // The content-paced schedule at 1x (Requirement 15.10): act lengths follow
  // CONTENT (function cards, sampled inputs, attacks), not the real run's wall
  // clock, so the Trial centrepiece is never crushed into a flash. The real
  // duration of each act is still shown as text inside the act.
  const primaryRows = diff.primary ? sourceByName.get(diff.primary.file)?.rows : undefined;
  const schedule = useMemo(
    () => buildSchedule(replay, changedRowCount(primaryRows)),
    [replay, primaryRows],
  );

  // The whole clock is elapsed milliseconds at 1x. Speed is applied by scaling
  // the schedule, so one monotonic clock drives everything and stepping is just
  // moving the clock to a beat boundary.
  const [elapsed, setElapsed] = useState(0); // ms at 1x
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const raf = useRef<number | null>(null);
  const last = useRef<number | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const scaled = useMemo(() => scaleSchedule(schedule, speed), [schedule, speed]);
  // `beatAt` reads the 1x schedule with the 1x elapsed clock.
  const { beat, beatIndex, within } = beatAt(schedule, elapsed);
  const atEnd = elapsed >= schedule.totalMs;
  const actIndex = ACT_ORDER.indexOf(beat.act);

  // Jump to the FIRST CONTENT beat of an act (skipping its title card) so a
  // rail click or Step/Back while paused shows that act's content immediately,
  // fully visible, never stuck behind the title overlay (defect 2).
  const goToAct = useCallback(
    (i: number) => {
      const idx = Math.max(0, Math.min(i, ACT_ORDER.length - 1));
      setElapsed(actFirstContentMs(schedule, ACT_ORDER[idx]!));
      last.current = null;
    },
    [schedule],
  );

  // Step exactly one beat forward/back (one input, one attack, one function
  // card), landing on the beat's start (defect 2).
  const stepBeat = useCallback(
    (dir: 1 | -1) => {
      const target = Math.max(0, Math.min(beatIndex + dir, schedule.beats.length - 1));
      setElapsed(schedule.beats[target]!.startMs);
      last.current = null;
    },
    [beatIndex, schedule],
  );

  const restart = useCallback(() => {
    setElapsed(0);
    setPlaying(true);
    last.current = null;
  }, []);

  // Drive the clock with requestAnimationFrame. Advance the 1x elapsed clock by
  // the real frame delta times the speed; stop at the end (do not loop — the
  // Rise act holds, defect 1).
  useEffect(() => {
    if (!playing) {
      last.current = null;
      return;
    }
    const tick = (now: number) => {
      if (last.current === null) last.current = now;
      const dt = (now - last.current) * speed;
      last.current = now;
      setElapsed((e) => {
        const next = e + dt;
        if (next >= schedule.totalMs) {
          setPlaying(false);
          return schedule.totalMs;
        }
        return next;
      });
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
    };
  }, [playing, speed, schedule.totalMs]);

  // Keyboard: space play/pause, arrows step one beat, r restart.
  const onKey = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((v) => !v);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepBeat(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepBeat(-1);
      } else if (e.key.toLowerCase() === "r") {
        restart();
      }
    },
    [stepBeat, restart],
  );

  const act = replay.acts[actIndex]!;
  // The title card shows ONLY on a title beat while playing; a paused jump
  // lands on a content beat, so the overlay is absent then (defect 2).
  const showTitle = playing && beat.kind === "title";

  return (
    <div
      ref={stageRef}
      tabIndex={0}
      onKeyDown={onKey}
      aria-label={`Ritual replay of ${corpseName}@${corpseVersion}`}
      data-testid="ritual-stage"
      data-current-act={act.id}
      className={`relative flex min-h-screen flex-col outline-none ${FOCUS}`}
    >
      <TopRail
        replay={replay}
        facts={facts}
        schedule={schedule}
        corpseName={corpseName}
        corpseVersion={corpseVersion}
        current={actIndex}
        elapsed={elapsed}
        onSelect={goToAct}
      />

      {/* The stage: one act fills the space between the rails, lit per act and
          set against the shared night scene. */}
      <div className="relative flex-1 overflow-hidden">
        <ActStage
          key={act.id}
          act={act}
          actIndex={actIndex}
          beat={beat}
          within={within}
          showTitle={showTitle}
          replay={replay}
          facts={facts}
          diff={diff}
          sourceByName={sourceByName}
          trialReportHref={trialReportHref}
        />
      </div>

      <Transport
        playing={playing}
        speed={speed}
        atEnd={atEnd}
        onPlayPause={() => setPlaying((v) => !v)}
        onStepBack={() => stepBeat(-1)}
        onStep={() => stepBeat(1)}
        onSpeed={setSpeed}
        onRestart={restart}
        onShowEverything={onShowEverything}
      />
      {/* Scale is applied through the schedule; referenced so the memo is not
          dropped by a future refactor. */}
      <span className="sr-only">{`paced for readability — ${Math.round(scaled.totalMs / 1000)}s at ${speed}x`}</span>
    </div>
  );
}

// --- top rail (persistent) -------------------------------------------------

function TopRail({
  replay,
  facts,
  schedule,
  corpseName,
  corpseVersion,
  current,
  elapsed,
  onSelect,
}: {
  replay: Replay;
  facts: RitualFacts;
  schedule: PacingSchedule;
  corpseName: string;
  corpseVersion: string;
  current: number;
  elapsed: number;
  onSelect: (i: number) => void;
}) {
  // Per-act fill comes from the content schedule, not real time: how far the
  // 1x elapsed clock has moved through each act's own window.
  const actWindow = (act: ActId) => {
    const beats = schedule.beats.filter((b) => b.act === act);
    const start = beats[0]!.startMs;
    const end = beats[beats.length - 1]!.startMs + beats[beats.length - 1]!.durationMs;
    return { start, end };
  };
  return (
    <div className="sticky top-[49px] z-30 border-b border-sky-4/60 bg-sky-1/85 backdrop-blur-md">
      <div className="mx-auto max-w-6xl px-4 py-3 sm:px-8">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 className="font-display text-base font-bold sm:text-lg">
            The ritual:{" "}
            <span className="font-mono text-risen-green">
              {corpseName}@{corpseVersion}
            </span>
          </h1>
          <p className="text-[11px] text-ink-mute sm:text-xs">{provenanceLabel(replay, facts)}</p>
        </div>
        {/* Say once that the pacing is for readability, not real time
            (Requirement 15.10, defect 1). */}
        <p className="mt-0.5 text-[11px] text-ink-mute sm:text-xs">
          Paced for readability, not real time — each act below shows its real
          duration.
        </p>
        <ol className="mt-2 flex gap-1.5" aria-label="Acts">
          {replay.acts.map((a, i) => {
            const state = i < current ? "done" : i === current ? "current" : "todo";
            const { start, end } = actWindow(a.id);
            const fill =
              state === "done"
                ? 1
                : state === "current"
                  ? Math.max(0, Math.min(1, (elapsed - start) / Math.max(1, end - start)))
                  : 0;
            return (
              <li key={a.id} className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onSelect(i)}
                  aria-current={state === "current" ? "step" : undefined}
                  title={`Act ${i + 1} — ${a.label} · real duration ${formatDuration(a.durationMs)}`}
                  className={`w-full rounded-md border px-2 py-1 text-left transition-colors ${FOCUS} ${
                    state === "current"
                      ? "border-risen-green/70 bg-sky-3"
                      : state === "done"
                        ? "border-edge-alive/50 bg-sky-3/60"
                        : "border-sky-4 bg-sky-2/40"
                  }`}
                >
                  <span className="flex items-baseline justify-between gap-1">
                    <span className="truncate text-[11px] font-semibold text-ink sm:text-xs">
                      {toRoman(i + 1)}. {a.label}
                    </span>
                    <span className="hidden shrink-0 text-[10px] text-ink-mute sm:inline">
                      {formatDuration(a.durationMs)}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="mt-1 block h-1 overflow-hidden rounded-full bg-sky-4"
                  >
                    <span
                      className="block h-full origin-left rounded-full bg-risen-green"
                      style={{ transform: `scaleX(${fill})` }}
                    />
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

function toRoman(n: number): string {
  return ["I", "II", "III", "IV", "V"][n - 1] ?? String(n);
}

// --- transport (fixed bottom bar) ------------------------------------------

function Transport({
  playing,
  speed,
  atEnd,
  onPlayPause,
  onStepBack,
  onStep,
  onSpeed,
  onRestart,
  onShowEverything,
}: {
  playing: boolean;
  speed: 1 | 2 | 4;
  atEnd: boolean;
  onPlayPause: () => void;
  onStepBack: () => void;
  onStep: () => void;
  onSpeed: (s: 1 | 2 | 4) => void;
  onRestart: () => void;
  onShowEverything: () => void;
}) {
  const btn = `rounded-lg border border-sky-4 bg-sky-3 px-3 py-1.5 text-sm font-semibold transition-colors hover:bg-sky-4 ${FOCUS}`;
  return (
    <div className="sticky bottom-0 z-30 border-t border-sky-4/60 bg-sky-1/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-3 sm:px-8">
        <button type="button" onClick={onPlayPause} className={btn} aria-label={playing ? "Pause" : "Play"}>
          {playing ? "⏸ Pause" : atEnd ? "↻ Replay" : "▶ Play"}
        </button>
        <button type="button" onClick={onStepBack} className={btn} aria-label="Previous act">
          ⏮ Back
        </button>
        <button type="button" onClick={onStep} className={btn} aria-label="Next act">
          Step ⏭
        </button>
        <button type="button" onClick={onRestart} className={btn} aria-label="Restart">
          ↺ Restart
        </button>
        <span className="ml-1 inline-flex items-center gap-1 text-xs text-ink-mute">
          Speed
          {([1, 2, 4] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onSpeed(s)}
              aria-pressed={speed === s}
              className={`rounded px-2 py-1 font-semibold ${FOCUS} ${
                speed === s ? "bg-risen-green/20 text-risen-green" : "text-ink-dim hover:text-ink"
              }`}
            >
              {s}x
            </button>
          ))}
        </span>
        <span className="ml-auto hidden items-center gap-2 text-[11px] text-ink-mute md:inline-flex">
          <Kbd>Space</Kbd> play/pause
          <Kbd>←</Kbd>
          <Kbd>→</Kbd> step
          <Kbd>R</Kbd> restart
        </span>
        <button
          type="button"
          onClick={onShowEverything}
          className={`rounded-lg border border-ember/50 bg-sky-3 px-3 py-1.5 text-sm font-semibold text-ember ${FOCUS}`}
        >
          Skip — show everything
        </button>
      </div>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded border border-sky-4 bg-sky-2 px-1.5 py-0.5 font-mono text-[10px] text-ink-dim">
      {children}
    </kbd>
  );
}

// --- the stage: one act at a time ------------------------------------------

/** Per-act lighting over the shared night scene (defect 4): a tinted radial
 *  wash plus an edge glow colour. Cold blue for Exhume/Autopsy, amber workshop
 *  light for Modernize, neutral→red handled inside Trial, green spectral light
 *  for Rise. aria-hidden; it encodes the act, which the heading already names. */
const ACT_LIGHT: Record<ActId, { wash: string; label: string }> = {
  exhume: {
    wash: "radial-gradient(60% 50% at 50% 30%, rgba(80,130,200,0.14), transparent 70%)",
    label: "cold blue",
  },
  autopsy: {
    wash: "radial-gradient(60% 50% at 50% 30%, rgba(80,130,200,0.14), transparent 70%)",
    label: "cold blue",
  },
  modernize: {
    wash: "radial-gradient(60% 55% at 50% 35%, rgba(240,163,94,0.16), transparent 70%)",
    label: "amber workshop light",
  },
  trial: {
    wash: "radial-gradient(60% 55% at 50% 35%, rgba(150,160,180,0.10), transparent 70%)",
    label: "neutral",
  },
  rise: {
    wash: "radial-gradient(60% 55% at 50% 40%, rgba(57,255,158,0.16), transparent 70%)",
    label: "green spectral light",
  },
};

/** A full-viewport act set against the night scene, lit per act. The title
 *  card is a brief auto-play transition only and always dismisses itself. */
function ActStage({
  act,
  actIndex,
  beat,
  within,
  showTitle,
  replay,
  facts,
  diff,
  sourceByName,
  trialReportHref,
}: {
  act: ReplayAct;
  actIndex: number;
  beat: Beat;
  within: number;
  showTitle: boolean;
  replay: Replay;
  facts: RitualFacts;
  diff: DiffSelection;
  sourceByName: Map<string, RitualSourceFile>;
  trialReportHref: string;
}) {
  const light = ACT_LIGHT[act.id];
  // The attack phase of the Trial turns the light RED (defect 4).
  const redLight =
    act.id === "trial" && (beat.kind === "trial-attack-large" || beat.kind === "trial-attack-rest");
  const wash = redLight
    ? "radial-gradient(60% 55% at 50% 40%, rgba(180,60,60,0.22), transparent 70%)"
    : light.wash;

  return (
    <motion.section
      aria-label={`Act ${toRoman(actIndex + 1)} — ${act.label}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className="relative min-h-[calc(100vh-9rem)]"
    >
      {/* Shared night atmosphere behind the stage, dimmed low. */}
      <NightScene intensity={0.35} />
      {/* Per-act lighting wash. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-[5]" style={{ background: wash }} />

      <div className="relative mx-auto flex min-h-[calc(100vh-9rem)] max-w-6xl flex-col px-4 py-6 sm:px-8">
        <TitleCard index={actIndex} label={act.label} show={showTitle} within={within} />
        <div className="flex-1">
          {act.id === "exhume" && <ExhumeAct act={act} facts={facts} within={beat.kind === "exhume" ? within : 1} />}
          {act.id === "autopsy" && <AutopsyAct act={act} beat={beat} within={within} />}
          {act.id === "modernize" && (
            <ModernizeAct act={act} diff={diff} sourceByName={sourceByName} within={beat.kind === "modernize" ? within : 1} />
          )}
          {act.id === "trial" && <TrialAct act={act} beat={beat} within={within} replay={replay} />}
          {act.id === "rise" && (
            <RiseAct act={act} replay={replay} facts={facts} trialReportHref={trialReportHref} />
          )}
        </div>
      </div>
    </motion.section>
  );
}

function TitleCard({
  index,
  label,
  show,
  within,
}: {
  index: number;
  label: string;
  show: boolean;
  within: number;
}) {
  // Only visible during the title BEAT while auto-playing; it fades itself out
  // across the beat and is gone once the beat ends (defect 2). A paused jump
  // never lands on a title beat, so `show` is false and the overlay is absent.
  if (!show) return null;
  const opacity = Math.max(0, 1 - within);
  return (
    <div
      aria-hidden="true"
      data-testid="title-card"
      style={{ opacity }}
      className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center bg-sky-1/80 backdrop-blur-sm"
    >
      <p className="font-mono text-sm uppercase tracking-[0.4em] text-ember">
        Act {toRoman(index + 1)}
      </p>
      <p className="mt-2 font-display text-5xl font-bold text-ink sm:text-7xl">{label}</p>
    </div>
  );
}

/** A heading for an act with its real duration, used inside each stage. */
function ActHeading({
  index,
  label,
  durationMs,
  note,
}: {
  index: number;
  label: string;
  durationMs: number | null;
  note?: string;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h2 className="font-display text-2xl font-bold text-ink sm:text-3xl">
        <span className="text-ember">{toRoman(index + 1)}.</span> {label}
      </h2>
      <span className="font-mono text-xs text-ink-mute">
        real duration {formatDuration(durationMs)}
        {note ? ` · ${note}` : ""}
      </span>
    </div>
  );
}

// --- Act I: Exhume ---------------------------------------------------------

function ExhumeAct({
  act,
  facts,
  within,
}: {
  act: ReplayAct;
  facts: RitualFacts;
  within: number;
}) {
  // The coffin rises from the soil as the act plays (transform/opacity only).
  const rise = Math.min(1, within / 0.6);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr] lg:items-center">
      <div>
        <ActHeading index={0} label="Exhume" durationMs={act.durationMs} />
        <p className="max-w-prose text-ink-dim">
          The corpse was pulled from the npm registry, its tarball verified and
          extracted into a scratch directory. Only facts recorded for this run
          are engraved below.
        </p>
      </div>

      {/* The grave scene: a coffin rising from the soil, engraved with the
          real facts. aria-hidden decoration; the facts are the text layer. */}
      <div className="relative mx-auto h-72 w-full max-w-md">
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-28 rounded-b-xl bg-gradient-to-b from-stone-plinth to-sky-0" />
        <div
          className="absolute inset-x-6 bottom-10 rounded-lg border-2 border-ember/40 bg-stone-face/90 p-4 shadow-stone"
          style={{ transform: `translateY(${(1 - rise) * 60}px)`, opacity: 0.4 + rise * 0.6 }}
        >
          <dl className="space-y-1.5 text-sm">
            <FactRow term="license" value={facts.license} />
            <FactRow term="exhumed" value={formatDuration(act.durationMs)} />
            <FactRow
              term="integrity"
              value={act.outcome === "ok" ? "tarball extracted — stage ok" : null}
            />
            {facts.recordedAt ? <FactRow term="recorded" value={formatDate(facts.recordedAt)} /> : null}
          </dl>
        </div>
      </div>
    </div>
  );
}

/** One engraved fact; omitted entirely when the value is absent (never a blank
 *  or an invented placeholder). */
function FactRow({ term, value }: { term: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="font-mono text-[11px] uppercase tracking-wider text-ink-mute">{term}</dt>
      <dd className="font-mono text-ink">{value}</dd>
    </div>
  );
}

// --- Act II: Autopsy -------------------------------------------------------

function AutopsyAct({ act, beat, within }: { act: ReplayAct; beat: Beat; within: number }) {
  const surface = act.events.find((e) => e.type === "coroner-surface") as
    | RitualEventOf<"coroner-surface">
    | undefined;
  const corrections = act.events.filter((e) => e.type === "reconciliation") as RitualEventOf<"reconciliation">[];
  const correctedNames = new Set(corrections.flatMap((r) => r.corrected.map((c) => c.name)));
  const fns = surface?.functions ?? [];

  // Reveal one function card per `autopsy-function` beat; once the probe beat
  // is reached, every card is shown and the probe stamp is lit (defect 1:
  // pacing is per content, not per real time). A paused jump to this act lands
  // on the first function beat, so at least one card is visible immediately.
  let reveal: number;
  let probeShown: boolean;
  if (beat.kind === "autopsy-function") {
    reveal = Math.min(fns.length, beat.index + 1);
    probeShown = false;
  } else if (beat.kind === "autopsy-probe") {
    reveal = fns.length;
    probeShown = within > 0.15;
  } else {
    // Title beat or anything else: show the first card so content is visible.
    reveal = Math.max(1, Math.min(fns.length, 1));
    probeShown = false;
  }

  return (
    <div>
      <ActHeading index={1} label="Autopsy" durationMs={act.durationMs} />
      <p className="mb-4 max-w-prose text-ink-dim">
        The coroner agent reverse-wrote the corpse&rsquo;s public surface, then a
        ground-truth probe loaded the corpse in a child process to correct it.
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Examination cards appear one function at a time. */}
        <ul className="space-y-3" data-testid="autopsy-functions">
          {fns.map((fn, i) => {
            const shown = i < reveal;
            const corrected = correctedNames.has(fn.name);
            return (
              <li
                key={fn.name}
                data-testid="autopsy-function-card"
                style={{
                  transform: shown ? "translateY(0)" : "translateY(8px)",
                  opacity: shown ? 1 : 0.15,
                  transition: "opacity .4s ease, transform .4s ease",
                }}
                className="rounded-xl border border-sky-4 bg-sky-2/60 p-4"
              >
                <p className="font-mono text-base font-semibold text-ink">{fn.name}</p>
                <ul className="mt-2 space-y-1 text-sm">
                  {fn.params.length === 0 ? (
                    <li className="text-ink-mute">no parameters</li>
                  ) : (
                    fn.params.map((p, j) => (
                      <li key={j} className="font-mono text-ink-dim">
                        <span className="text-ink-mute">param {j}:</span> {paramSpec(p)}
                      </li>
                    ))
                  )}
                </ul>
                <p className="mt-2 text-xs">
                  {corrected ? (
                    <span className="text-ember">corrected by the ground-truth probe</span>
                  ) : (
                    <span className="text-risen-green">matched ground truth, no corrections</span>
                  )}
                </p>
              </li>
            );
          })}
        </ul>

        {/* The ground-truth probe stamp. */}
        <div
          className="rounded-xl border border-sky-4 bg-sky-1/50 p-4"
          style={{ opacity: probeShown ? 1 : 0.2, transition: "opacity .4s ease" }}
        >
          <p className="font-mono text-xs uppercase tracking-wider text-ink-mute">
            ground-truth probe
          </p>
          {corrections.length > 0 ? (
            <ul className="mt-2 space-y-2 text-sm">
              {corrections.map((r, i) => (
                <li key={i} className="text-ember">
                  <span className="font-semibold">Reconciliation round {r.round}:</span>{" "}
                  {r.corrected.map((c) => (
                    <span key={c.name} className="font-mono">
                      <span className="text-edge-dead line-through">{c.kind}</span> {c.name}{" "}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-risen-green">
              The coroner surface matched ground truth with no corrections.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Render a coroner param spec defensively (its shape is `unknown` in the log
 *  schema). Shows a declared name/type when present, else the raw JSON. */
function paramSpec(p: unknown): string {
  if (p && typeof p === "object") {
    const o = p as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name : null;
    const type = typeof o.type === "string" ? o.type : null;
    const optional = o.optional === true ? "?" : "";
    if (name || type) return `${name ?? "arg"}${optional}${type ? `: ${type}` : ""}`;
  }
  return JSON.stringify(p);
}

// --- Act III: Modernize ----------------------------------------------------

function ModernizeAct({
  act,
  diff,
  sourceByName,
  within,
}: {
  act: ReplayAct;
  diff: DiffSelection;
  sourceByName: Map<string, RitualSourceFile>;
  within: number;
}) {
  const rounds = act.events.filter((e) => e.type === "necromancer-round") as RitualEventOf<"necromancer-round">[];
  const exorcisms = act.events.filter((e) => e.type === "exorcism") as RitualEventOf<"exorcism">[];

  // The featured diff is the package ENTRY (corpse index.js vs risen index.js),
  // resolved from `main` — never the necromancer's test.js (defect 3).
  const primary = diff.primary;
  const primaryFile = primary ? sourceByName.get(primary.file) : undefined;
  const changedRowIndexes = primaryFile
    ? primaryFile.rows.map((r, i) => (r.kind !== "ctx" ? i : -1)).filter((i) => i >= 0)
    : [];
  const lit = Math.ceil(changedRowIndexes.length * clamp01(within));
  const litSet = new Set(changedRowIndexes.slice(0, lit));

  return (
    <div>
      <ActHeading index={2} label="Modernize" durationMs={act.durationMs} note="replay paced for readability" />
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <div className="min-w-0">
          {primaryFile ? (
            <DiffView file={primaryFile} title={`corpse ${primary!.file} → risen ${primary!.file}`} litSet={litSet} />
          ) : (
            <p className="rounded-xl border border-sky-4 bg-sky-2/60 p-4 text-sm text-ink-mute">
              No corpse source was committed for this record (the license gate
              did not permit it), so no diff can be shown.
            </p>
          )}

          {/* Other changed files below, collapsed. A file that exists only on
              one side (the necromancer's test.js) is labelled, never presented
              as the main diff (defect 3). */}
          {diff.secondary.length > 0 ? (
            <div className="mt-3 space-y-2">
              {diff.secondary.map((f) => {
                const file = sourceByName.get(f.file);
                if (!file) return null;
                const originLabel =
                  f.origin === "added-by-necromancer"
                    ? "added by the necromancer"
                    : f.origin === "removed"
                      ? "removed"
                      : "secondary diff";
                return (
                  <details key={f.file} className="rounded-xl border border-sky-4 bg-sky-2/40">
                    <summary className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs ${FOCUS}`}>
                      <span className="font-mono text-ink-dim">{f.file}</span>
                      <span className="rounded bg-sky-4 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink-mute">
                        {originLabel}
                      </span>
                    </summary>
                    <div className="border-t border-sky-4">
                      <DiffView file={file} title={`corpse ${f.file} → risen ${f.file}`} litSet={new Set(file.rows.map((_, i) => i))} />
                    </div>
                  </details>
                );
              })}
            </div>
          ) : null}
        </div>
        <div className="space-y-4">
          <div className="rounded-xl border border-sky-4 bg-sky-2/60 p-4">
            <p className="font-mono text-xs uppercase tracking-wider text-ink-mute">
              necromancer rounds
            </p>
            <ol className="mt-2 space-y-1 text-sm">
              {rounds.length > 0 ? (
                rounds.map((r, i) => (
                  <li key={i} className="font-mono text-ink-dim">
                    round {r.round}: {r.kind}
                  </li>
                ))
              ) : (
                <li className="text-ink-mute">No necromancer round was recorded.</li>
              )}
            </ol>
          </div>

          {exorcisms.map((ex, i) => (
            <ExorcismNotice key={i} ex={ex} />
          ))}
        </div>
      </div>
    </div>
  );
}

function ExorcismNotice({ ex }: { ex: RitualEventOf<"exorcism"> }) {
  return (
    <div className="rounded-xl border border-ember/50 bg-ember/10 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-ember">
        <span aria-hidden="true">✦</span> Exorcism — a declared difference
      </p>
      {ex.advisoryId ? (
        <p className="mt-1 font-mono text-xs text-ink-dim">{ex.advisoryId}</p>
      ) : null}
      <p className="mt-2 text-sm text-ink-dim">
        <span className="font-mono text-ink">{ex.fn}</span>: {firstSentence(ex.reason)}
      </p>
    </div>
  );
}

function DiffView({ file, title, litSet }: { file: RitualSourceFile; title: string; litSet: Set<number> }) {
  return (
    <div className="overflow-hidden rounded-xl border border-sky-4 bg-sky-0/70">
      <div className="flex items-center justify-between border-b border-sky-4 px-3 py-2">
        <span className="font-mono text-xs text-ink-dim">{title}</span>
        <span className="font-mono text-xs">
          <span className="text-risen-green">+{file.stat.added}</span>{" "}
          <span className="text-edge-dead">−{file.stat.removed}</span>
        </span>
      </div>
      <div className="max-h-[60vh] overflow-auto">
        <pre className="min-w-0 text-[11px] leading-relaxed sm:text-xs">
          {file.rows.map((r, i) => (
            <div
              key={i}
              className={`flex ${
                r.kind === "add"
                  ? "bg-risen-green/10"
                  : r.kind === "del"
                    ? "bg-edge-dead/15"
                    : ""
              } ${litSet.has(i) ? "ring-1 ring-inset ring-risen-green/50" : ""}`}
            >
              <span aria-hidden="true" className="w-5 shrink-0 select-none text-center text-ink-mute">
                {r.kind === "add" ? "+" : r.kind === "del" ? "−" : " "}
              </span>
              <code
                className={`whitespace-pre-wrap break-words px-2 ${
                  r.kind === "add"
                    ? "text-risen-green"
                    : r.kind === "del"
                      ? "text-edge-dead"
                      : "text-ink-dim"
                }`}
              >
                {r.text || " "}
              </code>
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}

// --- Act IV: Trial (centrepiece) -------------------------------------------

function TrialAct({
  act,
  beat,
  within,
  replay,
}: {
  act: ReplayAct;
  beat: Beat;
  within: number;
  replay: Replay;
}) {
  const attacks = act.events.filter((e) => e.type === "advisory-attack") as RitualEventOf<"advisory-attack">[];
  const possessions = act.events.filter((e) => e.type === "possession") as RitualEventOf<"possession">[];
  const exorcism = act.events.find((e) => e.type === "exorcism") as RitualEventOf<"exorcism"> | undefined;

  const inAttack = beat.kind === "trial-attack-large" || beat.kind === "trial-attack-rest";

  return (
    <div className="flex min-h-full flex-col">
      <ActHeading index={3} label="Trial" durationMs={act.durationMs} />
      {inAttack ? (
        <AttackPhase
          attacks={attacks}
          beat={beat}
          within={within}
          possessions={possessions}
          exorcism={exorcism}
        />
      ) : (
        <EquivalencePhase act={act} beat={beat} within={within} replay={replay} />
      )}
    </div>
  );
}

function EquivalencePhase({
  act,
  beat,
  within,
  replay,
}: {
  act: ReplayAct;
  beat: Beat;
  within: number;
  replay: Replay;
}) {
  const groups = trialInputsByFunction(act);
  const stream = groups.flatMap((g) => g.inputs.map((inp) => ({ fn: g.fn, inp })));

  // How many sampled inputs are revealed: one per `trial-input` beat. On a
  // non-input beat (title, or when jumped to the act) show the first input so
  // at least one sampled row is visible immediately (defect 2).
  const shownCount =
    beat.kind === "trial-input"
      ? Math.min(stream.length, beat.index + 1)
      : Math.min(stream.length, 1);
  const shown = stream.slice(0, shownCount);
  const latest = shown[shown.length - 1];

  const trueTotal = replay.totals?.inputsRun ?? null;
  // The counter eases to the TRUE total (400) across the equivalence phase:
  // reveal fraction is how far through the sampled stream we are, nudged to the
  // full total as the last input's beat completes (defect 1).
  const revealFraction = stream.length > 0 ? (beat.index + within) / stream.length : 1;
  const counter =
    trueTotal !== null ? Math.min(trueTotal, Math.round(trueTotal * clamp01(revealFraction))) : shownCount;

  const perFn = groups.map((g) => {
    const total = g.inputs.length;
    const done = shown.filter((s) => s.fn === g.fn).length;
    return { fn: g.fn, done, total };
  });

  return (
    <div className="flex flex-1 flex-col" data-testid="trial-equivalence">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-ink-dim">
          Each sampled real input runs through the corpse and the risen package
          side by side.{" "}
          {replay.sampled ? (
            <span className="text-ink-mute">
              showing {stream.length} sampled of {trueTotal ?? "?"}
            </span>
          ) : null}
        </p>
        <p className="font-mono text-3xl font-bold text-risen-green sm:text-4xl">
          {counter}
          {trueTotal !== null ? <span className="text-ink-mute text-base"> / {trueTotal}</span> : null}
          <span className="ml-2 text-xs font-normal text-ink-mute">inputs run</span>
        </p>
      </div>

      {/* Two stone altars: CORPSE and RISEN, with the latest input on each. */}
      <div className="grid flex-1 grid-cols-1 gap-4 md:grid-cols-2">
        <Altar side="CORPSE" tone="dead" call={latest ? callText(latest.fn, latest.inp.input) : null} value={latest ? outcomeText(latest.inp.corpse) : "—"} />
        <Altar side="RISEN" tone="risen" call={latest ? callText(latest.fn, latest.inp.input) : null} value={latest ? outcomeText(latest.inp.risen) : "—"} />
      </div>

      {latest ? (
        <div className="mt-4 flex items-center justify-center gap-3" data-testid="trial-input-row">
          <span className="font-mono text-sm text-ink-dim">{callText(latest.fn, latest.inp.input)}</span>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
              latest.inp.agree
                ? "bg-risen-green/15 text-risen-green"
                : "bg-edge-dead/20 text-edge-dead"
            }`}
          >
            {latest.inp.agree ? "✓ agree — sealed" : "✗ differ"}
          </span>
        </div>
      ) : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {perFn.map((f) => (
          <div key={f.fn} className="rounded-lg border border-sky-4 bg-sky-2/60 px-3 py-2">
            <div className="flex items-baseline justify-between text-xs">
              <span className="font-mono text-ink">{f.fn}</span>
              <span className="text-ink-mute">
                {f.done}/{f.total} sampled
              </span>
            </div>
            <span aria-hidden="true" className="mt-1 block h-1.5 overflow-hidden rounded-full bg-sky-4">
              <span
                className="block h-full origin-left rounded-full bg-risen-green"
                style={{ transform: `scaleX(${f.total ? f.done / f.total : 0})` }}
              />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A trial panel styled as a stone altar, reusing the tombstone stone face and
 *  plinth so the CORPSE and RISEN panels read as two altars, not table columns
 *  (defect 4). */
function Altar({
  side,
  tone,
  call,
  value,
}: {
  side: string;
  tone: "dead" | "risen";
  call: string | null;
  value: string;
}) {
  return (
    <div
      className={`relative flex flex-col items-center rounded-t-2xl border-2 border-b-0 bg-stone-face/90 p-6 shadow-stone ${
        tone === "risen" ? "border-risen-green/40" : "border-edge-dead/40"
      }`}
    >
      <p
        className={`font-display text-lg font-bold tracking-[0.2em] ${
          tone === "risen" ? "text-risen-green" : "text-edge-dead"
        }`}
      >
        {side}
      </p>
      {call ? <p className="mt-2 break-words text-center font-mono text-xs text-ink-mute">{call}</p> : null}
      <p className="mt-3 max-w-full break-words text-center font-mono text-sm text-ink-dim">{value}</p>
      {/* Stone plinth the altar stands on. */}
      <span aria-hidden="true" className="absolute inset-x-[-6%] bottom-[-10px] h-3 rounded-b-md bg-stone-plinth" />
    </div>
  );
}

function AttackPhase({
  attacks,
  beat,
  within,
  possessions,
  exorcism,
}: {
  attacks: RitualEventOf<"advisory-attack">[];
  beat: Beat;
  within: number;
  possessions: RitualEventOf<"possession">[];
  exorcism: RitualEventOf<"exorcism"> | undefined;
}) {
  const advisoryId = attacks[0]?.id ?? "advisory";
  const matchedFix = attacks.filter(
    (a) => a.upstream !== null && outcomeEquals(a.risen as LooseOutcome, a.upstream as LooseOutcome),
  ).length;

  // The first few attacks are shown large, one per `trial-attack-large` beat;
  // the remaining attacks are counted quickly on the single `trial-attack-rest`
  // beat, the shown count easing to the true total (defect 1).
  const largeCount = attacks.filter((_, i) => i < 6).length; // up to 6
  let shownCount: number;
  if (beat.kind === "trial-attack-large") {
    shownCount = Math.min(attacks.length, beat.index + 1);
  } else {
    // 'rest' beat: climb from the large count to the full total.
    shownCount = Math.min(
      attacks.length,
      Math.max(largeCount, Math.round(largeCount + (attacks.length - largeCount) * clamp01(within))),
    );
  }
  shownCount = Math.max(1, shownCount);

  const latest = attacks[shownCount - 1]!;
  const matchedSoFar = attacks
    .slice(0, shownCount)
    .filter((a) => a.upstream !== null && outcomeEquals(a.risen as LooseOutcome, a.upstream as LooseOutcome)).length;

  const latestFixed =
    latest.upstream !== null && outcomeEquals(latest.risen as LooseOutcome, latest.upstream as LooseOutcome);

  return (
    <div
      data-testid="trial-attack"
      className="-mx-4 flex flex-1 flex-col rounded-2xl border-2 border-edge-dead/50 bg-edge-dead/10 p-5 sm:-mx-8"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-display text-xl font-bold text-edge-dead">
          The attack · <span className="font-mono text-base" data-testid="advisory-id">{advisoryId}</span>
        </p>
        <p className="font-mono text-sm text-ink-dim">
          <span className="text-risen-green">{matchedSoFar}</span> matched the fix of{" "}
          <span className="text-ink">{shownCount}</span>{" "}
          <span className="text-ink-mute">
            ({matchedFix} of {attacks.length} total)
          </span>
        </p>
      </div>
      {exorcism ? (
        <p className="mt-1 max-w-prose text-sm text-ink-dim">{firstSentence(exorcism.reason)}</p>
      ) : null}

      {/* The current attack, large: input, corpse (vulnerable), upstream fix,
          risen (fixed when it matches upstream). */}
      <div className="mt-5 grid flex-1 content-center gap-3">
        <p className="text-center font-mono text-sm text-ink">
          <span className="text-ink-mute">input</span> {JSON.stringify(latest.input)}
        </p>
        <div className="grid gap-3 md:grid-cols-3">
          <AttackCell label="CORPSE" verdict="VULNERABLE" tone="dead" value={outcomeText(latest.corpse)} />
          <AttackCell label="UPSTREAM FIX" verdict={null} tone="neutral" value={outcomeText(latest.upstream)} />
          <AttackCell
            label="RISEN"
            verdict={latestFixed ? "FIXED" : "DIFFERS FROM UPSTREAM"}
            tone={latestFixed ? "risen" : "warn"}
            value={outcomeText(latest.risen)}
          />
        </div>
        {!latestFixed ? (
          <p className="text-center text-xs text-ember">
            Shown honestly: risen does not match the upstream output here, so it
            is not stamped “fixed”.
          </p>
        ) : null}
      </div>

      {possessions.length > 0 ? (
        <PossessionBanner possessions={possessions} />
      ) : null}
    </div>
  );
}

function AttackCell({
  label,
  verdict,
  tone,
  value,
}: {
  label: string;
  verdict: string | null;
  tone: "dead" | "risen" | "neutral" | "warn";
  value: string;
}) {
  const toneClass =
    tone === "risen"
      ? "border-risen-green/50 bg-risen-green/5"
      : tone === "dead"
        ? "border-edge-dead/50 bg-edge-dead/10"
        : tone === "warn"
          ? "border-ember/50 bg-ember/10"
          : "border-sky-4 bg-sky-2/60";
  const verdictClass =
    tone === "risen"
      ? "bg-risen-green/20 text-risen-green"
      : tone === "dead"
        ? "bg-edge-dead/25 text-edge-dead"
        : "bg-ember/20 text-ember";
  return (
    <div className={`rounded-xl border-2 p-4 ${toneClass}`}>
      <p className="font-display text-sm font-bold tracking-wider text-ink-dim">{label}</p>
      <p className="mt-2 break-words font-mono text-sm text-ink">{value}</p>
      {verdict ? (
        <span className={`mt-3 inline-block rounded px-2 py-0.5 text-xs font-bold ${verdictClass}`}>
          {verdict}
        </span>
      ) : null}
    </div>
  );
}

function PossessionBanner({ possessions }: { possessions: RitualEventOf<"possession">[] }) {
  return (
    <div className="mt-4 rounded-lg border-2 border-edge-dead bg-edge-dead/15 p-4">
      <p className="font-display text-base font-bold text-edge-dead">
        ⚠ Possession — the show stops
      </p>
      {possessions.map((p, i) => (
        <div key={i} className="mt-2 font-mono text-xs">
          <div className="text-ink">{callText(p.fn, p.input)}</div>
          <div className="text-edge-dead">corpse: {outcomeText(p.corpse)}</div>
          <div className="text-edge-dead">risen: {outcomeText(p.risen)}</div>
          <div className="text-ink-mute">
            {p.repairedInRound !== null
              ? `repaired in necromancer round ${p.repairedInRound}`
              : "not repaired — recorded honestly as a possession"}
          </div>
        </div>
      ))}
    </div>
  );
}

// --- Act V: Rise -----------------------------------------------------------

function RiseAct({
  act,
  replay,
  facts,
  trialReportHref,
}: {
  act: ReplayAct;
  replay: Replay;
  facts: RitualFacts;
  trialReportHref: string;
}) {
  const reduce = useReducedMotion();
  const totals = replay.totals;
  const status = replay.status ?? "risen";
  return (
    <div className="flex min-h-full flex-col items-center justify-center text-center">
      <div className="relative mb-6 h-40 w-full max-w-sm">
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-20 rounded-b-xl bg-gradient-to-b from-stone-plinth to-sky-0" />
        <motion.div
          initial={reduce ? false : { y: 40, opacity: 0.4 }}
          animate={{ y: 0, opacity: 1 }}
          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 120, damping: 16 }}
          className="absolute inset-x-10 bottom-6 rounded-lg border-2 border-risen-green/50 bg-stone-face/90 p-4 shadow-glow-green"
        >
          <p className="font-mono text-xs uppercase tracking-wider text-ink-mute">verdict</p>
          <p className="font-display text-3xl font-bold uppercase tracking-[0.2em] text-risen-green">
            {status}
          </p>
        </motion.div>
      </div>

      <ActHeading index={4} label="Rise" durationMs={act.durationMs} />

      {totals ? (
        <dl className="mt-2 grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Plaque term="functions verified" value={`${totals.functionsVerified} of ${totals.functionsVerified + totals.functionsUnverified}`} />
          <Plaque term="inputs run" value={String(totals.inputsRun)} />
          <Plaque term="possessions" value={String(totals.possessions)} />
          <Plaque term="exorcisms" value={String(totals.exorcisms)} />
          <Plaque term="advisories fixed" value={String(totals.advisories)} />
        </dl>
      ) : null}

      <p className="mt-6 font-mono text-xs text-ink-mute">
        {facts.publishedAs ? (
          <>
            published as{" "}
            <a
              href={npmPackageUrl(facts.publishedAs) ?? "#"}
              target="_blank"
              rel="noreferrer"
              className={`text-risen-green underline ${FOCUS}`}
            >
              {facts.publishedAs}
            </a>
          </>
        ) : (
          "not published yet"
        )}
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          href={trialReportHref}
          className={`rounded-lg border-2 border-risen-green/60 bg-risen-green/10 px-5 py-2.5 text-sm font-bold text-risen-green ${FOCUS}`}
        >
          Read the full evidence →
        </Link>
        <Link
          href="/"
          className={`rounded-lg border border-sky-4 bg-sky-3 px-5 py-2.5 text-sm font-semibold text-ink ${FOCUS}`}
        >
          Back to the graveyard
        </Link>
      </div>
    </div>
  );
}

function Plaque({ term, value }: { term: string; value: string }) {
  return (
    <div className="rounded-xl border border-sky-4 bg-sky-2/60 px-4 py-3">
      <dd className="font-mono text-2xl font-bold text-ink">{value}</dd>
      <dt className="mt-1 text-[11px] uppercase tracking-wider text-ink-mute">{term}</dt>
    </div>
  );
}

// --- static "show everything" document (Requirement 15.9) ------------------

function StaticDocument({
  replay,
  corpseName,
  corpseVersion,
  trialReportHref,
  facts,
  diff,
  sourceByName,
  showEverything,
  onPlay,
}: {
  replay: Replay;
  corpseName: string;
  corpseVersion: string;
  trialReportHref: string;
  facts: RitualFacts;
  diff: DiffSelection;
  sourceByName: Map<string, RitualSourceFile>;
  showEverything: boolean;
  onPlay: () => void;
}) {
  const trialAct = replay.acts.find((a) => a.id === "trial");
  const attacks = (trialAct?.events.filter((e) => e.type === "advisory-attack") ?? []) as RitualEventOf<"advisory-attack">[];
  const matchedFix = attacks.filter(
    (a) => a.upstream !== null && outcomeEquals(a.risen as LooseOutcome, a.upstream as LooseOutcome),
  ).length;

  // A terminal beat per act so every card, line, and stamp is fully shown in
  // the static document (Requirement 15.9 — a readable, fully-visible timeline).
  const doneBeat = (act: ActId, kind: Beat["kind"]): Beat => ({
    act,
    kind,
    index: 999,
    startMs: 0,
    durationMs: 1,
  });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      <header className="mb-6">
        <h1 className="font-display text-3xl font-bold sm:text-4xl">
          The ritual:{" "}
          <span className="font-mono text-risen-green">
            {corpseName}@{corpseVersion}
          </span>
        </h1>
        <p className="mt-1 text-sm text-ink-mute">{provenanceLabel(replay, facts)}</p>
        <p className="mt-1 text-sm text-ink-mute">
          Paced for readability, not real time — each act shows its real duration.
        </p>
        {showEverything ? (
          <button
            type="button"
            onClick={onPlay}
            className={`mt-3 rounded-lg border border-sky-4 bg-sky-3 px-4 py-2 text-sm font-semibold ${FOCUS}`}
          >
            ▶ Play the staged replay
          </button>
        ) : null}
      </header>

      <div className="space-y-10">
        {replay.acts.map((act, i) => (
          <section key={act.id} aria-label={`${toRoman(i + 1)}. ${act.label}`}>
            {act.id === "exhume" && <ExhumeAct act={act} facts={facts} within={1} />}
            {act.id === "autopsy" && <AutopsyAct act={act} beat={doneBeat("autopsy", "autopsy-probe")} within={1} />}
            {act.id === "modernize" && (
              <ModernizeAct act={act} diff={diff} sourceByName={sourceByName} within={1} />
            )}
            {act.id === "trial" && (
              <StaticTrial act={act} replay={replay} attacks={attacks} matchedFix={matchedFix} />
            )}
            {act.id === "rise" && (
              <RiseAct act={act} replay={replay} facts={facts} trialReportHref={trialReportHref} />
            )}
          </section>
        ))}
      </div>

      {/* Keep the featured diff referenced even when trial has no attacks. */}
      <span className="sr-only">{diff.primary ? diff.primary.file : "no diff"}</span>
    </div>
  );
}

/** The full trial as a static document: every sampled input and every attack
 *  in a table, with the true totals and the honest matched-fix count. */
function StaticTrial({
  act,
  replay,
  attacks,
  matchedFix,
}: {
  act: ReplayAct;
  replay: Replay;
  attacks: RitualEventOf<"advisory-attack">[];
  matchedFix: number;
}) {
  const groups = trialInputsByFunction(act);
  const inputs = groups.flatMap((g) => g.inputs.map((inp) => ({ fn: g.fn, inp })));
  const possessions = act.events.filter((e) => e.type === "possession") as RitualEventOf<"possession">[];
  const totals = replay.totals;

  return (
    <div>
      <ActHeading index={3} label="Trial" durationMs={act.durationMs} />

      <h3 className="mb-2 text-sm font-semibold text-ink-dim">
        Equivalence — showing {inputs.length} sampled of {totals?.inputsRun ?? "?"} inputs run
      </h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] text-left font-mono text-xs">
          <thead>
            <tr className="text-ink-mute">
              <th className="py-1 pr-3">input</th>
              <th className="py-1 pr-3 text-edge-dead">corpse</th>
              <th className="py-1 pr-3 text-risen-green">risen</th>
              <th className="py-1">=</th>
            </tr>
          </thead>
          <tbody>
            {inputs.map((row, i) => (
              <tr key={i} className="border-t border-sky-4/50 align-top">
                <td className="py-1 pr-3 text-ink-dim">{callText(row.fn, row.inp.input)}</td>
                <td className="py-1 pr-3 text-ink-dim">{outcomeText(row.inp.corpse)}</td>
                <td className="py-1 pr-3 text-ink-dim">{outcomeText(row.inp.risen)}</td>
                <td className={`py-1 ${row.inp.agree ? "text-risen-green" : "text-edge-dead"}`}>
                  {row.inp.agree ? "✓" : "✗"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {possessions.length > 0 ? <PossessionBanner possessions={possessions} /> : null}

      {attacks.length > 0 ? (
        <div className="mt-6">
          <h3 className="mb-2 text-sm font-semibold text-edge-dead">
            The attack — {attacks[0]!.id} · {matchedFix} of {attacks.length} matched the upstream fix
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left font-mono text-xs">
              <thead>
                <tr className="text-ink-mute">
                  <th className="py-1 pr-3">input</th>
                  <th className="py-1 pr-3 text-edge-dead">corpse (vulnerable)</th>
                  <th className="py-1 pr-3 text-ink-dim">upstream fix</th>
                  <th className="py-1 pr-3 text-risen-green">risen</th>
                  <th className="py-1">matched?</th>
                </tr>
              </thead>
              <tbody>
                {attacks.map((a, i) => {
                  const fixed =
                    a.upstream !== null &&
                    outcomeEquals(a.risen as LooseOutcome, a.upstream as LooseOutcome);
                  return (
                    <tr key={i} className="border-t border-sky-4/50 align-top">
                      <td className="py-1 pr-3 text-ink">{JSON.stringify(a.input)}</td>
                      <td className="py-1 pr-3 text-edge-dead">{outcomeText(a.corpse)}</td>
                      <td className="py-1 pr-3 text-ink-dim">{outcomeText(a.upstream)}</td>
                      <td className="py-1 pr-3 text-risen-green">{outcomeText(a.risen)}</td>
                      <td className={`py-1 ${fixed ? "text-risen-green" : "text-ember"}`}>
                        {fixed ? "FIXED" : "differs"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}
