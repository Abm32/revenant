// Example tests for the pure trial classifier (task 9.1).
// Requirement 7.3, 7.4, 7.5.

import { describe, expect, it } from "vitest";
import { classify, outcomesAgree } from "./diff";
import type { Outcome } from "./types";

const ret = (value: unknown): Outcome => ({ kind: "return", value });
const thrown = (errorClass: string, message = ""): Outcome => ({
  kind: "throw",
  errorClass,
  message,
});
const timeout: Outcome = { kind: "timeout" };
const crash: Outcome = { kind: "crash", message: "exited" };

describe("outcomesAgree (Requirement 7.3)", () => {
  it("agrees on deeply-equal return values", () => {
    expect(outcomesAgree(ret({ a: [1, 2] }), ret({ a: [1, 2] }))).toBe(true);
    expect(outcomesAgree(ret(0), ret(0))).toBe(true);
  });

  it("distinguishes different return values", () => {
    expect(outcomesAgree(ret(1), ret(2))).toBe(false);
    expect(outcomesAgree(ret({ a: 1 }), ret({ a: 2 }))).toBe(false);
  });

  it("agrees on errors of the same class regardless of message", () => {
    expect(outcomesAgree(thrown("TypeError", "x"), thrown("TypeError", "y"))).toBe(true);
  });

  it("distinguishes errors of different classes", () => {
    expect(outcomesAgree(thrown("TypeError"), thrown("RangeError"))).toBe(false);
  });

  it("does not let a return agree with a throw", () => {
    expect(outcomesAgree(ret(undefined), thrown("Error"))).toBe(false);
  });

  it("agrees timeout with timeout and crash with crash only", () => {
    expect(outcomesAgree(timeout, timeout)).toBe(true);
    expect(outcomesAgree(crash, crash)).toBe(true);
    expect(outcomesAgree(timeout, crash)).toBe(false);
    expect(outcomesAgree(timeout, ret(1))).toBe(false);
  });
});

describe("classify (Requirement 7.3-7.5)", () => {
  it("returns agree when outcomes agree, with or without an exorcism", () => {
    expect(classify(ret(1), ret(1))).toBe("agree");
    expect(classify(ret(1), ret(1), true)).toBe("agree");
  });

  it("returns possession for an undeclared difference", () => {
    expect(classify(ret(1), ret(2))).toBe("possession");
    expect(classify(ret(1), ret(2), false)).toBe("possession");
  });

  it("returns exorcised for a declared difference", () => {
    expect(classify(ret(1), ret(2), true)).toBe("exorcised");
    expect(classify(thrown("Error"), ret(0), true)).toBe("exorcised");
  });
});
