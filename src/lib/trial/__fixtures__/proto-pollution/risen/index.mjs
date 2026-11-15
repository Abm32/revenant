// Prototype-pollution fixture: risen implementation (revenant-hardening task
// 19.6, Requirement 18). Same public behaviour as the corpse on ordinary
// inputs and the same RETURN VALUE on an attack input, but it refuses to walk
// into built-in prototype keys, so it makes no side effect on
// `Object.prototype`. The trial sees the difference only because the outcome
// now carries side effects.

const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);

export function parse(args) {
  const out = {};
  for (const arg of Array.isArray(args) ? args : []) {
    const m = /^--([^=]+)=(.*)$/.exec(String(arg));
    if (!m) continue;
    const path = m[1].split(".");
    if (path.some((k) => FORBIDDEN.has(k))) continue; // guard: skip the attack
    let node = out;
    for (let i = 0; i < path.length - 1; i++) {
      const key = path[i];
      if (typeof node[key] !== "object" || node[key] === null) {
        Object.defineProperty(node, key, { value: {}, writable: true, enumerable: true, configurable: true });
      }
      node = node[key];
    }
    node[path[path.length - 1]] = m[2];
  }
  return out;
}

export function extend(target, source) {
  for (const key in source) {
    if (FORBIDDEN.has(key)) continue; // guard: never merge a prototype key
    if (typeof source[key] === "object" && source[key] !== null) {
      if (typeof target[key] !== "object" || target[key] === null) target[key] = {};
      extend(target[key], source[key]);
    } else {
      target[key] = source[key];
    }
  }
  return target;
}
