// Prototype-pollution fixture: corpse implementation (revenant-hardening task
// 19.6, Requirement 18). Models a minimist/deep-extend-style parser that merges
// a `--__proto__.key=value` style argument into a result object WITHOUT
// guarding the `__proto__` key, so it pollutes `Object.prototype` as a side
// effect while returning an ordinary-looking object. The risen copy guards the
// key and so returns the same value but makes no side effect — a difference the
// trial can only see once it observes side effects on built-in prototypes.

export function parse(args) {
  const out = {};
  for (const arg of Array.isArray(args) ? args : []) {
    const m = /^--([^=]+)=(.*)$/.exec(String(arg));
    if (!m) continue;
    const path = m[1].split(".");
    let node = out;
    for (let i = 0; i < path.length - 1; i++) {
      const key = path[i];
      // VULNERABLE: no `__proto__` guard, so `node[key]` walks into the
      // prototype chain and the final assignment lands on Object.prototype.
      if (typeof node[key] !== "object" || node[key] === null) node[key] = {};
      node = node[key];
    }
    node[path[path.length - 1]] = m[2];
  }
  return out;
}

// A second export that merges a source object into a target, also unguarded.
export function extend(target, source) {
  for (const key in source) {
    if (typeof source[key] === "object" && source[key] !== null) {
      if (typeof target[key] !== "object" || target[key] === null) target[key] = {};
      extend(target[key], source[key]);
    } else {
      target[key] = source[key];
    }
  }
  return target;
}
