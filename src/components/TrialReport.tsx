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
import { recordEquivalence, recordAdvisoryState } from "@/lib/crypt";
import { openAdvisoryLines } from "@/lib/advisories";
import { oracleDispositionLine } from "@/lib/oracle";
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
  risen: "every exercised function agreed with the corpse and every carried advisory is fixed",
  possessed: "at least one unexplained difference was found",
  "open-advisory": "a known advisory it carries is not fixed, or advisory data was unavailable; never publishable",
  failed: "a stage failed before a trial could complete",
};

export interface TrialReportProps {
  record: CryptRecord;
}

export function TrialReport({ record }: TrialReportProps) {
  const { corpse, risen, status, trial, stages, kiroCliVersion } = record;
  const coverage = trialCoverage(trial.functionsVerified, trial.functionsUnverified);
  const { verified, unverified, total: totalSurface } = coverage;

  // The equivalence claim is derived purely from the record's coverage
  // (revenant-hardening Requirement 6.3, 6.4, 6.6): only `"full"` may be
  // presented as full equivalence. A record written before this spec has no
  // coverage and so is `"unknown"` — never full. This is the single gate the
  // view uses so partial (or coverage-unknown) results are never dressed up as
  // full equivalence.
  const claim = recordEquivalence(record);
  const perFunction = trial.coverage?.perFunction ?? [];

  // Advisory accounting (revenant-hardening Requirement 10.8): the open
  // advisories are shown as text so no advisory state lives only in imagery. A
  // record with no accounting (pre-hardening) is shown as "unknown", never
  // implying it is clear.
  const advState = recordAdvisoryState(record);
  const openAdvisories = trial.advisoryAccounting
    ? openAdvisoryLines(trial.advisoryAccounting)
    : [];

  // Per-advisory oracle disposition in plain words (revenant-hardening
  // Requirement 11.9): "fixed (checked against upstream …)", "open — still
  // vulnerable on N input(s)", or "fix claimed but unverified". Never shows
  // "fixed" for a claim that was not checked against an oracle.
  const oracleLines = (trial.oracleResults ?? []).map(oracleDispositionLine);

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

        {claim === "full" ? (
          <p className="mt-4 rounded border border-emerald-900/50 bg-emerald-950/30 p-3 text-sm text-emerald-100">
            All {verified} exported function{verified === 1 ? "" : "s"} reachable from the
            corpse&rsquo;s entry point were exercised with every parameter, and agreed with the
            corpse. This is full equivalence over the discovered surface.
          </p>
        ) : claim === "unknown" ? (
          <p className="mt-4 rounded border border-stone-700 bg-stone-900/60 p-3 text-sm text-stone-200">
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
      </section>

      {/* Advisory accounting (revenant-hardening Requirement 10.8): the open
          (not-fixed or unknown) advisories this resurrection still carries,
          shown as text. A clear record states so; an unknown record never
          implies it is clear. */}
      <section
        aria-labelledby="advisories-heading"
        className="rounded-md border border-stone-800 bg-stone-900/50 p-4"
      >
        <h2 id="advisories-heading" className="text-sm font-semibold text-stone-200">
          Advisories
        </h2>
        {advState === "clear" ? (
          <p className="mt-2 text-sm text-emerald-200">
            Every advisory carried into this resurrection is accounted for as fixed.
          </p>
        ) : advState === "unknown" ? (
          <p className="mt-2 text-sm text-stone-300">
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
            <ul className="mt-2 space-y-1 text-sm text-stone-300">
              {openAdvisories.map((line, i) => (
                <li
                  key={i}
                  className="rounded border border-rose-900/50 bg-rose-950/20 px-3 py-2 font-mono text-xs"
                >
                  {line}
                </li>
              ))}
            </ul>
          </>
        )}
        {oracleLines.length > 0 && (
          <div className="mt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Fix check against upstream
            </h3>
            <ul className="mt-2 space-y-1 text-sm text-stone-300">
              {oracleLines.map((line, i) => (
                <li
                  key={i}
                  className="rounded border border-stone-800 bg-stone-950/40 px-3 py-2 font-mono text-xs"
                >
                  {line}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-stone-500">
              Each claimed fix is checked against the upstream version the advisory names; a claim
              with no upstream oracle is shown as unverified, never as fixed.
            </p>
          </div>
        )}
      </section>

      {/* Per-function / per-parameter coverage (revenant-hardening Requirement
          6.1, 6.2). Present only when the record carries coverage; pre-hardening
          records omit this section and are framed as coverage-unknown above.
          Every encoding here is text: verified/self-agreed status and the exact
          parameter indices exercised vs omitted, so partial coverage is legible
          and never rounded up (Requirement 6.3). */}
      {perFunction.length > 0 && (
        <section aria-labelledby="coverage-heading" className="space-y-2">
          <h2 id="coverage-heading" className="text-sm font-semibold text-stone-200">
            Coverage per function
          </h2>
          <ul className="space-y-1 text-sm text-stone-300">
            {perFunction.map((f) => {
              const exercised = f.params.exercised;
              const omitted = f.params.omitted;
              return (
                <li
                  key={f.name}
                  className="rounded border border-stone-800 bg-stone-900/40 px-3 py-2"
                >
                  <p className="font-mono text-stone-200">
                    {f.name}{" "}
                    <span className={f.verified ? "text-emerald-300" : "text-amber-300"}>
                      {f.verified ? "verified" : "unverified"}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-stone-400">
                    self-agreement: {f.selfAgreed ? "passed" : "failed (non-deterministic)"}
                  </p>
                  <p className="mt-1 text-xs text-stone-400">
                    parameters exercised:{" "}
                    <span className="text-stone-300">
                      {exercised.length > 0 ? exercised.join(", ") : "none"}
                    </span>
                    {omitted.length > 0 && (
                      <>
                        {" "}· omitted:{" "}
                        <span className="text-amber-200">{omitted.join(", ")}</span>
                      </>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      )}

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
