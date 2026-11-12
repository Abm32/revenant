// Regression test for scratch-agent discovery (task 11).
//
// Bug: the worker ran `kiro-cli chat --agent coroner/necromancer` with the
// working directory set to `.morgue/<name>@<version>`, but kiro-cli discovers
// workspace agents only in the `.kiro/agents` of the exact invocation
// directory. The scratch directory had none, so the agents were never found
// and the autopsy/modernize stages did not run the intended agent.
//
// `prepareScratchAgents` copies the project's agent configs into the scratch
// directory's `.kiro/agents` so they are discoverable with cwd = scratch dir.

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AGENT_FILES, prepareScratchAgents } from "./agents";

let repoRoot: string;
let scratchDir: string;

beforeEach(() => {
  repoRoot = mkdtempSync(join(tmpdir(), "revenant-agents-repo-"));
  scratchDir = mkdtempSync(join(tmpdir(), "revenant-agents-scratch-"));
});
afterEach(() => {
  rmSync(repoRoot, { recursive: true, force: true });
  rmSync(scratchDir, { recursive: true, force: true });
});

function seedRepoAgents(withSteering: boolean): void {
  const agents = join(repoRoot, ".kiro", "agents");
  mkdirSync(agents, { recursive: true });
  for (const file of AGENT_FILES) {
    writeFileSync(join(agents, file), JSON.stringify({ name: file.replace(".json", "") }));
  }
  if (withSteering) {
    const steering = join(repoRoot, ".kiro", "steering");
    mkdirSync(steering, { recursive: true });
    writeFileSync(join(steering, "product.md"), "# product\n");
  }
}

describe("prepareScratchAgents (task 11 regression)", () => {
  it("copies each agent config into the scratch dir's .kiro/agents", () => {
    seedRepoAgents(false);
    const dst = prepareScratchAgents(repoRoot, scratchDir);
    for (const file of AGENT_FILES) {
      expect(existsSync(join(dst, file))).toBe(true);
    }
  });

  it("copies the optional steering resource when present", () => {
    seedRepoAgents(true);
    prepareScratchAgents(repoRoot, scratchDir);
    expect(existsSync(join(scratchDir, ".kiro", "steering", "product.md"))).toBe(true);
  });

  it("does not fail when the optional steering resource is absent", () => {
    seedRepoAgents(false);
    expect(() => prepareScratchAgents(repoRoot, scratchDir)).not.toThrow();
  });

  it("throws loudly when an agent config is missing from the repo", () => {
    // Empty repo: no .kiro/agents at all.
    expect(() => prepareScratchAgents(repoRoot, scratchDir)).toThrow(/agent config not found/);
  });
});
