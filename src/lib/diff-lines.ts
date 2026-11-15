// A tiny, dependency-free line diff for the corpse-vs-risen source view
// (revenant-hardening Requirement 15.11). Contract: see
// .kiro/specs/revenant-hardening/design.md ("Replay and evidence").
//
// This is an LCS-based line diff producing a list of typed rows the UI renders
// with plain-CSS syntax colouring — no new heavy dependency (.kiro/steering/
// tech.md: prefer platform features over new dependencies). Pure: no I/O, no
// clock, deterministic for a given pair of inputs.

/** One row of a rendered diff. `del` is a line only in the corpse, `add` only
 *  in the risen, `ctx` a line in both. Line numbers are 1-based and null on the
 *  side where the line does not appear. */
export interface DiffRow {
  kind: "ctx" | "add" | "del";
  text: string;
  corpseLine: number | null;
  risenLine: number | null;
}

/**
 * Line diff of `corpse` against `risen`. Returns the rows in display order.
 * Uses the classic longest-common-subsequence over lines, then walks the DP
 * table to emit context, deletions, and additions. O(n*m) in line counts,
 * which is fine for a single source file.
 */
export function diffLines(corpse: string, risen: string): DiffRow[] {
  const a = splitLines(corpse);
  const b = splitLines(risen);
  const n = a.length;
  const m = b.length;

  // lcs[i][j] = LCS length of a[i:] and b[j:].
  const lcs: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }

  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ kind: "ctx", text: a[i]!, corpseLine: i + 1, risenLine: j + 1 });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      rows.push({ kind: "del", text: a[i]!, corpseLine: i + 1, risenLine: null });
      i++;
    } else {
      rows.push({ kind: "add", text: b[j]!, corpseLine: null, risenLine: j + 1 });
      j++;
    }
  }
  while (i < n) {
    rows.push({ kind: "del", text: a[i]!, corpseLine: i + 1, risenLine: null });
    i++;
  }
  while (j < m) {
    rows.push({ kind: "add", text: b[j]!, corpseLine: null, risenLine: j + 1 });
    j++;
  }
  return rows;
}

/** Split into lines, dropping a single trailing newline so an EOF newline does
 *  not produce a spurious empty final line. */
function splitLines(text: string): string[] {
  const normalized = text.replace(/\r\n/g, "\n");
  const trimmed = normalized.endsWith("\n") ? normalized.slice(0, -1) : normalized;
  return trimmed.length === 0 ? [] : trimmed.split("\n");
}

/** Counts of added and removed lines, for a compact diff summary. Pure. */
export function diffStat(rows: readonly DiffRow[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const r of rows) {
    if (r.kind === "add") added++;
    else if (r.kind === "del") removed++;
  }
  return { added, removed };
}
