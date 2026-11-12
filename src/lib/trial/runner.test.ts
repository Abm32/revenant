// Regression test for locating the trial child source (task 11).
//
// Bug: the trial runner read its forked child module from `./child.ts` relative
// to `import.meta.url`. That works under Vitest (the module runs from source),
// but the `npm run resurrect` bootstrap bundles the worker with esbuild into
// `.morgue/.build/.../resurrect.mjs`; there `import.meta.url` is the bundle,
// which has no sibling `child.ts`, so the trial stage crashed with ENOENT for
// `child.ts`. `locateChildSource` now falls back to walking up the project tree
// to find `src/lib/trial/child.ts`.

import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { locateChildSource } from "./runner";

describe("locateChildSource (task 11 regression)", () => {
  it("resolves to an existing child.ts that is a readable module", () => {
    const path = locateChildSource();
    expect(existsSync(path)).toBe(true);
    expect(path.endsWith("child.ts")).toBe(true);
    // It is the real child module, not some other child.ts.
    expect(readFileSync(path, "utf8")).toContain("Trial package child process");
  });
});
