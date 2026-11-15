// Tests for entry-file diff selection (revenant-hardening task 16, Requirement
// 15.11). The Modernize act must feature the package entry (index.js resolved
// from `main`), never the risen-only test.js the necromancer adds. One suite
// uses the real committed querystringify crypt files so a regression is caught.

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { entryFile, selectDiffFiles, type DiffFileInput } from "./ritual-entry";

describe("entryFile", () => {
  it("reads a plain main field", () => {
    expect(entryFile({ main: "index.js" })).toBe("index.js");
  });
  it("strips a leading ./", () => {
    expect(entryFile({ main: "./lib/main.js" })).toBe("lib/main.js");
  });
  it("resolves a directory main to its index.js", () => {
    expect(entryFile({ main: "./lib" })).toBe("lib/index.js");
  });
  it("defaults to index.js when main is absent or not a string", () => {
    expect(entryFile({})).toBe("index.js");
    expect(entryFile({ main: 42 })).toBe("index.js");
    expect(entryFile(null)).toBe("index.js");
  });
});

describe("selectDiffFiles", () => {
  it("features the entry diff and labels a risen-only file as added by the necromancer", () => {
    const files: DiffFileInput[] = [
      { file: "index.js", stat: { added: 10, removed: 4 }, inCorpse: true, inRisen: true },
      // test.js only on the risen side with the most churn — must NOT be primary.
      { file: "test.js", stat: { added: 55, removed: 0 }, inCorpse: false, inRisen: true },
    ];
    const sel = selectDiffFiles(files, { main: "index.js" }, { main: "index.js" });
    expect(sel.primary?.file).toBe("index.js");
    expect(sel.primary?.origin).toBe("both");
    expect(sel.secondary).toHaveLength(1);
    expect(sel.secondary[0]!.file).toBe("test.js");
    expect(sel.secondary[0]!.origin).toBe("added-by-necromancer");
  });

  it("returns an empty selection when there are no files", () => {
    expect(selectDiffFiles([], {}, {})).toEqual({ primary: null, secondary: [] });
  });

  it("honours a non-default main field", () => {
    const files: DiffFileInput[] = [
      { file: "index.js", stat: { added: 1, removed: 0 }, inCorpse: true, inRisen: true },
      { file: "lib/main.js", stat: { added: 20, removed: 20 }, inCorpse: true, inRisen: true },
    ];
    const sel = selectDiffFiles(files, { main: "./lib/main.js" }, { main: "./lib/main.js" });
    expect(sel.primary?.file).toBe("lib/main.js");
  });
});

// Regression against the real committed crypt record: the querystringify crypt
// has corpse/index.js + risen/index.js (the entry) and a risen-only test.js.
// The selection must feature index.js and label test.js, not the reverse.
describe("selectDiffFiles over the committed querystringify crypt", () => {
  const base = join(process.cwd(), "crypt", "querystringify@0.0.4");
  const readJson = (p: string): unknown =>
    existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null;
  const corpsePkg = readJson(join(base, "corpse", "package.json"));
  const risenPkg = readJson(join(base, "risen", "package.json"));

  const DIFFABLE = /\.(js|cjs|mjs)$/;
  const listJs = (dir: string) =>
    existsSync(dir)
      ? readdirSync(dir, { withFileTypes: true })
          .filter((e) => e.isFile() && DIFFABLE.test(e.name))
          .map((e) => e.name)
      : [];
  const corpseFiles = new Set(listJs(join(base, "corpse")));
  const risenFiles = new Set(listJs(join(base, "risen")));
  const names = [...new Set([...corpseFiles, ...risenFiles])].sort();
  const files: DiffFileInput[] = names.map((file) => ({
    file,
    stat: { added: 0, removed: 0 },
    inCorpse: corpseFiles.has(file),
    inRisen: risenFiles.has(file),
  }));

  it("resolves the corpse and risen entry to index.js", () => {
    expect(entryFile(corpsePkg)).toBe("index.js");
    expect(entryFile(risenPkg)).toBe("index.js");
  });

  it("features corpse/index.js vs risen/index.js and never test.js", () => {
    const sel = selectDiffFiles(files, corpsePkg, risenPkg);
    expect(sel.primary?.file).toBe("index.js");
    expect(sel.primary?.origin).toBe("both");
    const testFile = sel.secondary.find((f) => f.file === "test.js");
    expect(testFile).toBeDefined();
    expect(testFile!.origin).toBe("added-by-necromancer");
  });
});
