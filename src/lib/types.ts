// Shared types for Revenant. Types used across modules live here
// (see .kiro/steering/structure.md). Mirrors the contract in
// .kiro/specs/revenant-core/design.md.

export type Verdict = "alive" | "dormant" | "dying" | "dead";

export type Known<T> =
  | { known: true; value: T }
  | { known: false; why: string };

export interface Advisory {
  id: string;
  summary: string;
  severity: string | null;
}

export interface DependencyFacts {
  name: string;
  range: string;
  resolvedVersion: string;
  resolvedPublishedAt: Known<string>; // ISO date
  latestPublishedAt: Known<string>; // ISO date of newest version of the package
  deprecated: Known<string | null>; // message, or null when not deprecated
  repoArchived: Known<boolean>;
  advisories: Known<Advisory[]>;
  license: Known<string | null>;
  weeklyDownloads: Known<number>;
  tarballUrl: string;
  integrity: string;
}

export interface Reason {
  fact: keyof DependencyFacts;
  source: string;
  note: string;
}

export interface VerdictResult {
  verdict: Verdict;
  reasons: Reason[];
}
