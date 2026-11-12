// Make the workspace agents discoverable from the scratch directory.
// Contract: see .kiro/specs/revenant-core/design.md ("Worker"): the autopsy and
// modernize stages run `kiro-cli chat --agent <name>` with the scratch
// directory as the working directory.
//
// kiro-cli discovers *workspace* agents only in the `.kiro/agents` directory of
// the exact directory it is invoked from; it does not walk up to parent
// directories (verified with `kiro-cli agent list` from a subdirectory of the
// project). The worker runs with cwd = `.morgue/<name>@<version>`, which has no
// `.kiro/agents`, so `--agent coroner`/`--agent necromancer` would fall back to
// the default agent and the stage would not behave as designed.
//
// The fix: copy the project's agent configs into a `.kiro/agents` directory
// inside the scratch directory before the agent stages run. This keeps the
// worker's working directory at the scratch directory (as the design requires,
// so the coroner/necromancer read and write only inside it) while making the
// two agents discoverable, and it never mutates the user's global agent config.
// The agent configs' `file://.kiro/steering/product.md` resource is optional
// context; the steering file is copied alongside when present so the resource
// still resolves, but a missing one does not fail the stage.

import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

/** Agent config files the pipeline relies on (design.md: coroner, necromancer). */
export const AGENT_FILES = ["coroner.json", "necromancer.json"] as const;

/** Steering files the agent configs reference as optional `file://` resources. */
const STEERING_RESOURCES = ["product.md"] as const;

/**
 * Prepare `<scratchDir>/.kiro/agents` so that `kiro-cli` invoked with
 * `cwd = scratchDir` discovers the `coroner` and `necromancer` agents.
 *
 * Copies each agent config from `<repoRoot>/.kiro/agents`. Throws if an agent
 * config is missing from the repo (a packaging error worth failing loudly).
 * Copies the optional steering resources when present so the agents' declared
 * `file://.kiro/steering/*` resources resolve; a missing steering file is not
 * fatal.
 *
 * @returns the scratch `.kiro/agents` directory path.
 */
export function prepareScratchAgents(repoRoot: string, scratchDir: string): string {
  const srcAgents = join(repoRoot, ".kiro", "agents");
  const dstAgents = join(scratchDir, ".kiro", "agents");
  mkdirSync(dstAgents, { recursive: true });

  for (const file of AGENT_FILES) {
    const src = join(srcAgents, file);
    if (!existsSync(src)) {
      throw new Error(`agent config not found: ${src}`);
    }
    copyFileSync(src, join(dstAgents, file));
  }

  const srcSteering = join(repoRoot, ".kiro", "steering");
  const dstSteering = join(scratchDir, ".kiro", "steering");
  mkdirSync(dstSteering, { recursive: true });
  for (const file of STEERING_RESOURCES) {
    const src = join(srcSteering, file);
    if (existsSync(src)) {
      copyFileSync(src, join(dstSteering, file));
    }
  }

  return dstAgents;
}
