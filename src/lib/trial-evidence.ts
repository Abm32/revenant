// Pure extraction of trial evidence from a ritual log, for the trial report
// (revenant-hardening Requirement 15.11). Contract: see
// .kiro/specs/revenant-hardening/design.md ("Replay and evidence").
//
// The trial report shows, as evidence, the sampled real inputs, every advisory
// attack, every possession and how it was resolved, and every exorcism with its
// justification. All of these come straight from the ritual log; this module
// turns the log into the flat lists the report renders. PURE: no I/O, no clock.

import type { RitualEventOf, RitualLog } from "./ritual";

export interface TrialEvidence {
  sampledInputs: RitualEventOf<"trial-input">[];
  attacks: RitualEventOf<"advisory-attack">[];
  possessions: RitualEventOf<"possession">[];
  exorcisms: RitualEventOf<"exorcism">[];
  /** True when the run was sampled, so the input list is a sample not the whole
   *  run (shown as text so no count is mistaken for the total). */
  sampled: boolean;
  /** The true run totals from the final event, or null when absent. */
  totals: RitualEventOf<"run-finished">["totals"] | null;
}

/** Build the evidence lists from a ritual log. Returns empty lists when the log
 *  is null (no replay available), never throwing. */
export function buildTrialEvidence(log: RitualLog | null): TrialEvidence {
  if (!log) {
    return {
      sampledInputs: [],
      attacks: [],
      possessions: [],
      exorcisms: [],
      sampled: false,
      totals: null,
    };
  }
  const sampledInputs: RitualEventOf<"trial-input">[] = [];
  const attacks: RitualEventOf<"advisory-attack">[] = [];
  const possessions: RitualEventOf<"possession">[] = [];
  const exorcisms: RitualEventOf<"exorcism">[] = [];
  let sampled = false;
  let totals: RitualEventOf<"run-finished">["totals"] | null = null;

  for (const e of log) {
    switch (e.type) {
      case "trial-input":
        sampledInputs.push(e);
        break;
      case "advisory-attack":
        attacks.push(e);
        break;
      case "possession":
        possessions.push(e);
        break;
      case "exorcism":
        exorcisms.push(e);
        break;
      case "run-finished":
        sampled = e.sampled;
        totals = e.totals;
        break;
    }
  }
  return { sampledInputs, attacks, possessions, exorcisms, sampled, totals };
}

/** A human line describing how a possession was resolved (Requirement 15.11).
 *  Pure. */
export function possessionResolution(p: RitualEventOf<"possession">): string {
  return p.repairedInRound !== null
    ? `repaired in necromancer round ${p.repairedInRound}`
    : "not repaired — the resurrection was recorded honestly as possessed";
}
