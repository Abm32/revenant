"use client";

// TrialReport: the honest old-vs-new equivalence report for one resurrection
// (task 12.2; hardening task 15.7).
// Contract: Requirements 7.8, 4.6 in .kiro/specs/revenant-core/requirements.md,
// Requirements 6, 10, 11 in .kiro/specs/revenant-hardening/requirements.md, and
// Requirement 14.5 (a sky/fog header with the package name large and a verdict
// seal that stamps in; wide stat cards with tickers and icons; a corpse-vs-
// risen comparison as two facing cards with an animated connector showing the
// true agreement counts; advisory entries as status-coloured cards; per-
// function coverage as cards with a filled bar of parameters exercised).
//
// HONESTY (unchanged): partial verification is NEVER presented as full
// equivalence; open advisories and per-advisory oracle dispositions are shown
// as text; the isolation level is stated. Every number and bar is a true count
// from the crypt record — never inflated for effect. The redesign only adds
// presentation and motion (transform/opacity, reduced-motion safe).

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import type { CryptRecord } from "@/lib/crypt";
import type { Outcome, SideEffect } from "@/lib/trial/types";
import { sideEffectText } from "@/lib/trial/side-effects";
import { trialCoverage, overridesSnippet, npmPackageUrl } from "@/lib/presentation";
import type { TrialEvidence } from "@/lib/trial-evidence";
import { possessionResolution } from "@/lib/trial-evidence";
import type { DiffRow } from "@/lib/diff-lines";
import { Ticker } from "./Ticker";

function outcomeText(o: Outcome): string {
  const se = "sideEffects" in o ? sideEffectText(o.sideEffects) : "";
  const suffix = se ? `; ${se}` : "";
  switch (o.kind) {
    case "return":
      return `returned ${JSON.stringify(o.value)}${suffix}`;
    case "throw":
      return `threw ${o.errorClass}: ${o.message}${suffix}`;
    case "timeout":
      return "timed out";
    case "crash":
      return `crashed: ${o.message}`;
  }
}

const STATUS_MEANING: Record<CryptRecord["status"], string> = {
  risen: "every exercised function agreed with the corpse and every carried advisory is fixed",
  possessed: "at least one unexplained difference was found",
  "open-advisory":
    "a known advisory it carries is not fixed, or advisory data was unavailable; never publishable",
  failed: "a stage failed before a trial could complete",
};

/** The seal stamped on the report. The label is exactly what the record's
 *  status says — never upgraded for effect (Requirement 14.5 honesty). */
const SEAL: Record<CryptRecord["status"], { word: string; tone: string }> = {
  risen: { word: "RISEN", tone: "border-emerald-500/70 text-emerald-200 bg-emerald-950/30" },
  possessed: { word: "POSSESSED", tone: "border-rose-500/70 text-rose-200 bg-rose-950/30" },
  "open-advisory": { word: "UNPUBLISHABLE", tone: "border-rose-500/70 text-rose-200 bg-rose-950/30" },
  failed: { word: "FAILED", tone: "border-amber-500/70 text-amber-200 bg-amber-950/30" },
};

type TileIcon = "check" | "warn" | "inputs" | "ghost" | "scroll";

function TileGlyph({ kind, className }: { kind: TileIcon; className?: string }) {
  const common = { className, viewBox: "0 0 24 24", "aria-hidden": true as const, fill: "currentColor" };
  switch (kind) {
    case "check":
      return (
        <svg {...common}>
          <path d="M9.5 16.2 5.3 12l-1.4 1.4 5.6 5.6L20.1 8.4 18.7 7 9.5 16.2Z" />
        </svg>
      );
    case "warn":
      return (
        <svg {...common}>
          <path d="M12 2 1 21h22L12 2Zm0 6 1 7h-2l1-7Zm0 9a1.3 1.3 0 1 1 0 2.6A1.3 1.3 0 0 1 12 17Z" />
        </svg>
      );
    case "inputs":
      return (
        <svg {...common}>
          <path d="M4 5h16v2H4V5Zm0 6h16v2H4v-2Zm0 6h10v2H4v-2Z" />
        </svg>
      );
    case "ghost":
      return (
        <svg {...common}>
          <path d="M12 2a8 8 0 0 0-8 8v11l3-2 2 2 3-2 3 2 2-2 3 2V10a8 8 0 0 0-8-8Zm-3 9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm6 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z" />
        </svg>
      );
    case "scroll":
      return (
        <svg {...common}>
          <path d="M6 3h11a2 2 0 0 1 2 2v12a2 2 0 0 0 2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2Zm3 5h7v2H9V8Zm0 4h7v2H9v-2Z" />
        </svg>
      );
  }
}

/** Entrance choreography: a short fade-up the moment a panel enters the
 *  viewport, transform/opacity only, kept under 600ms so a section that scrolls
 *  into view reaches full opacity promptly, and skipped entirely under reduced
 *  motion so nothing is ever left faded (Requirement 14.5, 14.7). */
function usePanel() {
  const reduce = useReducedMotion();
  return (_i?: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 16 },
          whileInView: { opacity: 1, y: 0 },
          viewport: { once: true, margin: "0px 0px -12% 0px" },
          transition: { duration: 0.4, ease: "easeOut" as const },
        };
}

export interface TrialReportProps {
  record: CryptRecord;
  /** Precomputed on the server (these derive from `@/lib/crypt` and
   *  `@/lib/oracle`, which import `node:fs` transitively and so must not be
   *  pulled into this client component). The page computes them from the record
   *  and passes them down as plain data. */
  claim: "full" | "partial" | "unknown";
  advState: "clear" | "open" | "unknown";
  openAdvisories: string[];
  oracleLines: string[];
  /** Ritual evidence (revenant-hardening Requirement 15.11), computed on the
   *  server from the committed ritual log and source files. */
  ritualHref?: string | null;
  evidence?: TrialEvidence;
  sourceFiles?: { file: string; rows: DiffRow[]; stat: { added: number; removed: number } }[];
}

export function TrialReport({
  record,
  claim,
  advState,
  openAdvisories,
  oracleLines,
  ritualHref = null,
  evidence,
  sourceFiles = [],
}: TrialReportProps) {
  const reduce = useReducedMotion();
  const { corpse, risen, status, trial, stages, kiroCliVersion } = record;
  const publishedOverrides = overridesSnippet(record);
  const coverage = trialCoverage(trial.functionsVerified, trial.functionsUnverified);
  const { verified, unverified, total: totalSurface } = coverage;
  const perFunction = trial.coverage?.perFunction ?? [];
  const seal = SEAL[status];
  const agreed = trial.possessions.length === 0;

  const panel = usePanel();

  return (
    <div>
      {/* Sky/fog banner consistent with the graveyard scene (Requirement
          14.5). Full-bleed, atmosphere aria-hidden, package name large, verdict
          seal. A <section>, not a <header>: the one page <header> is the shared
          site bar from the layout. */}
      <section className="relative isolate overflow-hidden bg-gradient-to-b from-sky-0 via-sky-2 to-sky-3 px-4 py-14 sm:px-8 sm:py-16 lg:px-12">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <div className="fog-layer-a absolute inset-x-[-10%] bottom-0 h-40 bg-[radial-gradient(60%_100%_at_50%_100%,rgba(120,140,180,0.16),transparent_70%)] blur-2xl motion-reduce:animate-none" />
          <svg className="absolute inset-x-0 bottom-0 h-24 w-full" viewBox="0 0 1440 96" preserveAspectRatio="none">
            <path d="M0,50 Q 360,28 720,46 T 1440,42 L1440,96 L0,96 Z" fill="#070a12" opacity="0.8" />
          </svg>
        </div>

        <div className="mx-auto flex max-w-7xl flex-col items-start gap-4">
          <p className="text-xs uppercase tracking-[0.35em] text-ember/80 sm:text-sm">Trial report</p>
          <div className="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-4">
            {/* Package name uses the display font like the tombstones; the
                version stays mono. Wraps on long/scoped names, never clipped. */}
            <h1 className="min-w-0 break-words font-display text-3xl font-bold tracking-wide text-ink sm:text-5xl">
              {corpse.name}
              <span className="font-mono font-normal text-ink-mute">@{corpse.version}</span>
            </h1>
            {/* Verdict seal, stamped in next to the name (scale/opacity/rotate
                via motion only — no competing inline transform). It reads the
                record's status verbatim and is always visible. */}
            <motion.span
              initial={reduce ? false : { scale: 1.6, opacity: 0, rotate: -8 }}
              animate={{ scale: 1, opacity: 1, rotate: -4 }}
              transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 16, delay: 0.15 }}
              className={`inline-flex shrink-0 items-center rounded-lg border-2 px-5 py-2 font-display text-xl font-bold uppercase tracking-[0.2em] shadow-lg ${seal.tone}`}
            >
              {seal.word}
            </motion.span>
          </div>
          <p className="text-sm text-ink-mute sm:text-base">
            Status: <span className="font-semibold text-ink-dim">{status}</span> — {STATUS_MEANING[status]}.
          </p>
          {ritualHref ? (
            <Link
              href={ritualHref}
              className="inline-flex items-center gap-2 rounded-lg border-2 border-risen-green/60 bg-risen-green/10 px-5 py-2.5 text-sm font-bold text-risen-green ring-1 ring-inset ring-risen-green/20 transition-colors hover:bg-risen-green/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-risen-green sm:text-base"
            >
              <span aria-hidden="true">▶</span> Watch the ritual
            </Link>
          ) : null}
        </div>
      </section>

      <main className="mx-auto max-w-7xl space-y-10 px-4 py-12 sm:px-8 lg:px-12">
        {/* Wide stat cards with number tickers and icons (Requirement 14.5).
            Each figure is a true count from the record. */}
        <motion.section {...panel(1)} aria-labelledby="verification-heading" className="space-y-4">
          <h2 id="verification-heading" className="text-base font-semibold text-ink-dim">
            What was verified
          </h2>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            <StatTile label="Verified" value={verified} tone="text-emerald-300" icon="check" ring="ring-emerald-800/50" />
            <StatTile label="Unverified" value={unverified} tone="text-amber-300" icon="warn" ring="ring-amber-800/50" />
            <StatTile label="Inputs run" value={trial.inputsRun} tone="text-ink" icon="inputs" ring="ring-sky-4" />
            <StatTile label="Possessions" value={trial.possessions.length} tone="text-rose-300" icon="ghost" ring="ring-rose-800/50" />
            <StatTile label="Exorcisms" value={trial.exorcisms.length} tone="text-ink-dim" icon="scroll" ring="ring-sky-4" />
          </dl>

          {claim === "full" ? (
            <p className="rounded-[var(--radius-card)] border border-emerald-900/50 bg-emerald-950/30 p-4 text-sm text-emerald-100 sm:text-base">
              All {verified} exported function{verified === 1 ? "" : "s"} reachable from the
              corpse&rsquo;s entry point were exercised with every parameter, and agreed with the
              corpse. This is full equivalence over the discovered surface.
            </p>
          ) : claim === "unknown" ? (
            <p className="rounded-[var(--radius-card)] border border-sky-4 bg-sky-1/60 p-4 text-sm text-ink-dim sm:text-base">
              Coverage for this resurrection is <span className="font-semibold">unknown</span>: the
              record predates per-parameter coverage reporting. It is <span className="font-semibold">not</span>{" "}
              a claim of full equivalence.
            </p>
          ) : (
            <p className="rounded-[var(--radius-card)] border border-amber-900/50 bg-amber-950/30 p-4 text-sm text-amber-100 sm:text-base">
              This is <span className="font-semibold">partial coverage</span>: {verified} of{" "}
              {totalSurface} function{totalSurface === 1 ? "" : "s"}{" "}
              {verified === totalSurface
                ? "were verified but at least one parameter was omitted"
                : `could be exercised, leaving ${unverified} unverified`}
              . This is <span className="font-semibold">not</span> a claim of full equivalence.
            </p>
          )}
        </motion.section>

        {/* Corpse-vs-risen comparison: two facing cards with an animated
            connector carrying the true agreement count (Requirement 14.5). */}
        <motion.section {...panel(2)} aria-labelledby="compare-heading" className="space-y-4">
          <h2 id="compare-heading" className="text-base font-semibold text-ink-dim">
            Corpse vs risen
          </h2>
          <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-[1fr_auto_1fr]">
            <div className="rounded-[var(--radius-card)] border border-rose-900/50 bg-rose-950/15 p-5">
              <p className="text-xs uppercase tracking-wide text-rose-200">Corpse</p>
              <p className="mt-2 font-mono text-sm text-ink-dim break-all sm:text-base">
                {corpse.name}@{corpse.version}
              </p>
              <p className="mt-3 text-xs text-ink-mute sm:text-sm">
                The original, abandoned version — the behaviour every input is compared against.
              </p>
            </div>

            {/* Connector: the number of inputs on which the two agreed is a true
                count — inputsRun when there were no possessions, otherwise
                inputsRun minus the possessions found. */}
            <div className="flex flex-row items-center justify-center gap-2 md:flex-col" aria-hidden="true">
              <span className="h-px w-10 bg-gradient-to-r from-rose-500/60 to-risen-green/60 md:h-10 md:w-px md:bg-gradient-to-b" />
              <motion.span
                initial={reduce ? false : { scale: 0.7, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 18, delay: 0.5 }}
                className={`whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold ${
                  agreed ? "border-emerald-700/60 bg-emerald-950/40 text-emerald-200" : "border-rose-700/60 bg-rose-950/40 text-rose-200"
                }`}
              >
                {agreed ? "agreed" : "diverged"}
              </motion.span>
              <span className="h-px w-10 bg-gradient-to-r from-rose-500/60 to-risen-green/60 md:h-10 md:w-px md:bg-gradient-to-b" />
            </div>

            <div className="rounded-[var(--radius-card)] border border-emerald-900/50 bg-emerald-950/15 p-5">
              <p className="text-xs uppercase tracking-wide text-emerald-200">Risen</p>
              <p className="mt-2 font-mono text-sm text-ink-dim break-all sm:text-base">{risen.source}</p>
              <p className="mt-3 text-xs text-ink-mute sm:text-sm">
                {agreed
                  ? `Agreed with the corpse on all ${trial.inputsRun.toLocaleString("en-US")} input${trial.inputsRun === 1 ? "" : "s"} that ran.`
                  : `Diverged on ${trial.possessions.length} input${trial.possessions.length === 1 ? "" : "s"} (see possessions below).`}
              </p>
            </div>
          </div>
        </motion.section>

        {/* Advisory accounting as status-coloured cards (Requirement 10.8, 14.5). */}
        <motion.section {...panel(3)} aria-labelledby="advisories-heading" className="space-y-3">
          <h2 id="advisories-heading" className="text-base font-semibold text-ink-dim">
            Advisories
          </h2>
          {advState === "clear" ? (
            <p className="rounded-[var(--radius-card)] border border-emerald-900/50 bg-emerald-950/25 p-4 text-sm text-emerald-200 sm:text-base">
              Every advisory carried into this resurrection is accounted for as fixed.
            </p>
          ) : advState === "unknown" ? (
            <p className="rounded-[var(--radius-card)] border border-sky-4 bg-sky-1/50 p-4 text-sm text-ink-dim sm:text-base">
              Advisory accounting is <span className="font-semibold">unknown</span> for this record
              {openAdvisories.length > 0 ? `: ${openAdvisories[0]}` : ""}. This is{" "}
              <span className="font-semibold">not</span> a claim that there are none.
            </p>
          ) : (
            <>
              <p className="rounded-[var(--radius-card)] border border-rose-900/50 bg-rose-950/25 p-4 text-sm text-rose-200 sm:text-base">
                This resurrection still carries {openAdvisories.length} open advisor
                {openAdvisories.length === 1 ? "y" : "ies"}; it is never publishable.
              </p>
              <ul className="space-y-2">
                {openAdvisories.map((line, i) => (
                  <li key={i} className="rounded-[var(--radius-card)] border border-rose-900/50 bg-rose-950/20 px-4 py-3 font-mono text-xs text-ink-dim sm:text-[13px]">
                    {line}
                  </li>
                ))}
              </ul>
            </>
          )}
          {oracleLines.length > 0 && (
            <div className="pt-1">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-mute">
                Fix check against upstream
              </h3>
              <ul className="mt-2 space-y-2">
                {oracleLines.map((line, i) => (
                  <li key={i} className="rounded-[var(--radius-card)] border border-sky-4 bg-sky-1/40 px-4 py-3 font-mono text-xs text-ink-dim sm:text-[13px]">
                    {line}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-ink-mute">
                Each claimed fix is checked against the upstream version the advisory names; a claim
                with no upstream oracle is shown as unverified, never as fixed.
              </p>
            </div>
          )}
        </motion.section>

        {/* Per-function coverage as cards with a filled bar of parameters
            exercised (true numbers only — Requirement 6.1, 6.2, 14.5). */}
        {perFunction.length > 0 && (
          <motion.section {...panel(4)} aria-labelledby="coverage-heading" className="space-y-3">
            <h2 id="coverage-heading" className="text-base font-semibold text-ink-dim">
              Coverage per function
            </h2>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {perFunction.map((f) => {
                const exercised = f.params.exercised;
                const omitted = f.params.omitted;
                const paramTotal = exercised.length + omitted.length;
                const pct = paramTotal > 0 ? Math.round((exercised.length / paramTotal) * 100) : 100;
                return (
                  <li key={f.name} className="rounded-[var(--radius-card)] border border-sky-4 bg-sky-2/50 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono text-sm text-ink-dim break-all">{f.name}</p>
                      <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${f.verified ? "bg-emerald-950/60 text-emerald-200" : "bg-amber-950/60 text-amber-200"}`}>
                        {f.verified ? "verified" : "unverified"}
                      </span>
                    </div>
                    <div className="mt-3">
                      <div
                        className="h-2 w-full overflow-hidden rounded-full bg-sky-4/60"
                        role="img"
                        aria-label={`${exercised.length} of ${paramTotal} parameters exercised`}
                      >
                        <div className="h-full rounded-full bg-emerald-500/70" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="mt-1.5 text-xs text-ink-mute">
                        {exercised.length} of {paramTotal} parameter{paramTotal === 1 ? "" : "s"} exercised
                        {omitted.length > 0 && (
                          <> · omitted <span className="text-amber-200">{omitted.join(", ")}</span></>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-ink-mute">
                        self-agreement: {f.selfAgreed ? "passed" : "failed (non-deterministic)"}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </motion.section>
        )}

        {/* Unverified surface (Requirement 7.6). */}
        {trial.unverifiedSurface.length > 0 && (
          <motion.section {...panel(5)} aria-labelledby="unverified-heading" className="space-y-3">
            <h2 id="unverified-heading" className="text-base font-semibold text-ink-dim">
              Unverified surface
            </h2>
            <ul className="space-y-2">
              {trial.unverifiedSurface.map((u) => (
                <li key={u.name} className="rounded-[var(--radius-card)] border border-sky-4 bg-sky-2/40 px-4 py-3 text-sm">
                  <span className="font-mono text-ink-dim">{u.name}</span>
                  <span className="text-ink-mute"> — {u.reason}</span>
                </li>
              ))}
            </ul>
          </motion.section>
        )}

        {/* Possessions (Requirement 7.4). */}
        <motion.section {...panel(6)} aria-labelledby="possessions-heading" className="space-y-3">
          <h2 id="possessions-heading" className="text-base font-semibold text-ink-dim">
            Possessions ({trial.possessions.length})
          </h2>
          {trial.possessions.length === 0 ? (
            <p className="text-sm text-ink-mute sm:text-base">No unexplained differences were found on the inputs that ran.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {trial.possessions.map((p, i) => (
                <li key={`${p.fn}-${i}`} className="rounded-[var(--radius-card)] border border-rose-900/50 bg-rose-950/20 p-4">
                  <p className="font-mono text-ink-dim">{p.fn}</p>
                  <p className="mt-1 text-xs text-ink-mute">
                    input: <code className="text-ink-dim">{JSON.stringify(p.input)}</code>
                  </p>
                  <p className="mt-1 text-xs text-ink-mute">
                    corpse {outcomeText(p.corpse)}; risen {outcomeText(p.risen)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </motion.section>

        {/* Exorcisms (Requirement 7.5). */}
        {trial.exorcisms.length > 0 && (
          <motion.section {...panel(7)} aria-labelledby="exorcisms-heading" className="space-y-3">
            <h2 id="exorcisms-heading" className="text-base font-semibold text-ink-dim">
              Exorcisms ({trial.exorcisms.length})
            </h2>
            <ul className="space-y-2 text-sm">
              {trial.exorcisms.map((e, i) => (
                <li key={`${e.fn}-${i}`} className="rounded-[var(--radius-card)] border border-sky-4 bg-sky-2/40 p-4">
                  <p className="font-mono text-ink-dim">{e.fn}</p>
                  <p className="mt-1 text-xs text-ink-mute">
                    input: <code className="text-ink-dim">{JSON.stringify(e.input)}</code>
                  </p>
                  <p className="mt-1 text-xs text-ink-dim">Reason: {e.reason}</p>
                </li>
              ))}
            </ul>
          </motion.section>
        )}

        {/* Ritual-backed evidence (revenant-hardening Requirement 15.11): the
            real corpse-vs-risen diff, advisory attacks, sampled inputs, every
            possession and its resolution, and exorcisms with justification —
            each traceable to record.json or ritual.json. */}
        <EvidenceSections
          panel={panel}
          evidence={evidence}
          sourceFiles={sourceFiles}
          exorcismsFromRecord={trial.exorcisms}
        />

        {/* Provenance (Requirement 7.7, 7.9, 8.1). */}
        <motion.section {...panel(8)} aria-labelledby="provenance-heading" className="space-y-3">
          <h2 id="provenance-heading" className="text-base font-semibold text-ink-dim">
            How this trial ran
          </h2>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-xs text-ink-mute sm:grid-cols-2 sm:text-[13px]">
            <dt className="text-ink-mute">Isolation</dt>
            <dd>{trial.isolation}</dd>
            <dt className="text-ink-mute">Seed</dt>
            <dd>{trial.seed}</dd>
            <dt className="text-ink-mute">Kiro CLI</dt>
            <dd>{kiroCliVersion}</dd>
            <dt className="text-ink-mute">Risen source</dt>
            <dd className="font-mono break-all text-ink-dim">{risen.source}</dd>
            <dt className="text-ink-mute">Published as</dt>
            <dd>
              {risen.publishedAs ? (
                <a
                  href={npmPackageUrl(risen.publishedAs) ?? "#"}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-risen-green underline underline-offset-2"
                >
                  {risen.publishedAs}
                </a>
              ) : (
                "not published"
              )}
            </dd>
          </dl>
          {publishedOverrides.published ? (
            <div className="mt-3 space-y-1.5">
              <p className="text-xs text-ink-mute">
                Swap it in via <code className="font-mono">package.json</code> overrides:
              </p>
              <pre className="overflow-x-auto rounded border border-ink-faint/30 bg-black/30 p-3 text-xs text-ink-dim">
                <code>{publishedOverrides.snippet}</code>
              </pre>
            </div>
          ) : null}
          <ol className="mt-2 space-y-0.5 text-xs text-ink-mute">
            {stages.map((s, i) => (
              <li key={`${s.stage}-${i}`}>
                <span className="font-mono text-ink-dim">{s.stage}</span> — {s.outcome}
              </li>
            ))}
          </ol>
        </motion.section>

        <p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md bg-sky-4 px-4 py-2 text-sm font-semibold text-ink ring-1 ring-inset ring-sky-4 transition-colors hover:bg-sky-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green sm:text-base"
          >
            ← Back to the graveyard
          </Link>
        </p>
      </main>
    </div>
  );
}

function StatTile({
  label,
  value,
  tone,
  icon,
  ring,
}: {
  label: string;
  value: number;
  tone: string;
  icon: TileIcon;
  ring: string;
}) {
  return (
    <div className={`rounded-[var(--radius-card)] border border-sky-4/60 bg-sky-1/60 p-4 ring-1 ring-inset ${ring}`}>
      <div className="flex items-center justify-between">
        <dt className="text-xs text-ink-mute">{label}</dt>
        <TileGlyph kind={icon} className={`h-4 w-4 ${tone}`} />
      </div>
      <dd className={`mt-1 font-display text-3xl font-bold tabular-nums ${tone}`}>
        <Ticker value={value} />
      </dd>
    </div>
  );
}

// --- ritual evidence (revenant-hardening Requirement 15.11) ----------------

function looseOutcomeText(o: { kind: string; [k: string]: unknown } | null): string {
  if (o === null) return "—";
  const se = sideEffectText(o.sideEffects as SideEffect[] | undefined);
  const suffix = se ? `; ${se}` : "";
  switch (o.kind) {
    case "return":
      return `${JSON.stringify(o.value)}${suffix}`;
    case "throw":
      return `throws ${String(o.errorClass)}${suffix}`;
    case "timeout":
      return "timed out";
    case "crash":
      return `crashed`;
    default:
      return o.kind;
  }
}

type PanelFn = (i?: number) => Record<string, unknown>;

function EvidenceSections({
  panel,
  evidence,
  sourceFiles,
  exorcismsFromRecord,
}: {
  panel: PanelFn;
  evidence?: TrialEvidence;
  sourceFiles: { file: string; rows: DiffRow[]; stat: { added: number; removed: number } }[];
  exorcismsFromRecord: { fn: string; input: unknown[]; reason: string }[];
}) {
  const hasDiff = sourceFiles.some((f) => f.stat.added + f.stat.removed > 0);
  const hasEvidence =
    evidence &&
    (evidence.sampledInputs.length > 0 ||
      evidence.attacks.length > 0 ||
      evidence.possessions.length > 0 ||
      evidence.exorcisms.length > 0);

  if (!hasDiff && !hasEvidence) return null;

  return (
    <>
      {hasDiff ? (
        <motion.section {...panel(6)} aria-labelledby="diff-heading" className="space-y-3">
          <h2 id="diff-heading" className="text-base font-semibold text-ink-dim">
            Corpse vs risen source
          </h2>
          {sourceFiles
            .filter((f) => f.stat.added + f.stat.removed > 0)
            .map((f) => (
              <details key={f.file} className="rounded-[var(--radius-card)] border border-sky-4/60 bg-sky-1/60">
                <summary className="cursor-pointer px-4 py-2.5 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green">
                  <span className="font-mono">{f.file}</span>{" "}
                  <span className="text-emerald-300">+{f.stat.added}</span>{" "}
                  <span className="text-rose-300">−{f.stat.removed}</span>
                </summary>
                <pre className="overflow-x-auto border-t border-sky-4/60 p-3 text-xs leading-relaxed">
                  <code>
                    {f.rows.map((r, i) => (
                      <span
                        key={i}
                        className={`block whitespace-pre ${
                          r.kind === "add"
                            ? "bg-emerald-950/40 text-emerald-200"
                            : r.kind === "del"
                              ? "bg-rose-950/40 text-rose-200"
                              : "text-ink-mute"
                        }`}
                      >
                        {r.kind === "add" ? "+ " : r.kind === "del" ? "− " : "  "}
                        {r.text || " "}
                      </span>
                    ))}
                  </code>
                </pre>
              </details>
            ))}
        </motion.section>
      ) : null}

      {evidence && evidence.attacks.length > 0 ? (
        <motion.section {...panel(6)} aria-labelledby="attacks-heading" className="space-y-3">
          <h2 id="attacks-heading" className="text-base font-semibold text-ink-dim">
            Advisory attacks
          </h2>
          <p className="text-xs text-ink-mute">
            Each attack input and the three outcomes measured by the trial:
            corpse (vulnerable), the upstream fixed version, and risen.
          </p>
          <div className="overflow-x-auto rounded-[var(--radius-card)] border border-sky-4/60">
            <table className="w-full text-left text-xs">
              <thead className="bg-sky-3/60 text-ink-mute">
                <tr>
                  <th className="px-3 py-2">advisory</th>
                  <th className="px-3 py-2">attack input</th>
                  <th className="px-3 py-2 text-rose-300">corpse</th>
                  <th className="px-3 py-2 text-ink-dim">upstream</th>
                  <th className="px-3 py-2 text-emerald-300">risen</th>
                </tr>
              </thead>
              <tbody>
                {evidence.attacks.slice(0, 40).map((a, i) => (
                  <tr key={i} className="border-t border-sky-4/40 font-mono">
                    <td className="px-3 py-1.5 text-ink-mute">{a.id}</td>
                    <td className="px-3 py-1.5 text-ink-dim">{JSON.stringify(a.input).slice(1, -1)}</td>
                    <td className="px-3 py-1.5 text-rose-200">{looseOutcomeText(a.corpse)}</td>
                    <td className="px-3 py-1.5 text-ink-dim">{looseOutcomeText(a.upstream)}</td>
                    <td className="px-3 py-1.5 text-emerald-200">{looseOutcomeText(a.risen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {evidence.attacks.length > 40 ? (
            <p className="text-xs text-ink-mute">Showing 40 of {evidence.attacks.length} recorded attacks.</p>
          ) : null}
        </motion.section>
      ) : null}

      {evidence && evidence.sampledInputs.length > 0 ? (
        <motion.section {...panel(7)} aria-labelledby="sampled-heading" className="space-y-3">
          <h2 id="sampled-heading" className="text-base font-semibold text-ink-dim">
            Sampled trial inputs
          </h2>
          <p className="text-xs text-ink-mute">
            A sample of the real inputs run through both packages
            {evidence.sampled ? " (the full run was sampled; the totals above are the true totals)" : ""}.
          </p>
          <div className="overflow-x-auto rounded-[var(--radius-card)] border border-sky-4/60">
            <table className="w-full text-left text-xs">
              <thead className="bg-sky-3/60 text-ink-mute">
                <tr>
                  <th className="px-3 py-2">function</th>
                  <th className="px-3 py-2">input</th>
                  <th className="px-3 py-2 text-rose-300">corpse</th>
                  <th className="px-3 py-2 text-emerald-300">risen</th>
                  <th className="px-3 py-2">=</th>
                </tr>
              </thead>
              <tbody>
                {evidence.sampledInputs.slice(0, 60).map((s, i) => (
                  <tr key={i} className="border-t border-sky-4/40 font-mono">
                    <td className="px-3 py-1.5 text-ink">{s.fn}</td>
                    <td className="px-3 py-1.5 text-ink-dim">{JSON.stringify(s.input).slice(1, -1)}</td>
                    <td className="px-3 py-1.5 text-ink-dim">{looseOutcomeText(s.corpse)}</td>
                    <td className="px-3 py-1.5 text-ink-dim">{looseOutcomeText(s.risen)}</td>
                    <td className={`px-3 py-1.5 ${s.agree ? "text-emerald-300" : "text-rose-300"}`}>
                      {s.agree ? "agree" : "differ"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {evidence.sampledInputs.length > 60 ? (
            <p className="text-xs text-ink-mute">Showing 60 of {evidence.sampledInputs.length} sampled inputs.</p>
          ) : null}
        </motion.section>
      ) : null}

      {evidence && evidence.possessions.length > 0 ? (
        <motion.section {...panel(7)} aria-labelledby="poss-heading" className="space-y-3">
          <h2 id="poss-heading" className="text-base font-semibold text-ink-dim">
            Every possession found, and how it was resolved
          </h2>
          <ul className="space-y-2">
            {evidence.possessions.map((p, i) => (
              <li key={i} className="rounded-[var(--radius-card)] border border-rose-800/50 bg-rose-950/20 p-3 text-xs">
                <p className="font-mono text-ink">
                  {p.fn}({JSON.stringify(p.input).slice(1, -1)})
                </p>
                <p className="text-rose-200">corpse: {looseOutcomeText(p.corpse)}</p>
                <p className="text-rose-200">risen: {looseOutcomeText(p.risen)}</p>
                <p className="mt-1 text-ink-mute">{possessionResolution(p)}</p>
              </li>
            ))}
          </ul>
        </motion.section>
      ) : null}

      {evidence && evidence.exorcisms.length > 0 ? (
        <motion.section {...panel(8)} aria-labelledby="exor-heading" className="space-y-3">
          <h2 id="exor-heading" className="text-base font-semibold text-ink-dim">
            Exorcisms and their justification
          </h2>
          <ul className="space-y-2">
            {evidence.exorcisms.map((e, i) => (
              <li key={i} className="rounded-[var(--radius-card)] border border-amber-800/40 bg-amber-950/10 p-3 text-xs">
                <p className="font-mono text-ink">{e.fn}</p>
                <p className="text-ink-dim">{e.reason}</p>
                <p className="mt-1 text-ink-mute">
                  {e.advisoryId
                    ? `Justified by advisory ${e.advisoryId}.`
                    : "No advisory id named in the reason."}
                </p>
              </li>
            ))}
          </ul>
        </motion.section>
      ) : exorcismsFromRecord.length > 0 && (!evidence || evidence.exorcisms.length === 0) ? (
        <motion.section {...panel(8)} aria-labelledby="exor-heading" className="space-y-3">
          <h2 id="exor-heading" className="text-base font-semibold text-ink-dim">
            Exorcisms
          </h2>
          <ul className="space-y-2">
            {exorcismsFromRecord.map((e, i) => (
              <li key={i} className="rounded-[var(--radius-card)] border border-amber-800/40 bg-amber-950/10 p-3 text-xs">
                <p className="font-mono text-ink">{e.fn}</p>
                <p className="text-ink-dim">{e.reason}</p>
              </li>
            ))}
          </ul>
        </motion.section>
      ) : null}
    </>
  );
}
