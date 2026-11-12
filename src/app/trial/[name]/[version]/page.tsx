// Trial-report route: /trial/<name>/<version> (task 12.2).
// Contract: Requirements 7.8, 4.6, 10.2 in
// .kiro/specs/revenant-core/requirements.md.
//
// A server component that reads the committed crypt record for one corpse at
// build time (there is no database — .kiro/steering/tech.md) and renders the
// honest `TrialReport`. When no record exists the route 404s. The set of known
// records is pre-rendered via `generateStaticParams`, so a visitor who opens a
// risen tombstone's link (Requirement 4.6) sees the recorded result without any
// live run (Requirement 10.2).
//
// The dependency name may be scoped (`@scope/pkg`); the Tombstone link encodes
// each segment with `encodeURIComponent`, so a scoped name arrives as one
// URL-encoded segment and is decoded here.

import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { TrialReport } from "@/components/TrialReport";
import { findCryptRecord, loadCryptRecords } from "@/lib/crypt";

interface RouteParams {
  name: string;
  version: string;
}

/** Pre-render one page per committed crypt record. */
export function generateStaticParams(): RouteParams[] {
  return loadCryptRecords().map((r) => ({
    name: encodeURIComponent(r.corpse.name),
    version: encodeURIComponent(r.corpse.version),
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<RouteParams>;
}): Promise<Metadata> {
  const { name, version } = await params;
  const corpse = `${decodeURIComponent(name)}@${decodeURIComponent(version)}`;
  return { title: `Trial report: ${corpse} — Revenant` };
}

export default async function TrialReportPage({
  params,
}: {
  params: Promise<RouteParams>;
}) {
  const { name, version } = await params;
  const record = findCryptRecord(decodeURIComponent(name), decodeURIComponent(version));
  if (!record) notFound();

  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <TrialReport record={record} />
    </main>
  );
}
