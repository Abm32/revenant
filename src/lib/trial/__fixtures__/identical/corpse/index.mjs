// Identical-pair fixture: corpse implementation.
// A tiny, deterministic, pure module whose exports the trial can exercise.
// The risen copy is byte-identical, so the trial must find zero possessions
// (Property 10; task 9.7 identical pair).

export function add(a, b) {
  return a + b;
}

export function concat(s, t) {
  return String(s) + String(t);
}

export function lengthOf(arr) {
  if (!Array.isArray(arr)) throw new TypeError("expected an array");
  return arr.length;
}
