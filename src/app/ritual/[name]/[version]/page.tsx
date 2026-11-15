// Ritual replay route: /ritual/<name>/<version> (revenant-hardening
// Requirement 15.7, 15.15). A server component that reads the committed crypt
// record and ritual log at build time (there is no database —
// .kiro/steering/tech.md) and renders the client `Ritual` replay. When no
// ritual log exists — or it is malformed — it renders a "no replay available"
// panel instead of crashing (Requirement 15.5), so a ritual URL for any
// package is safe to open.
//
// Pages for every committed record are pre-rendered via `generateStaticParams`
// so they serve on Vercel without a live resurrection (Requirement 15.15).

import type { Metadata } from "next";
import { Ritual, NoReplay } from "@/components/Ritual";
import {
  findCryptRecord,
  loadCryptRecords,
  loadRitualLog,
} from "@/lib/crypt";
import { buildReplay } from "@/lib/ritual-replay";
import { validateRitualLog } from "@/lib/ritual";

interface RouteParams {
  name: string;
  version: string;
}

/** Pre-render one page per committed crypt record (Requirement 15.15). */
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
  return { title: `The ritual: ${corpse} — Revenant` };
}

export default async function RitualPage({
  params,
}: {
  params: Promise<RouteParams>;
}) {
  const { name: rawName, version: rawVersion } = await params;
  const name = decodeURIComponent(rawName);
  const version = decodeURIComponent(rawVersion);

  const record = findCryptRecord(name, version);
  const log = loadRitualLog(name, version);

  // No record, no log, or a log that fails structural validation: show the
  // honest "no replay available" panel, never an invented replay
  // (Requirement 15.5, 15.7).
  if (!record || !log || !validateRitualLog(log).ok) {
    return <NoReplay name={name} version={version} hasRecord={record !== null} />;
  }

  const replay = buildReplay(log);

  return (
    <Ritual
      replay={replay}
      corpseName={name}
      corpseVersion={version}
      trialReportHref={`/trial/${encodeURIComponent(name)}/${encodeURIComponent(version)}`}
    />
  );
}
