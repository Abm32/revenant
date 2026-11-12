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

// --- Manifest parsing (src/lib/manifest.ts) ---

/** One dependency extracted from a manifest: a package name and the version
 *  range declared for it (Requirement 1.1). */
export interface Dep {
  name: string;
  range: string;
}

/** A dependency entry that was not a registry range and so cannot be scanned
 *  (git URL, file path, workspace protocol, …). Listed with its reason
 *  (Requirement 1.5). */
export interface Skipped {
  name: string;
  range: string;
  reason: string;
}

/** Result of parsing submitted input (Requirement 1.1-1.6). A discriminated
 *  union: a parsed manifest, a GitHub repository reference to fetch, or an
 *  invalid input that must be rejected before any network call. */
export type ParseResult =
  | {
      kind: "manifest";
      deps: Dep[];
      skipped: Skipped[];
      /** True when the manifest held more than `MAX_DEPENDENCIES` entries and
       *  the scan was truncated (Requirement 1.6). */
      truncated: boolean;
    }
  | { kind: "repo"; owner: string; repo: string }
  | { kind: "invalid"; expected: string };

// --- Data sources (src/lib/sources/) ---

/** What `npm-registry.ts` resolves for one dependency range: the newest
 *  published version satisfying the range plus the facts read from the
 *  registry document (Requirement 2.1). */
export interface RegistryFacts {
  resolvedVersion: string;
  resolvedPublishedAt: string; // ISO date of the resolved version
  latestPublishedAt: string; // ISO date of the package's newest version
  deprecated: string | null; // message, or null when not deprecated
  license: string | null;
  tarballUrl: string;
  integrity: string;
}

/** Source repository reference extracted from registry/deps.dev metadata, used
 *  to query the GitHub archived flag (Requirement 2.2). */
export interface RepoRef {
  owner: string;
  repo: string;
}

// --- Scan streaming protocol (src/app/api/scan) ---

/** One newline-delimited JSON line emitted by `POST /api/scan`. A `plot` line
 *  carries one resolved dependency and its verdict; the final `done` line
 *  reports the skipped entries and whether the 200-entry cap truncated the
 *  scan (design.md, Requirement 4.4). */
export type ScanLine =
  | { type: "plot"; facts: DependencyFacts; verdict: VerdictResult }
  | { type: "done"; skipped: Skipped[]; truncated: boolean; scanned: number };

