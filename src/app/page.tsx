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
      <header className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight text-stone-100">
          Revenant
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-stone-400">
          Your <code className="font-mono text-stone-300">package.json</code> is
          haunted. Revenant finds the dead dependencies and shows them as a
          graveyard — each tombstone encodes real data: age in moss, advisories
          in cracks, lingering downloads in glow.
        </p>
      </header>
      <Graveyard risenKeys={risenKeys} />
    </main>
  );
}
