// Non-deterministic fixture: risen copy (byte-identical behaviour to the
// corpse). The self-agreement check must drop `flaky` before the corpse-vs-
// risen comparison, so the trial counts only `pure` as verified
// (revenant-hardening task 6.2, Property 5).

export function pure(a) {
  return a * 2;
}

export function flaky(_a) {
  return Math.random();
}
