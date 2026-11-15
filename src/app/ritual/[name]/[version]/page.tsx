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
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ritual, NoReplay } from "@/components/Ritual";
import {
  findCryptRecord,
  loadCryptRecords,
  loadRitualLog,
  loadSourceDiff,
} from "@/lib/crypt";
import { buildReplay } from "@/lib/ritual-replay";
import { entryFile } from "@/lib/ritual-entry";
import { validateRitualLog } from "@/lib/ritual";
import { diffLines, diffStat } from "@/lib/diff-lines";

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

  // Enriched facts and the real corpse-vs-risen diff, read from the committed
  // files at build time (there is no database — .kiro/steering/tech.md) and
  // passed to the client replay as plain data (keeping node:fs out of the
  // browser bundle). Every value traces to record.json, ritual.json, or a
  // committed crypt file; nothing is invented. A fact absent from those files
  // (publish date, weekly downloads, tarball integrity) is simply omitted.
  const corpsePkg = readPackageJson(name, version, "corpse");
  const risenPkg = readPackageJson(name, version, "risen");
  // Each diffable file with its rendered rows, change stat, and which side it
  // exists on — so the client can feature the package ENTRY diff (resolved from
  // `main`) and label a one-sided file (like the necromancer's test.js) rather
  // than present it as the main diff (Requirement 15.11).
  const sourceFiles = loadSourceDiff(name, version).map((f) => {
    const rows = diffLines(f.corpse, f.risen);
    return {
      file: f.file,
      rows,
      stat: diffStat(rows),
      inCorpse: f.corpse.trim() !== "",
      inRisen: f.risen.trim() !== "",
    };
  });
  const facts = {
    license: typeof corpsePkg?.license === "string" ? corpsePkg.license : null,
    // record.stages[0].startedAt is the real wall-clock start of the run; the
    // ritual log itself only carries ms-since-start, so the date comes from the
    // record (also a committed crypt file).
    recordedAt: record.stages[0]?.startedAt ?? null,
    publishedAs: record.risen.publishedAs,
  };

  return (
    <Ritual
      replay={replay}
      corpseName={name}
      corpseVersion={version}
      trialReportHref={`/trial/${encodeURIComponent(name)}/${encodeURIComponent(version)}`}
      facts={facts}
      sourceFiles={sourceFiles}
      corpseEntry={entryFile(corpsePkg)}
      risenEntry={entryFile(risenPkg)}
    />
  );
}

/** Read a committed `package.json` (corpse or risen side) for the license and
 *  entry (`main`) facts, or null when absent or unreadable — never throws. */
function readPackageJson(
  name: string,
  version: string,
  side: "corpse" | "risen",
): Record<string, unknown> | null {
  try {
    const path = join(process.cwd(), "crypt", `${name}@${version}`, side, "package.json");
    if (!existsSync(path)) return null;
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
