// Identical-pair fixture: risen implementation. Behaviourally identical to the
// corpse, so the trial reports zero possessions.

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
