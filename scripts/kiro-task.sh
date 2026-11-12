#!/usr/bin/env bash
# Implement one task from a Kiro spec with Kiro CLI in headless mode.
# Usage: [SPEC=<spec-name>] scripts/kiro-task.sh <task-number> [extra instruction]
#   SPEC defaults to revenant-core
#   scripts/kiro-task.sh 2        # all of task 2 and its sub-tasks
#   scripts/kiro-task.sh 5.2      # a single sub-task
set -euo pipefail

task="${1:?usage: scripts/kiro-task.sh <task-number> [extra instruction]}"
extra="${2:-}"
spec="${SPEC:-revenant-core}"
cd "$(dirname "$0")/.."

prompt="Implement task ${task} from .kiro/specs/${spec}/tasks.md, including all of its sub-tasks.

Before writing code, read:
- .kiro/specs/${spec}/requirements.md (the acceptance criteria the task cites)
- .kiro/specs/${spec}/design.md (component contracts and correctness properties)
- every file in .kiro/steering/

Rules:
1. Implement only task ${task}. Do not start later tasks.
2. Follow the file layout in .kiro/steering/structure.md and the test rules in .kiro/steering/testing.md.
3. For property tasks, write one fast-check test per property, tagged with the comment
   '// Feature: ${spec}, Property N: <title>', with at least 100 runs.
4. Verify external API field names against live responses or current documentation; do not assume them.
5. When done, run 'npm test' once (no watch mode) and fix failures. Never weaken a test to make it pass.
6. Mark the finished checkboxes for task ${task} in tasks.md as [x].
7. Do not run git commit, git push, or npm publish. Leave changes in the working tree.
8. Finish with a short summary: files created or changed, tests added, test result counts,
   and any place where the design had to be adjusted.
${extra}"

# Default: Kiro may only read and write files; it cannot run shell commands.
# Run installs and tests yourself afterwards, or opt in to shell access with
# KIRO_TRUST=all scripts/kiro-task.sh <task>
if [ "${KIRO_TRUST:-files}" = "all" ]; then
  exec kiro-cli chat --no-interactive --trust-all-tools "$prompt"
fi
exec kiro-cli chat --no-interactive --trust-tools=fs_read,fs_write "$prompt
You cannot run shell commands in this session. Write every file needed (including package.json with exact scripts and dependencies) and list, at the end, the exact commands the human must run to install and test."
