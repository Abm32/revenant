import { Graveyard } from "@/components/Graveyard";
import type { FeaturedResurrection } from "@/components/Hero";
import { cryptKey, loadCryptRecords } from "@/lib/crypt";

// Graveyard page (task 8.3, 12.1; hardening Requirement 14). Server component
// shell that renders the client `Graveyard`, which now owns the animated hero,
// the summary strip, and the live scan view. Crypt records are read at build
// time (there is no database — .kiro/steering/tech.md) and their `name@version`
// keys are passed down so matching tombstones are marked risen (Requirement
// 4.6). The shareable `?repo=owner/name` scan (Requirement 4.7) is handled
// inside `Graveyard`. The hero's "Watch a resurrection" card features one
// committed resurrection (querystringify, else the first) with its true totals
// (Requirement 15.13).
export default function Home() {
  const records = loadCryptRecords();
  const risenKeys = records.map((r) => cryptKey(r.corpse.name, r.corpse.version));
  // Published builds, keyed `name@version` -> `<scope>/<basename>@<version>`,
  // so a matching stone can show the npm link and overrides snippet
  // (revenant-hardening Requirement 16.11). Empty until a build is published.
  const publishedNames: Record<string, string> = {};
  for (const r of records) {
    if (r.risen.publishedAs) {
      publishedNames[cryptKey(r.corpse.name, r.corpse.version)] = r.risen.publishedAs;
    }
  }

  const feature =
    records.find((r) => r.corpse.name === "querystringify") ?? records[0] ?? null;
  const featured: FeaturedResurrection | undefined = feature
    ? {
        name: feature.corpse.name,
        version: feature.corpse.version,
        status: feature.status,
        functionsVerified: feature.trial.functionsVerified,
        functionsTotal: feature.trial.functionsVerified + feature.trial.functionsUnverified,
        inputsRun: feature.trial.inputsRun,
        advisoriesFixed: feature.trial.advisoryAccounting?.known
          ? feature.trial.advisoryAccounting.dispositions.filter((d) => d.status === "fixed").length
          : 0,
        href: `/ritual/${encodeURIComponent(feature.corpse.name)}/${encodeURIComponent(feature.corpse.version)}`,
      }
    : undefined;

  return (
    <main className="min-h-screen">
      <Graveyard risenKeys={risenKeys} publishedNames={publishedNames} featured={featured} />
    </main>
  );
}
