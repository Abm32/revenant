// Seeded-difference fixture: risen implementation (task 9.7).
// `add` matches the corpse. `clamp` now floors negatives at 0 — an undeclared
// behavioural change, so the trial records a possession. `greet` returns a
// friendlier string — a declared change, covered by exorcisms.json, so the
// trial records it as exorcised, not a possession.

export function add(a, b) {
  return a + b;
}

export function clamp(n) {
  // Risen: clamps negatives to 0 (undeclared difference -> possession).
  return n < 0 ? 0 : n;
}

export function greet(name) {
  // Risen: warmer greeting (declared difference -> exorcism).
  return "hello " + String(name);
}
