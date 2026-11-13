import { Graveyard } from "@/components/Graveyard";
import { cryptKey, loadCryptRecords } from "@/lib/crypt";

// Graveyard page (task 8.3, 12.1; hardening Requirement 14). Server component
// shell that renders the client `Graveyard`, which now owns the animated hero,
// the summary strip, and the live scan view. Crypt records are read at build
// time (there is no database — .kiro/steering/tech.md) and their `name@version`
// keys are passed down so matching tombstones are marked risen (Requirement
// 4.6). The shareable `?repo=owner/name` scan (Requirement 4.7) is handled
// inside `Graveyard`.
export default function Home() {
  const risenKeys = loadCryptRecords().map((r) =>
    cryptKey(r.corpse.name, r.corpse.version),
  );
  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12">
      <Graveyard risenKeys={risenKeys} />
    </main>
  );
}
