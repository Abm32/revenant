// TrialReport: the honest old-vs-new equivalence report for one resurrection
// (task 12.2).
// Contract: Requirements 7.8, 4.6 in .kiro/specs/revenant-core/requirements.md
// and the "UI components" / "Trial harness" sections of
// .kiro/specs/revenant-core/design.md.
//
// The report states, prominently and without rounding up, how much of the
// corpse's surface was actually exercised: verified function count beside the
// unverified count, each unverified function named with its reason
// (Requirement 7.6). Partial verification is NEVER presented as full
// equivalence (.kiro/steering/product.md core promise). Possessions (unexplained
// differences) and exorcisms (declared, justified differences) are listed with
// their detail (Requirement 7.4, 7.5). The isolation level the trial applied is
// stated (Requirement 7.7).
//
// Styling stays the restrained night graveyard: muted stone, one accent, no
// cartoon imagery; every status word is text, not colour alone (Requirement
// 4.3).

import Link from "next/link";
import type { CryptRecord } from "@/lib/crypt";
import type { Outcome } from "@/lib/trial/types";
import { trialCoverage } from "@/lib/presentation";

/** Human phrasing for a single call outcome in a possession row. */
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

/** Status word plus its plain meaning, shown as text (never colour alone). */
const STATUS_MEANING: Record<CryptRecord["status"], string> = {
  risen: "every exercised function agreed with the corpse",
  possessed: "at least one unexplained difference was found",
  failed: "a stage failed before a trial could complete",
};

export interface TrialReportProps {
  record: CryptRecord;
}

export function TrialReport({ record }: TrialReportProps) {
  const { corpse, risen, status, trial, stages, kiroCliVersion } = record;
  const coverage = trialCoverage(trial.functionsVerified, trial.functionsUnverified);
  const { verified, unverified, total: totalSurface, fullyVerified } = coverage;

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <p className="text-xs uppercase tracking-wide text-stone-500">Trial report</p>
        <h1 className="font-mono text-2xl font-semibold text-stone-100 break-all">
          {corpse.name}
          <span className="text-stone-400">@{corpse.version}</span>
        </h1>
        <p className="text-sm text-stone-400">
          Status:{" "}
          <span className="font-semibold text-stone-200">{status}</span> —{" "}
          {STATUS_MEANING[status]}.
        </p>
      </header>

      {/* Verification honesty panel: verified vs unverified side by side, with
          an explicit statement whenever the surface is only partly covered.
          This is the core promise — partial verification is never dressed up as
          full equivalence. */}
      <section
        aria-labelledby="verification-heading"
        className="rounded-md border border-stone-800 bg-stone-900/50 p-4"
      >
        <h2 id="verification-heading" className="text-sm font-semibold text-stone-200">
          What was verified
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-stone-500">Verified</dt>
            <dd className="text-lg font-semibold text-emerald-300">{verified}</dd>
          </div>
          <div>
            <dt className="text-stone-500">Unverified</dt>
            <dd className="text-lg font-semibold text-amber-300">{unverified}</dd>
          </div>
          <div>
            <dt className="text-stone-500">Inputs run</dt>
            <dd className="text-lg font-semibold text-stone-200">
              {trial.inputsRun.toLocaleString("en-US")}
            </dd>
          </div>
          <div>
            <dt className="text-stone-500">Possessions</dt>
            <dd className="text-lg font-semibold text-stone-200">
              {trial.possessions.length}
            </dd>
          </div>
        </dl>

        {fullyVerified ? (
          <p className="mt-4 rounded border border-emerald-900/50 bg-emerald-950/30 p-3 text-sm text-emerald-100">
            All {verified} exported function{verified === 1 ? "" : "s"} reachable from the
            corpse&rsquo;s entry point were exercised and agreed with the corpse.
          </p>
        ) : (
          <p className="mt-4 rounded border border-amber-900/50 bg-amber-950/30 p-3 text-sm text-amber-100">
            Only {verified} of {totalSurface} function{totalSurface === 1 ? "" : "s"} could be
            exercised. The remaining {unverified} {unverified === 1 ? "is" : "are"} unverified:
            this is <span className="font-semibold">not</span> a claim of full equivalence.
          </p>
        )}
      </section>

      {/* Unverified surface: each export that could not be exercised, named with
          its reason (Requirement 7.6). */}
      {trial.unverifiedSurface.length > 0 && (
        <section aria-labelledby="unverified-heading" className="space-y-2">
          <h2 id="unverified-heading" className="text-sm font-semibold text-stone-200">
            Unverified surface
          </h2>
          <ul className="space-y-1 text-sm text-stone-300">
            {trial.unverifiedSurface.map((u) => (
              <li
                key={u.name}
                className="rounded border border-stone-800 bg-stone-900/40 px-3 py-2"
              >
                <span className="font-mono text-stone-200">{u.name}</span>
                <span className="text-stone-500"> — {u.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Possessions: unexplained differences, with the shrunk input and both
          outcomes (Requirement 7.4). */}
      <section aria-labelledby="possessions-heading" className="space-y-2">
        <h2 id="possessions-heading" className="text-sm font-semibold text-stone-200">
          Possessions ({trial.possessions.length})
        </h2>
        {trial.possessions.length === 0 ? (
          <p className="text-sm text-stone-400">
            No unexplained differences were found on the inputs that ran.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {trial.possessions.map((p, i) => (
              <li
                key={`${p.fn}-${i}`}
                className="rounded border border-rose-900/50 bg-rose-950/20 p-3"
              >
                <p className="font-mono text-stone-200">{p.fn}</p>
                <p className="mt-1 text-xs text-stone-400">
                  input: <code className="text-stone-300">{JSON.stringify(p.input)}</code>
                </p>
                <p className="mt-1 text-xs text-stone-400">
                  corpse {outcomeText(p.corpse)}; risen {outcomeText(p.risen)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Exorcisms: declared, justified differences (Requirement 7.5). */}
      {trial.exorcisms.length > 0 && (
        <section aria-labelledby="exorcisms-heading" className="space-y-2">
          <h2 id="exorcisms-heading" className="text-sm font-semibold text-stone-200">
            Exorcisms ({trial.exorcisms.length})
          </h2>
          <ul className="space-y-2 text-sm">
            {trial.exorcisms.map((e, i) => (
              <li
                key={`${e.fn}-${i}`}
                className="rounded border border-stone-800 bg-stone-900/40 p-3"
              >
                <p className="font-mono text-stone-200">{e.fn}</p>
                <p className="mt-1 text-xs text-stone-400">
                  input: <code className="text-stone-300">{JSON.stringify(e.input)}</code>
                </p>
                <p className="mt-1 text-xs text-stone-300">Reason: {e.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Provenance: seed, isolation level, stages, kiro version — so the report
          is reproducible and honest about how the code was run (Requirement
          7.7, 7.9, 8.1). */}
      <section aria-labelledby="provenance-heading" className="space-y-2">
        <h2 id="provenance-heading" className="text-sm font-semibold text-stone-200">
          How this trial ran
        </h2>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-xs text-stone-400 sm:grid-cols-2">
          <dt className="text-stone-500">Isolation</dt>
          <dd>{trial.isolation}</dd>
          <dt className="text-stone-500">Seed</dt>
          <dd>{trial.seed}</dd>
          <dt className="text-stone-500">Kiro CLI</dt>
          <dd>{kiroCliVersion}</dd>
          <dt className="text-stone-500">Risen source</dt>
          <dd className="font-mono break-all text-stone-300">{risen.source}</dd>
          <dt className="text-stone-500">Published as</dt>
          <dd>{risen.publishedAs ?? "not published"}</dd>
        </dl>
        <ol className="mt-2 space-y-0.5 text-xs text-stone-400">
          {stages.map((s, i) => (
            <li key={`${s.stage}-${i}`}>
              <span className="font-mono text-stone-300">{s.stage}</span> — {s.outcome}
            </li>
          ))}
        </ol>
      </section>

      <p>
        <Link
          href="/"
          className="inline-flex items-center gap-1 rounded bg-stone-800 px-3 py-1.5 text-sm font-semibold text-stone-100 ring-1 ring-inset ring-stone-600/50 hover:bg-stone-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
        >
          ← Back to the graveyard
        </Link>
      </p>
    </div>
  );
}
