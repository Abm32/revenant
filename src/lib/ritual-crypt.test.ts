// Guard: every committed ritual.json parses, validates, and its totals match
// its own crypt record (revenant-hardening Requirement 15.1, 15.4). This reads
// the committed files under crypt/ at test time — not the network — so a
// hand-edited or stale ritual log is caught in CI.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseRitualLog, validateRitualLog, type RitualTotals } from "./ritual";

const cryptDir = join(process.cwd(), "crypt");

function cryptDirsWithRitual(): string[] {
  if (!existsSync(cryptDir)) return [];
  return readdirSync(cryptDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(cryptDir, e.name, "ritual.json")))
    .map((e) => e.name);
}

describe("committed ritual logs", () => {
  const dirs = cryptDirsWithRitual();

  it("there is at least one committed ritual log", () => {
    expect(dirs.length).toBeGreaterThan(0);
  });

  for (const name of dirs) {
    it(`${name}: parses, validates, and its totals match the record`, () => {
      const raw: unknown = JSON.parse(
        readFileSync(join(cryptDir, name, "ritual.json"), "utf8"),
      );
      const log = parseRitualLog(raw);
      expect(log).not.toBeNull();

      const record = JSON.parse(
        readFileSync(join(cryptDir, name, "record.json"), "utf8"),
      );
      const acc = record.trial.advisoryAccounting;
      const advisories = acc && acc.known ? acc.dispositions.length : 0;
      const totals: RitualTotals = {
        functionsVerified: record.trial.functionsVerified,
        functionsUnverified: record.trial.functionsUnverified,
        inputsRun: record.trial.inputsRun,
        possessions: record.trial.possessions.length,
        exorcisms: record.trial.exorcisms.length,
        advisories,
      };
      const v = validateRitualLog(log!, totals);
      expect(v).toEqual({ ok: true });
    });
  }
});
