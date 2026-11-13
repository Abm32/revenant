"use client";

// TrialReport: the honest old-vs-new equivalence report for one resurrection
// (task 12.2; hardening task 15.7).
// Contract: Requirements 7.8, 4.6 in .kiro/specs/revenant-core/requirements.md,
// Requirements 6, 10, 11 in .kiro/specs/revenant-hardening/requirements.md, and
// Requirement 14.5 (animated cards, number tickers, corpse-vs-risen comparison,
// entrance choreography).
//
// HONESTY (unchanged): partial verification is NEVER presented as full
// equivalence; open advisories and per-advisory oracle dispositions are shown
// as text; the isolation level is stated. The redesign only adds motion
// (transform/opacity, reduced-motion safe) and number tickers whose final
// values are the true counts in the record.

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import type { CryptRecord } from "@/lib/crypt";
import type { Outcome } from "@/lib/trial/types";
import { trialCoverage } from "@/lib/presentation";
import { Ticker } from "./Ticker";

function outcomeText(o: Outcome): string {
  switch (o.kind) {
    case "return":
      return `returned ${JSON.stringify(o.value)}`;
    case "throw":
      return `threw ${o.errorClass}: ${o.message}`;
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

/** Entrance choreography: a short staggered fade-up per panel, transform/opacity
 *  only, skipped entirely under reduced motion (Requirement 14.5, 14.7). */
function usePanel() {
  const reduce = useReducedMotion();
  return (i: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 16 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.35, delay: Math.min(i, 8) * 0.06 },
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
}

export function TrialReport({ record, claim, advState, openAdvisories, oracleLines }: TrialReportProps) {
  const { corpse, risen, status, trial, stages, kiroCliVersion } = record;
  const coverage = trialCoverage(trial.functionsVerified, trial.functionsUnverified);
  const { verified, unverified, total: totalSurface } = coverage;

  const perFunction = trial.coverage?.perFunction ?? [];

  const panel = usePanel();

  return (
    <div className="space-y-8">
      <motion.header {...panel(0)} className="space-y-2">
        <p className="text-xs uppercase tracking-[0.3em] text-ember/80">Trial report</p>
        <h1 className="font-display text-3xl font-bold tracking-wide text-ink break-all">
          <span className="font-mono">{corpse.name}</span>
          <span className="font-mono text-ink-mute">@{corpse.version}</span>
        </h1>
        <p className="text-sm text-ink-mute">
          Status: <span className="font-semibold text-ink-dim">{status}</span> — {STATUS_MEANING[status]}.
        </p>
      </motion.header>

      {/* Animated stat cards with number tickers (Requirement 14.5). Each figure
          is a true count from the record. */}
      <motion.section
        {...panel(1)}
        aria-labelledby="verification-heading"
        className="rounded-[var(--radius-card)] border border-sky-4/70 bg-sky-2/60 p-4"
      >
        <h2 id="verification-heading" className="text-sm font-semibold text-ink-dim">
          What was verified
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          <StatTile label="Verified" value={verified} tone="text-emerald-300" />
          <StatTile label="Unverified" value={unverified} tone="text-amber-300" />
          <StatTile label="Inputs run" value={trial.inputsRun} tone="text-ink" />
          <StatTile label="Possessions" value={trial.possessions.length} tone="text-rose-300" />
          <StatTile label="Exorcisms" value={trial.exorcisms.length} tone="text-ink-dim" />
        </dl>

        {claim === "full" ? (
          <p className="mt-4 rounded border border-emerald-900/50 bg-emerald-950/30 p-3 text-sm text-emerald-100">
            All {verified} exported function{verified === 1 ? "" : "s"} reachable from the
            corpse&rsquo;s entry point were exercised with every parameter, and agreed with the
            corpse. This is full equivalence over the discovered surface.
          </p>
        ) : claim === "unknown" ? (
          <p className="mt-4 rounded border border-sky-4 bg-sky-1/60 p-3 text-sm text-ink-dim">
            Coverage for this resurrection is <span className="font-semibold">unknown</span>: the
            record predates per-parameter coverage reporting. It is <span className="font-semibold">not</span>{" "}
            a claim of full equivalence.
          </p>
        ) : (
          <p className="mt-4 rounded border border-amber-900/50 bg-amber-950/30 p-3 text-sm text-amber-100">
            This is <span className="font-semibold">partial coverage</span>: {verified} of{" "}
            {totalSurface} function{totalSurface === 1 ? "" : "s"}{" "}
            {verified === totalSurface
              ? "were verified but at least one parameter was omitted"
              : `could be exercised, leaving ${unverified} unverified`}
            . This is <span className="font-semibold">not</span> a claim of full equivalence.
          </p>
        )}
      </motion.section>

      {/* Corpse-vs-risen comparison, presented side by side (Requirement 14.5). */}
      <motion.section
        {...panel(2)}
        aria-labelledby="compare-heading"
        className="space-y-2"
      >
        <h2 id="compare-heading" className="text-sm font-semibold text-ink-dim">
          Corpse vs risen
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-[var(--radius-card)] border border-rose-900/50 bg-rose-950/15 p-4">
            <p className="text-xs uppercase tracking-wide text-rose-200">Corpse</p>
            <p className="mt-1 font-mono text-sm text-ink-dim break-all">
              {corpse.name}@{corpse.version}
            </p>
            <p className="mt-2 text-xs text-ink-mute">
              The original, abandoned version — the behaviour every input is compared against.
            </p>
          </div>
          <div className="rounded-[var(--radius-card)] border border-emerald-900/50 bg-emerald-950/15 p-4">
            <p className="text-xs uppercase tracking-wide text-emerald-200">Risen</p>
            <p className="mt-1 font-mono text-sm text-ink-dim break-all">{risen.source}</p>
            <p className="mt-2 text-xs text-ink-mute">
              {trial.possessions.length === 0
                ? "Agreed with the corpse on every input that ran."
                : `Diverged on ${trial.possessions.length} input${trial.possessions.length === 1 ? "" : "s"} (see possessions below).`}
            </p>
          </div>
        </div>
      </motion.section>

      {/* Advisory accounting (Requirement 10.8). */}
      <motion.section
        {...panel(3)}
        aria-labelledby="advisories-heading"
        className="rounded-[var(--radius-card)] border border-sky-4/70 bg-sky-2/60 p-4"
      >
        <h2 id="advisories-heading" className="text-sm font-semibold text-ink-dim">
          Advisories
        </h2>
        {advState === "clear" ? (
          <p className="mt-2 text-sm text-emerald-200">
            Every advisory carried into this resurrection is accounted for as fixed.
          </p>
        ) : advState === "unknown" ? (
          <p className="mt-2 text-sm text-ink-dim">
            Advisory accounting is <span className="font-semibold">unknown</span> for this record
            {openAdvisories.length > 0 ? `: ${openAdvisories[0]}` : ""}. This is{" "}
            <span className="font-semibold">not</span> a claim that there are none.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-rose-200">
              This resurrection still carries {openAdvisories.length} open advisor
              {openAdvisories.length === 1 ? "y" : "ies"}; it is never publishable.
            </p>
            <ul className="mt-2 space-y-1 text-sm text-ink-dim">
              {openAdvisories.map((line, i) => (
                <li key={i} className="rounded border border-rose-900/50 bg-rose-950/20 px-3 py-2 font-mono text-xs">
                  {line}
                </li>
              ))}
            </ul>
          </>
        )}
        {oracleLines.length > 0 && (
          <div className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-mute">
              Fix check against upstream
            </h3>
            <ul className="mt-2 space-y-1 text-sm text-ink-dim">
              {oracleLines.map((line, i) => (
                <li key={i} className="rounded border border-sky-4 bg-sky-1/40 px-3 py-2 font-mono text-xs">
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

      {/* Per-function / per-parameter coverage (Requirement 6.1, 6.2). */}
      {perFunction.length > 0 && (
        <motion.section {...panel(4)} aria-labelledby="coverage-heading" className="space-y-2">
          <h2 id="coverage-heading" className="text-sm font-semibold text-ink-dim">
            Coverage per function
          </h2>
          <ul className="space-y-1 text-sm text-ink-dim">
            {perFunction.map((f) => {
              const exercised = f.params.exercised;
              const omitted = f.params.omitted;
              return (
                <li key={f.name} className="rounded border border-sky-4 bg-sky-2/40 px-3 py-2">
                  <p className="font-mono text-ink-dim">
                    {f.name}{" "}
                    <span className={f.verified ? "text-emerald-300" : "text-amber-300"}>
                      {f.verified ? "verified" : "unverified"}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-ink-mute">
                    self-agreement: {f.selfAgreed ? "passed" : "failed (non-deterministic)"}
                  </p>
                  <p className="mt-1 text-xs text-ink-mute">
                    parameters exercised:{" "}
                    <span className="text-ink-dim">
                      {exercised.length > 0 ? exercised.join(", ") : "none"}
                    </span>
                    {omitted.length > 0 && (
                      <>
                        {" "}· omitted: <span className="text-amber-200">{omitted.join(", ")}</span>
                      </>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        </motion.section>
      )}

      {/* Unverified surface (Requirement 7.6). */}
      {trial.unverifiedSurface.length > 0 && (
        <motion.section {...panel(5)} aria-labelledby="unverified-heading" className="space-y-2">
          <h2 id="unverified-heading" className="text-sm font-semibold text-ink-dim">
            Unverified surface
          </h2>
          <ul className="space-y-1 text-sm text-ink-dim">
            {trial.unverifiedSurface.map((u) => (
              <li key={u.name} className="rounded border border-sky-4 bg-sky-2/40 px-3 py-2">
                <span className="font-mono text-ink-dim">{u.name}</span>
                <span className="text-ink-mute"> — {u.reason}</span>
              </li>
            ))}
          </ul>
        </motion.section>
      )}

      {/* Possessions (Requirement 7.4). */}
      <motion.section {...panel(6)} aria-labelledby="possessions-heading" className="space-y-2">
        <h2 id="possessions-heading" className="text-sm font-semibold text-ink-dim">
          Possessions ({trial.possessions.length})
        </h2>
        {trial.possessions.length === 0 ? (
          <p className="text-sm text-ink-mute">No unexplained differences were found on the inputs that ran.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {trial.possessions.map((p, i) => (
              <li key={`${p.fn}-${i}`} className="rounded border border-rose-900/50 bg-rose-950/20 p-3">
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
        <motion.section {...panel(7)} aria-labelledby="exorcisms-heading" className="space-y-2">
          <h2 id="exorcisms-heading" className="text-sm font-semibold text-ink-dim">
            Exorcisms ({trial.exorcisms.length})
          </h2>
          <ul className="space-y-2 text-sm">
            {trial.exorcisms.map((e, i) => (
              <li key={`${e.fn}-${i}`} className="rounded border border-sky-4 bg-sky-2/40 p-3">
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

      {/* Provenance (Requirement 7.7, 7.9, 8.1). */}
      <motion.section {...panel(8)} aria-labelledby="provenance-heading" className="space-y-2">
        <h2 id="provenance-heading" className="text-sm font-semibold text-ink-dim">
          How this trial ran
        </h2>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-xs text-ink-mute sm:grid-cols-2">
          <dt className="text-ink-mute">Isolation</dt>
          <dd>{trial.isolation}</dd>
          <dt className="text-ink-mute">Seed</dt>
          <dd>{trial.seed}</dd>
          <dt className="text-ink-mute">Kiro CLI</dt>
          <dd>{kiroCliVersion}</dd>
          <dt className="text-ink-mute">Risen source</dt>
          <dd className="font-mono break-all text-ink-dim">{risen.source}</dd>
          <dt className="text-ink-mute">Published as</dt>
          <dd>{risen.publishedAs ?? "not published"}</dd>
        </dl>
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
          className="inline-flex items-center gap-1 rounded bg-sky-4 px-3 py-1.5 text-sm font-semibold text-ink ring-1 ring-inset ring-sky-4 hover:bg-sky-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-risen-green"
        >
          ← Back to the graveyard
        </Link>
      </p>
    </div>
  );
}

function StatTile({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-sky-4/60 bg-sky-1/60 px-3 py-2">
      <dt className="text-xs text-ink-mute">{label}</dt>
      <dd className={`mt-0.5 font-display text-2xl font-bold tabular-nums ${tone}`}>
        <Ticker value={value} />
      </dd>
    </div>
  );
}
