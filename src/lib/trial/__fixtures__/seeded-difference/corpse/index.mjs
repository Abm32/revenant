// Seeded-difference fixture: corpse implementation (task 9.7).
// `add` agrees with the risen copy. `clamp` differs (the risen clamps negative
// inputs to 0) with no declared exorcism, so it is a possession. `greet`
// differs too, but the risen declares an exorcism for it, so it is exorcised.

export function add(a, b) {
  return a + b;
}

export function clamp(n) {
  // Corpse: returns the number unchanged.
  return n;
}

export function greet(name) {
  // Corpse: terse greeting.
  return "hi " + String(name);
}
