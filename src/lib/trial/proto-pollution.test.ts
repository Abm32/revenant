// Example tests for side-effect observation across the trial child processes
// (revenant-hardening task 19.6, Requirement 18.5, 18.6, 18.7, 18.10).
//
// These spawn real child processes against the prototype-pollution fixture
// pair. The corpse pollutes `Object.prototype` on an attack input while the
// risen package does not, yet BOTH return the same value. The trial can only
// tell them apart because the outcome now carries side effects.

import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { trial } from "./index";
import { outcomesAgree } from "./diff";
import { withPackagePair } from "./runner";
import type { Exorcism, Outcome } from "./types";

const FIX = (p: string) => fileURLToPath(new URL(`./__fixtures__/${p}`, import.meta.url));
const corpseDir = FIX("proto-pollution/corpse");
const risenDir = FIX("proto-pollution/risen");

const attackArg = ["--__proto__.polluted=yes"];

function hasSideEffect(o: Outcome, key: string): boolean {
  if (o.kind !== "return" && o.kind !== "throw") return false;
  return (o.sideEffects ?? []).some((e) => e.proto === "Object.prototype" && e.key === key);
}

describe("side effects cross the child boundary (Requirement 18.5)", () => {
  it("records the corpse's Object.prototype pollution, so corpse and risen disagree", async () => {
    await withPackagePair(corpseDir, "index.mjs", risenDir, "index.mjs", async (pair) => {
      const corpse = await pair.corpse.call("parse", [attackArg], 2000);
      const risen = await pair.risen.call("parse", [attackArg], 2000);

      // Same return value...
      expect(corpse.kind).toBe("return");
      expect(risen.kind).toBe("return");
      if (corpse.kind === "return" && risen.kind === "return") {
        expect(corpse.value).toEqual(risen.value); // both {}
      }
      // ...but the corpse polluted Object.prototype and the risen did not.
      expect(hasSideEffect(corpse, "polluted")).toBe(true);
      expect(hasSideEffect(risen, "polluted")).toBe(false);
      // Therefore the outcomes do NOT agree (Requirement 18.5).
      expect(outcomesAgree(corpse, risen)).toBe(false);
    });
  }, 30_000);

  it("restores the prototype between calls, so one input does not contaminate the next (Requirement 18.4)", async () => {
    await withPackagePair(corpseDir, "index.mjs", risenDir, "index.mjs", async (pair) => {
      // First call pollutes in the corpse child; after restore a benign call
      // records no side effect, proving the pollution did not persist.
      await pair.corpse.call("parse", [attackArg], 2000);
      const benign = await pair.corpse.call("parse", [["--a=1"]], 2000);
      expect((benign.kind === "return" && (benign.sideEffects ?? []).length) || 0).toBe(0);
    });
  }, 30_000);
});

describe("an own __proto__ key reaches the child unchanged (Requirement 18.7)", () => {
  it("an input object with an own __proto__ key triggers the corpse's pollution via extend", async () => {
    await withPackagePair(corpseDir, "index.mjs", risenDir, "index.mjs", async (pair) => {
      // Build an attack object with an OWN `__proto__` key (as JSON.parse does).
      const source = JSON.parse('{"__proto__":{"ext":1}}');
      const corpse = await pair.corpse.call("extend", [{}, source], 2000);
      // If `__proto__` had been dropped/reinterpreted in transit, the corpse
      // could not have polluted; observing the side effect proves it arrived.
      expect(hasSideEffect(corpse, "ext")).toBe(true);
    });
  }, 30_000);
});

describe("a declared exorcism with a side-effect witness is justified (Requirement 18.6, 18.10)", () => {
  it("the pollution fix is exorcised, not failed as 'changes nothing'", async () => {
    const surface = {
      entry: "index.mjs",
      exports: [{ name: "parse", arity: 1, params: ["array"] }],
    };
    const exorcisms: Exorcism[] = [
      {
        fn: "parse",
        when: "Array.isArray(args[0]) && args[0].some((a) => /__proto__/.test(String(a)))",
        reason: "prototype-pollution fix: stop merging into built-in prototype keys",
        witnesses: [[attackArg]],
      },
    ];
    const result = await trial(corpseDir, risenDir, surface, exorcisms, {
      seed: 7,
      numRuns: 40,
      callTimeoutMs: 2000,
    });
    // The witness genuinely differs now (side effects), so no witness failure.
    expect(result.witnessFailures ?? []).toEqual([]);
    // The divergence on the attack is advisory-vulnerable (a side effect), so a
    // non-advisory exorcism excuses it: no possession for the attack.
    expect(result.possessions.some((p) => p.fn === "parse")).toBe(false);
  }, 30_000);
});
