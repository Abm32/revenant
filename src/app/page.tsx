import { Graveyard } from "@/components/Graveyard";
import { cryptKey, loadCryptRecords } from "@/lib/crypt";

// Graveyard page (task 8.3, 12.1). Server component shell that renders the
// client `Graveyard`. Crypt records are read at build time (there is no
// database — .kiro/steering/tech.md) and their `name@version` keys are passed
// down so matching tombstones are marked risen (Requirement 4.6). A restrained
// night-graveyard surface: deep stone background, one accent. The shareable
// `?repo=owner/name` scan (Requirement 4.7) is handled inside `Graveyard`.
export default function Home() {
  const risenKeys = loadCryptRecords().map((r) =>
    cryptKey(r.corpse.name, r.corpse.version),
  );
  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <header className="mb-10 overflow-hidden rounded-xl border border-[#2a3350] bg-gradient-to-b from-[#0b0f1a] via-[#0d1322] to-[#141b2e] px-6 py-8 sm:px-8 sm:py-10">
        <h1 className="font-serif text-4xl font-bold tracking-[0.2em] text-[#f3f6ff] sm:text-5xl">
          REVENANT
        </h1>
        <p className="mt-3 text-base italic text-[#c6a2ff]">
          Your <code className="font-mono not-italic text-[#d8c4ff]">package.json</code> is haunted.
        </p>
        <p className="mt-2 max-w-2xl text-sm text-[#9aa6c4]">
          Find the dead dependencies and read them as a graveyard. Each tombstone
          engraves real data: age in moss, advisories in cracks, lingering
          downloads in glow — every mark has a written equivalent.
        </p>
      </header>
      <Graveyard risenKeys={risenKeys} />
    </main>
  );
}
