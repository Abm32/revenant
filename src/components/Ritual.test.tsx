// @vitest-environment jsdom
//
// Component-level checks for the ritual replay (revenant-hardening task 16,
// Requirement 15.8/15.9). Pixels cannot be seen in CI, so these assert the
// behaviour the four demo defects were about:
//   - the ACT title-card overlay is ABSENT once paused and jumped to an act
//     (defect 2 — the title card must dismiss itself, never cover content);
//   - jumping to the Trial act renders at least one sampled input row
//     (defect 1/2 — the centrepiece must be visible, not flashed past);
//   - jumping to the attack phase renders the advisory id (GHSA-…);
//   - the Modernize act features the entry diff (index.js), never test.js
//     (defect 3).
//
// Driven only by the committed querystringify crypt files — no invented data.

import { describe, expect, it, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Ritual, type RitualSourceFile } from "./Ritual";
import { buildReplay } from "@/lib/ritual-replay";
import { parseRitualLog } from "@/lib/ritual";
import { diffLines, diffStat } from "@/lib/diff-lines";
import { entryFile } from "@/lib/ritual-entry";

// jsdom has no matchMedia; motion's useReducedMotion reads it. Provide a stub
// that reports "no preference" so the animated path renders (the reduced-motion
// static path is exercised by its own behaviour, not this suite).
if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const BASE = join(process.cwd(), "crypt", "querystringify@0.0.4");

function readText(p: string): string {
  return existsSync(p) ? readFileSync(p, "utf8") : "";
}
function readJson(p: string): unknown {
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
}

function buildProps() {
  const log = parseRitualLog(readJson(join(BASE, "ritual.json")));
  if (!log) throw new Error("ritual.json failed to parse");
  const replay = buildReplay(log);

  const DIFFABLE = /\.(js|cjs|mjs)$/;
  const corpseDir = join(BASE, "corpse");
  const risenDir = join(BASE, "risen");
  const names = new Set<string>();
  for (const dir of [corpseDir, risenDir]) {
    if (!existsSync(dir)) continue;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isFile() && DIFFABLE.test(e.name)) names.add(e.name);
    }
  }
  const sourceFiles: RitualSourceFile[] = [...names].sort().map((file) => {
    const corpse = readText(join(corpseDir, file));
    const risen = readText(join(risenDir, file));
    const rows = diffLines(corpse, risen);
    return {
      file,
      rows,
      stat: diffStat(rows),
      inCorpse: corpse.trim() !== "",
      inRisen: risen.trim() !== "",
    };
  });

  const corpsePkg = readJson(join(BASE, "corpse", "package.json"));
  const risenPkg = readJson(join(BASE, "risen", "package.json"));

  return {
    replay,
    corpseName: "querystringify",
    corpseVersion: "0.0.4",
    trialReportHref: "/trial/querystringify/0.0.4",
    facts: { license: "MIT", recordedAt: null, publishedAs: null },
    sourceFiles,
    corpseEntry: entryFile(corpsePkg),
    risenEntry: entryFile(risenPkg),
  };
}

/** The rail button for an act, used to jump while paused. */
function railButton(label: RegExp) {
  const rail = screen.getByRole("list", { name: /acts/i });
  return within(rail).getByRole("button", { name: label });
}

afterEach(() => cleanup());

describe("Ritual replay (animated)", () => {
  it("hides the ACT title-card overlay once paused and jumped to an act", () => {
    render(<Ritual {...buildProps()} />);
    const stage = screen.getByTestId("ritual-stage");
    // Pause, then jump to Trial by clicking its rail button.
    fireEvent.keyDown(stage, { key: " " });
    fireEvent.click(railButton(/IV\. Trial/));
    // The self-dismissing title card must be gone when paused on an act.
    expect(screen.queryByTestId("title-card")).toBeNull();
  });

  it("renders at least one sampled input row when jumped to Trial", () => {
    render(<Ritual {...buildProps()} />);
    const stage = screen.getByTestId("ritual-stage");
    fireEvent.keyDown(stage, { key: " " });
    fireEvent.click(railButton(/IV\. Trial/));
    expect(stage.getAttribute("data-current-act")).toBe("trial");
    // The equivalence phase is shown with at least one sampled input row.
    expect(screen.getByTestId("trial-equivalence")).toBeTruthy();
    expect(screen.getByTestId("trial-input-row")).toBeTruthy();
  });

  it("renders the advisory id when stepped into the attack phase", () => {
    render(<Ritual {...buildProps()} />);
    const stage = screen.getByTestId("ritual-stage");
    fireEvent.keyDown(stage, { key: " " });
    fireEvent.click(railButton(/IV\. Trial/));
    // Step forward one beat at a time until the attack phase appears. 38 inputs
    // then the attack beats, so a bounded loop reaches it.
    for (let i = 0; i < 60 && screen.queryByTestId("trial-attack") === null; i++) {
      fireEvent.keyDown(stage, { key: "ArrowRight" });
    }
    const attack = screen.getByTestId("trial-attack");
    expect(within(attack).getByTestId("advisory-id").textContent).toContain(
      "GHSA-hxcm-v35h-mg2x",
    );
  });

  it("features the entry diff (index.js) in Modernize, never test.js", () => {
    render(<Ritual {...buildProps()} />);
    const stage = screen.getByTestId("ritual-stage");
    fireEvent.keyDown(stage, { key: " " });
    fireEvent.click(railButton(/III\. Modernize/));
    // The primary diff title names index.js on both sides.
    expect(screen.getByText(/corpse index\.js → risen index\.js/)).toBeTruthy();
    // test.js appears only as a labelled secondary diff, not the main one.
    expect(screen.getByText(/added by the necromancer/i)).toBeTruthy();
  });
});
