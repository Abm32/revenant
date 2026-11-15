// The crypt index: /crypt (revenant-hardening Requirement 15.13). A server
// component that lists every committed resurrection record — read at build time
// (there is no database — .kiro/steering/tech.md) — with its status, functions
// verified, inputs run, advisories fixed, and links to its ritual and trial
// report. Linked from the site header.

import type { Metadata } from "next";
import Link from "next/link";
import { loadCryptRecords, loadRitualLog, recordEquivalence } from "@/lib/crypt";
import { advisoriesClear } from "@/lib/advisories";
import { npmPackageUrl } from "@/lib/presentation";

export const metadata: Metadata = { title: "The crypt — Revenant" };

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-risen-green rounded";

const STATUS_LABEL: Record<string, string> = {
  risen: "RISEN",
  possessed: "POSSESSED",
  "open-advisory": "UNPUBLISHABLE",
  failed: "FAILED",
};

export default function CryptPage() {
  const records = loadCryptRecords();
  const rows = records.map((r) => {
    const acc = r.trial.advisoryAccounting;
    const advisoriesFixed =
      acc && acc.known ? acc.dispositions.filter((d) => d.status === "fixed").length : 0;
    const advisoriesTotal = acc && acc.known ? acc.dispositions.length : 0;
    return {
      name: r.corpse.name,
      version: r.corpse.version,
      status: r.status,
      equivalence: recordEquivalence(r),
      functionsVerified: r.trial.functionsVerified,
      functionsUnverified: r.trial.functionsUnverified,
      inputsRun: r.trial.inputsRun,
      advisoriesFixed,
      advisoriesTotal,
      advisoriesClear: acc ? advisoriesClear(acc) : false,
      possessions: r.trial.possessions.length,
      exorcisms: r.trial.exorcisms.length,
      publishedAs: r.risen.publishedAs,
      hasRitual: loadRitualLog(r.corpse.name, r.corpse.version) !== null,
    };
  });

  return (
    <div className="min-h-screen bg-sky-1 text-ink">
      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-8">
        <h1 className="font-display text-4xl font-bold">The crypt</h1>
        <p className="mt-2 max-w-prose text-ink-dim">
          Every package Revenant has raised, with the proof. Each resurrection
          ran locally with Kiro CLI; the figures here are read from the
          committed records.
        </p>

        {rows.length === 0 ? (
          <p className="mt-10 text-ink-mute">The crypt is empty.</p>
        ) : (
          <ul className="mt-8 grid gap-4 sm:grid-cols-2">
            {rows.map((row) => {
              const href = `${encodeURIComponent(row.name)}/${encodeURIComponent(row.version)}`;
              return (
                <li
                  key={`${row.name}@${row.version}`}
                  className="rounded-2xl border border-sky-4 bg-sky-2/60 p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="font-mono text-lg font-semibold text-ink">
                      {row.name}
                      <span className="text-ink-mute">@{row.version}</span>
                    </h2>
                    {/* Verdict seal — same stamp language as the ritual Rise
                        act and the trial report (border-2, uppercase, tracked).
                        Reads the record status verbatim. */}
                    <span
                      className={`shrink-0 rounded-lg border-2 px-3 py-1 font-display text-xs font-bold uppercase tracking-[0.2em] ${
                        row.status === "risen"
                          ? "border-risen-green/60 bg-risen-green/10 text-risen-green"
                          : "border-edge-dead/60 bg-edge-dead/15 text-edge-dead"
                      }`}
                    >
                      {STATUS_LABEL[row.status] ?? row.status}
                    </span>
                  </div>

                  <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
                    <div>
                      <dt className="text-ink-mute">Functions verified</dt>
                      <dd className="font-mono text-ink">
                        {row.functionsVerified}
                        <span className="text-ink-mute">
                          /{row.functionsVerified + row.functionsUnverified}
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-mute">Inputs run</dt>
                      <dd className="font-mono text-ink">{row.inputsRun}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-mute">Advisories fixed</dt>
                      <dd className="font-mono text-ink">
                        {row.advisoriesFixed}
                        <span className="text-ink-mute">/{row.advisoriesTotal}</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-mute">Possessions</dt>
                      <dd className="font-mono text-ink">{row.possessions}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-mute">Exorcisms</dt>
                      <dd className="font-mono text-ink">{row.exorcisms}</dd>
                    </div>
                  </dl>

                  <p className="mt-2 text-xs text-ink-mute">
                    {row.equivalence === "full"
                      ? "Full equivalence: every function verified, every parameter exercised."
                      : row.equivalence === "partial"
                        ? "Partial coverage: some function unverified or some parameter omitted."
                        : "Coverage unknown for this record."}
                  </p>

                  {row.publishedAs ? (
                    <p className="mt-2 text-xs text-ink-mute">
                      Published as{" "}
                      <a
                        href={npmPackageUrl(row.publishedAs) ?? "#"}
                        target="_blank"
                        rel="noreferrer"
                        className={`font-mono text-risen-green underline ${FOCUS}`}
                      >
                        {row.publishedAs}
                      </a>
                    </p>
                  ) : null}

                  <div className="mt-4 flex flex-wrap gap-2">
                    {row.hasRitual ? (
                      <Link
                        href={`/ritual/${href}`}
                        className={`rounded-lg border border-risen-green/50 bg-sky-3 px-3 py-1.5 text-sm font-semibold text-risen-green ${FOCUS}`}
                      >
                        Watch the ritual
                      </Link>
                    ) : null}
                    <Link
                      href={`/trial/${href}`}
                      className={`rounded-lg border border-sky-4 bg-sky-3 px-3 py-1.5 text-sm font-semibold text-ink ${FOCUS}`}
                    >
                      Trial report
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <p className="mt-10">
          <Link href="/" className={`text-sm text-ink-mute underline ${FOCUS}`}>
            ← Back to the graveyard
          </Link>
        </p>
      </main>
    </div>
  );
}
