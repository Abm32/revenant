'use strict';

// flatten — resurrected for Node.js 22.
//
// Behaviour is preserved exactly from the corpse (flatten@1.0.3):
//   - `depth` defaults to Infinity when it is not a number (e.g. omitted).
//   - `depth === 0` returns a shallow copy for arrays, or the value unchanged
//     for non-arrays.
//   - Otherwise the list is flattened up to `depth` levels using the original
//     reduce/concat algorithm. This intentionally mirrors the corpse rather
//     than delegating to Array.prototype.flat, because native `flat` differs
//     on sparse arrays (it drops holes) and would change observable behaviour.
//   - A non-array `list` with a non-zero depth throws a TypeError, exactly as
//     the corpse does when it calls `list.reduce` on a non-array.
module.exports = function flatten(list, depth) {
  depth = (typeof depth === 'number') ? depth : Infinity;

  if (!depth) {
    if (Array.isArray(list)) {
      return list.map(function (i) { return i; });
    }
    return list;
  }

  return _flatten(list, 1);

  function _flatten(list, d) {
    return list.reduce(function (acc, item) {
      if (Array.isArray(item) && d < depth) {
        return acc.concat(_flatten(item, d + 1));
      } else {
        return acc.concat(item);
      }
    }, []);
  }
};
