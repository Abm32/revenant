// Non-deterministic fixture: corpse implementation
// (revenant-hardening task 6.2, Property 5).
//
// `pure` is deterministic and must pass the self-agreement check. `flaky` reads
// a fresh random number on every call, so calling it twice with the same input
// disagrees with itself: the self-agreement check must mark it non-deterministic
// and the trial must never count it as verified (Requirement 5.2, 5.3).

export function pure(a) {
  return a * 2;
}

export function flaky(_a) {
  return Math.random();
}
