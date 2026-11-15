"use client";

// The ritual: a full-screen staged replay of one real resurrection
// (revenant-hardening Requirement 15.7-15.10). Driven ONLY by the ritual log
// (as a pure `Replay` model); it never runs a resurrection and never invents a
// value. Every figure on screen comes from a log event.
//
// Controls: play/pause, step, speed 1x/2x/4x, skip to act, restart, and a
// "skip animation — show everything" toggle, all keyboard operable. Under
// prefers-reduced-motion nothing auto-plays and every act renders as a static,
// fully-visible timeline (Requirement 15.9). Motion is transform/opacity only.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { SiteHeader, SiteFooter } from "@/components/SiteChrome";
import {
  ACT_ORDER,
  formatDuration,
  trialInputsByFunction,
  type ActId,
  type Replay,
  type ReplayAct,
} from "@/lib/ritual-replay";
import type { RitualEventOf } from "@/lib/ritual";

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-risen-green rounded";

/** Total wall-clock the animated replay takes, regardless of the real run's
 *  duration — real durations are compressed proportionally into this budget
 *  (Requirement 15.10). */
const REPLAY_BUDGET_MS = 24_000;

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
    <div className="min-h-screen bg-sky-1 text-ink">
      <SiteHeader />
      <main className="mx-auto flex max-w-3xl flex-col items-center gap-6 px-4 py-24 text-center sm:px-8">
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
      <SiteFooter />
    </div>
  );
}

// --- outcome rendering -----------------------------------------------------

/** The outcome shape as it appears in a ritual log: the zod schema keeps it
 *  permissive (`{ kind: string }` plus passthrough), so this reads the common
 *  fields defensively rather than assuming the full `Outcome` union. */
type LooseOutcome = { kind: string; [k: string]: unknown } | null;

function outcomeText(o: LooseOutcome): string {
  if (o === null) return "—";
  switch (o.kind) {
    case "return":
      return JSON.stringify(o.value);
    case "throw":
      return `throws ${String(o.errorClass)}: ${String(o.message)}`;
    case "timeout":
      return "timed out";
    case "crash":
      return `crashed: ${String(o.message)}`;
    default:
      return o.kind;
  }
}

// --- the replay ------------------------------------------------------------

export function Ritual({
  replay,
  corpseName,
  corpseVersion,
  trialReportHref,
}: {
  replay: Replay;
  corpseName: string;
  corpseVersion: string;
  trialReportHref: string;
}) {
  const reduce = useReducedMotion();
  const [showEverything, setShowEverything] = useState<boolean>(false);
  const staticMode = reduce === true || showEverything;

  return (
    <div className="min-h-screen bg-sky-1 text-ink">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
        <ReplayHeader
          replay={replay}
          corpseName={corpseName}
          corpseVersion={corpseVersion}
        />
        {staticMode ? (
          <StaticTimeline replay={replay} />
        ) : (
          <AnimatedReplay replay={replay} />
        )}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setShowEverything((v) => !v)}
            aria-pressed={showEverything}
            className={`rounded-lg border border-sky-4 bg-sky-3 px-4 py-2 text-sm font-semibold ${FOCUS}`}
          >
            {showEverything ? "Play the animation" : "Skip animation — show everything"}
          </button>
          <Link
            href={trialReportHref}
            className={`rounded-lg border border-edge-alive/60 bg-sky-3 px-4 py-2 text-sm font-semibold ${FOCUS}`}
          >
            Read the trial report →
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

function ReplayHeader({
  replay,
  corpseName,
  corpseVersion,
}: {
  replay: Replay;
  corpseName: string;
  corpseVersion: string;
}) {
  return (
    <header className="mb-6">
      <p className="mb-1 inline-flex items-center gap-2 rounded-full border border-ember/40 bg-sky-3/60 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-ember">
        <span aria-hidden="true">●</span> Replay of a real run
      </p>
      <h1 className="font-display text-3xl font-bold sm:text-4xl">
        The ritual: <span className="font-mono text-risen-green">{corpseName}@{corpseVersion}</span>
      </h1>
      <p className="mt-2 text-sm text-ink-mute">
        Replay of a real run
        {replay.seed !== null ? <> · seed {replay.seed}</> : null}
        {replay.kiroCliVersion ? <> · {replay.kiroCliVersion}</> : null}
        {" "}· total {formatDuration(replay.totalMs)}. This page replays a log
        recorded while the resurrection ran locally; it is not running live.
      </p>
    </header>
  );
}

// --- animated replay -------------------------------------------------------

/** Per-act share of the compressed replay budget, proportional to real
 *  duration with a floor so a near-instant act is still visible. */
function actShares(replay: Replay): number[] {
  const durations = replay.acts.map((a) => Math.max(a.durationMs ?? 0, 1));
  const total = durations.reduce((s, d) => s + d, 0) || 1;
  // Floor each act at 8% of the budget so fast acts remain watchable.
  const raw = durations.map((d) => d / total);
  const floored = raw.map((r) => Math.max(r, 0.08));
  const sum = floored.reduce((s, r) => s + r, 0);
  return floored.map((r) => (r / sum) * REPLAY_BUDGET_MS);
}

function AnimatedReplay({ replay }: { replay: Replay }) {
  const shares = useMemo(() => actShares(replay), [replay]);
  const [actIndex, setActIndex] = useState(0);
  const [progress, setProgress] = useState(0); // 0..1 within the current act
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const raf = useRef<number | null>(null);
  const last = useRef<number | null>(null);

  const act = replay.acts[actIndex]!;
  const actBudget = shares[actIndex]!;

  const goToAct = useCallback((i: number) => {
    setActIndex(Math.max(0, Math.min(i, ACT_ORDER.length - 1)));
    setProgress(0);
    last.current = null;
  }, []);

  const restart = useCallback(() => {
    setActIndex(0);
    setProgress(0);
    setPlaying(true);
    last.current = null;
  }, []);

  // Drive the clock with requestAnimationFrame; advance progress, roll into the
  // next act at the end, and stop at the last act.
  useEffect(() => {
    if (!playing) {
      last.current = null;
      return;
    }
    const tick = (now: number) => {
      if (last.current === null) last.current = now;
      const dt = (now - last.current) * speed;
      last.current = now;
      setProgress((p) => {
        const next = p + dt / actBudget;
        if (next >= 1) {
          if (actIndex < ACT_ORDER.length - 1) {
            setActIndex((i) => i + 1);
            return 0;
          }
          setPlaying(false);
          return 1;
        }
        return next;
      });
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
    };
  }, [playing, speed, actBudget, actIndex]);

  // Keyboard: space play/pause, arrows step acts, r restart.
  const onKey = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((v) => !v);
      } else if (e.key === "ArrowRight") {
        goToAct(actIndex + 1);
      } else if (e.key === "ArrowLeft") {
        goToAct(actIndex - 1);
      } else if (e.key.toLowerCase() === "r") {
        restart();
      }
    },
    [actIndex, goToAct, restart],
  );

  return (
    <section
      aria-label="Ritual replay"
      tabIndex={0}
      onKeyDown={onKey}
      className={`rounded-2xl border border-sky-4 bg-sky-2/60 p-4 sm:p-6 ${FOCUS}`}
    >
      <ProgressRail
        acts={replay.acts}
        current={actIndex}
        progress={progress}
        onSelect={goToAct}
      />
      <Controls
        playing={playing}
        speed={speed}
        onPlayPause={() => setPlaying((v) => !v)}
        onStep={() => goToAct(actIndex + 1)}
        onSpeed={setSpeed}
        onRestart={restart}
        atEnd={actIndex === ACT_ORDER.length - 1 && progress >= 1}
      />
      <ActStage act={act} progress={progress} />
    </section>
  );
}

function ProgressRail({
  acts,
  current,
  progress,
  onSelect,
}: {
  acts: ReplayAct[];
  current: number;
  progress: number;
  onSelect: (i: number) => void;
}) {
  return (
    <ol className="mb-4 flex flex-wrap gap-2" aria-label="Acts">
      {acts.map((a, i) => {
        const state = i < current ? "done" : i === current ? "current" : "todo";
        return (
          <li key={a.id} className="min-w-[6rem] flex-1">
            <button
              type="button"
              onClick={() => onSelect(i)}
              aria-current={state === "current" ? "step" : undefined}
              className={`w-full rounded-lg border px-2 py-1.5 text-left text-xs transition-colors ${FOCUS} ${
                state === "current"
                  ? "border-risen-green/70 bg-sky-3"
                  : state === "done"
                    ? "border-edge-alive/50 bg-sky-3/60"
                    : "border-sky-4 bg-sky-2/40"
              }`}
            >
              <span className="block font-semibold text-ink">
                {i + 1}. {a.label}
              </span>
              <span className="block text-ink-mute">{formatDuration(a.durationMs)}</span>
              <span
                aria-hidden="true"
                className="mt-1 block h-1 overflow-hidden rounded-full bg-sky-4"
              >
                <span
                  className="block h-full origin-left rounded-full bg-risen-green"
                  style={{
                    transform: `scaleX(${state === "done" ? 1 : state === "current" ? progress : 0})`,
                  }}
                />
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Controls({
  playing,
  speed,
  onPlayPause,
  onStep,
  onSpeed,
  onRestart,
  atEnd,
}: {
  playing: boolean;
  speed: 1 | 2 | 4;
  onPlayPause: () => void;
  onStep: () => void;
  onSpeed: (s: 1 | 2 | 4) => void;
  onRestart: () => void;
  atEnd: boolean;
}) {
  const btn = `rounded-lg border border-sky-4 bg-sky-3 px-3 py-1.5 text-sm font-semibold ${FOCUS}`;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <button type="button" onClick={onPlayPause} className={btn} aria-label={playing ? "Pause" : "Play"}>
        {playing ? "⏸ Pause" : atEnd ? "↻ Replay" : "▶ Play"}
      </button>
      <button type="button" onClick={onStep} className={btn}>
        ⏭ Step
      </button>
      <button type="button" onClick={onRestart} className={btn}>
        ↺ Restart
      </button>
      <span className="ml-2 inline-flex items-center gap-1 text-xs text-ink-mute">
        Speed:
        {([1, 2, 4] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onSpeed(s)}
            aria-pressed={speed === s}
            className={`rounded px-2 py-1 ${FOCUS} ${speed === s ? "bg-risen-green/20 text-risen-green" : "text-ink-dim"}`}
          >
            {s}x
          </button>
        ))}
      </span>
    </div>
  );
}

/** Render the current act's content. Events revealed proportionally to the
 *  act's progress so the stream feels live, but all are present in the DOM for
 *  a screen reader. */
function ActStage({ act, progress }: { act: ReplayAct; progress: number }) {
  const revealCount = Math.max(1, Math.ceil(act.events.length * progress));
  switch (act.id) {
    case "exhume":
      return <ExhumeAct act={act} />;
    case "autopsy":
      return <AutopsyAct act={act} reveal={revealCount} />;
    case "modernize":
      return <ModernizeAct act={act} />;
    case "trial":
      return <TrialAct act={act} progress={progress} />;
    case "rise":
      return <RiseAct act={act} />;
  }
}

function ActFrame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-sky-4 bg-sky-1/50 p-4">
      <h2 className="mb-3 font-display text-xl font-bold text-ink">{title}</h2>
      {children}
    </div>
  );
}

function ExhumeAct({ act }: { act: ReplayAct }) {
  return (
    <ActFrame title="Exhume">
      <p className="text-sm text-ink-dim">
        The corpse was pulled from the npm registry and its tarball verified
        against the recorded integrity hash, then safely extracted into a
        scratch directory. Real duration: {formatDuration(act.durationMs)}.
      </p>
    </ActFrame>
  );
}

function AutopsyAct({ act, reveal }: { act: ReplayAct; reveal: number }) {
  const surface = act.events.find((e) => e.type === "coroner-surface") as
    | RitualEventOf<"coroner-surface">
    | undefined;
  const corrections = act.events.filter((e) => e.type === "reconciliation") as RitualEventOf<"reconciliation">[];
  const correctedNames = new Set(corrections.flatMap((r) => r.corrected.map((c) => c.name)));
  return (
    <ActFrame title="Autopsy">
      <p className="mb-3 text-sm text-ink-dim">
        The coroner agent reverse-wrote the corpse&apos;s public surface. A
        ground-truth probe loaded the corpse in a child process to correct it.
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {(surface?.functions ?? []).map((fn, i) => (
          <li
            key={fn.name}
            className={`rounded-lg border border-sky-4 bg-sky-3/60 px-3 py-2 ${i < reveal ? "opacity-100" : "opacity-40"}`}
          >
            <span className="font-mono text-sm text-ink">
              {correctedNames.has(fn.name) ? (
                <>
                  <span className="text-edge-dead line-through">unverified</span>{" "}
                  <span className="text-risen-green">{fn.name}</span>
                </>
              ) : (
                fn.name
              )}
              <span className="text-ink-mute">({fn.params.length} params)</span>
            </span>
          </li>
        ))}
      </ul>
      {corrections.length > 0 ? (
        <div className="mt-3 space-y-1 text-xs">
          {corrections.map((r, i) => (
            <p key={i} className="text-ember">
              Reconciliation round {r.round}: corrected{" "}
              {r.corrected.map((c) => `${c.name} (${c.kind})`).join(", ")}.
            </p>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-xs text-ink-mute">
          The coroner surface matched ground truth with no corrections.
        </p>
      )}
    </ActFrame>
  );
}

function ModernizeAct({ act }: { act: ReplayAct }) {
  const rounds = act.events.filter((e) => e.type === "necromancer-round") as RitualEventOf<"necromancer-round">[];
  return (
    <ActFrame title="Modernize">
      <p className="mb-3 text-sm text-ink-dim">
        The necromancer modernized the corpse and ported known advisory fixes.
        Real duration: {formatDuration(act.durationMs)}.
      </p>
      <ol className="space-y-1 text-sm">
        {rounds.map((r, i) => (
          <li key={i} className="rounded-lg border border-sky-4 bg-sky-3/60 px-3 py-2 font-mono text-ink-dim">
            Round {r.round}: {r.kind}
          </li>
        ))}
        {rounds.length === 0 ? (
          <li className="text-ink-mute">No necromancer round was recorded.</li>
        ) : null}
      </ol>
    </ActFrame>
  );
}

function TrialAct({ act, progress }: { act: ReplayAct; progress: number }) {
  const groups = trialInputsByFunction(act);
  const attacks = act.events.filter((e) => e.type === "advisory-attack") as RitualEventOf<"advisory-attack">[];
  const possessions = act.events.filter((e) => e.type === "possession") as RitualEventOf<"possession">[];

  // Flatten the kept inputs into one stream and reveal proportionally.
  const stream = groups.flatMap((g) => g.inputs.map((inp) => ({ fn: g.fn, inp })));
  const reveal = Math.max(1, Math.ceil(stream.length * progress));

  let agreeCount = 0;
  for (let i = 0; i < Math.min(reveal, stream.length); i++) {
    if (stream[i]!.inp.agree) agreeCount++;
  }

  return (
    <ActFrame title="Trial">
      <p className="mb-3 text-sm text-ink-dim">
        Sampled real inputs run through the corpse and the risen package side by
        side. Agreements so far: <span className="font-mono text-risen-green">{agreeCount}</span> of{" "}
        <span className="font-mono text-ink">{Math.min(reveal, stream.length)}</span> shown
        {act.events.some((e) => e.type === "trial-input") ? " (sampled)" : ""}.
      </p>
      <div className="grid grid-cols-[auto_1fr_1fr_auto] gap-x-3 gap-y-1 text-xs">
        <span className="font-semibold text-ink-mute">input</span>
        <span className="font-semibold text-edge-dead">CORPSE</span>
        <span className="font-semibold text-risen-green">RISEN</span>
        <span className="font-semibold text-ink-mute">=</span>
        {stream.slice(0, reveal).map((row, i) => (
          <ReplayRow key={i} fn={row.fn} inp={row.inp} />
        ))}
      </div>

      {possessions.length > 0 ? (
        <div className="mt-4 rounded-lg border border-edge-dead bg-edge-dead/10 p-3">
          <p className="font-semibold text-edge-dead">Possession found</p>
          {possessions.map((p, i) => (
            <div key={i} className="mt-1 font-mono text-xs">
              <div className="text-ink">{p.fn}({JSON.stringify(p.input).slice(1, -1)})</div>
              <div className="text-edge-dead">corpse: {outcomeText(p.corpse)}</div>
              <div className="text-edge-dead">risen: {outcomeText(p.risen)}</div>
              <div className="text-ink-mute">
                {p.repairedInRound !== null
                  ? `repaired in round ${p.repairedInRound}`
                  : "not repaired — recorded honestly as a possession"}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {attacks.length > 0 ? (
        <details className="mt-4 rounded-lg border border-sky-4 bg-sky-3/40 p-3">
          <summary className={`cursor-pointer text-sm font-semibold text-ember ${FOCUS}`}>
            Advisory attacks ({attacks.length})
          </summary>
          <div className="mt-2 grid grid-cols-[1fr_1fr_1fr_1fr] gap-x-3 gap-y-1 text-xs">
            <span className="font-semibold text-ink-mute">attack</span>
            <span className="font-semibold text-edge-dead">corpse</span>
            <span className="font-semibold text-ink-dim">upstream</span>
            <span className="font-semibold text-risen-green">risen</span>
            {attacks.slice(0, 20).map((a, i) => (
              <ReplayAttackRow key={i} attack={a} />
            ))}
          </div>
          {attacks.length > 20 ? (
            <p className="mt-2 text-xs text-ink-mute">
              Showing 20 of {attacks.length} recorded attacks.
            </p>
          ) : null}
        </details>
      ) : null}
    </ActFrame>
  );
}

function ReplayRow({ fn, inp }: { fn: string; inp: RitualEventOf<"trial-input"> }) {
  return (
    <>
      <span className="truncate font-mono text-ink-dim" title={JSON.stringify(inp.input)}>
        {fn}({JSON.stringify(inp.input).slice(1, -1)})
      </span>
      <span className="truncate font-mono text-ink-dim">{outcomeText(inp.corpse)}</span>
      <span className="truncate font-mono text-ink-dim">{outcomeText(inp.risen)}</span>
      <span className={inp.agree ? "text-risen-green" : "text-edge-dead"} aria-label={inp.agree ? "agree" : "differ"}>
        {inp.agree ? "✓" : "✗"}
      </span>
    </>
  );
}

function ReplayAttackRow({ attack }: { attack: RitualEventOf<"advisory-attack"> }) {
  return (
    <>
      <span className="truncate font-mono text-ink-dim" title={JSON.stringify(attack.input)}>
        {JSON.stringify(attack.input).slice(1, -1)}
      </span>
      <span className="truncate font-mono text-edge-dead">{outcomeText(attack.corpse)}</span>
      <span className="truncate font-mono text-ink-dim">{outcomeText(attack.upstream)}</span>
      <span className="truncate font-mono text-risen-green">{outcomeText(attack.risen)}</span>
    </>
  );
}

function RiseAct({ act }: { act: ReplayAct }) {
  void act;
  return (
    <ActFrame title="Rise">
      <p className="text-sm text-ink-dim">
        The verdict seal is stamped from the record&apos;s true status. See the
        header for the totals, seed, and kiro-cli version, and the trial report
        for the full evidence.
      </p>
    </ActFrame>
  );
}

function StaticTimeline({ replay }: { replay: Replay }) {
  return (
    <section aria-label="Ritual timeline" className="space-y-4">
      <ProgressRailStatic acts={replay.acts} />
      {replay.acts.map((act) => (
        <div key={act.id}>
          {act.id === "exhume" && <ExhumeAct act={act} />}
          {act.id === "autopsy" && <AutopsyAct act={act} reveal={act.events.length} />}
          {act.id === "modernize" && <ModernizeAct act={act} />}
          {act.id === "trial" && <TrialAct act={act} progress={1} />}
          {act.id === "rise" && <RiseAct act={act} />}
        </div>
      ))}
    </section>
  );
}

function ProgressRailStatic({ acts }: { acts: ReplayAct[] }) {
  return (
    <ol className="flex flex-wrap gap-2" aria-label="Acts">
      {acts.map((a, i) => (
        <li key={a.id} className="min-w-[6rem] flex-1 rounded-lg border border-sky-4 bg-sky-3/60 px-2 py-1.5 text-xs">
          <span className="block font-semibold text-ink">
            {i + 1}. {a.label}
          </span>
          <span className="block text-ink-mute">{formatDuration(a.durationMs)}</span>
        </li>
      ))}
    </ol>
  );
}
