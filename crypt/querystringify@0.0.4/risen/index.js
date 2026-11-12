'use strict';

var has = Object.prototype.hasOwnProperty;

/**
 * Simple query string parser.
 *
 * @param {String} query The query string that needs to be parsed.
 * @returns {Object}
 * @api public
 */
function querystring(query) {
  var parser = /([^=?&]+)=?([^&]*)/g
    , result = {}
    , part;

  //
  // Little nifty parsing hack, leverage the fact that RegExp.exec increments
  // the lastIndex property so we can continue executing this loop until we've
  // parsed all results.
  //
  while (part = parser.exec(query)) {
    var key = decodeURIComponent(part[1])
      , value = decodeURIComponent(part[2]);

    //
    // Prevent overriding of built-in / inherited properties. This ensures that
    // methods like `toString`, `valueOf`, `hasOwnProperty`, `constructor` or
    // `__proto__` cannot be overridden by a malicious query string.
    //
    // Security fix for GHSA-hxcm-v35h-mg2x (Prototype Pollution), modelled on
    // querystringify@2.0.0. The advisory is specifically about *overriding
    // built-in properties* of the result object. A key is dangerous exactly
    // when it is not yet an own property of `result` but still resolves on the
    // prototype chain (`key in result`) — i.e. it names an inherited built-in
    // such as `toString` or the special `__proto__` setter. We skip only those
    // keys. Ordinary keys (including `prototype`, which is not inherited by a
    // plain object) are assigned normally, so last-write-wins semantics for
    // duplicate ordinary keys (e.g. `a=1&a=2` -> `{ a: "2" }`) are preserved
    // exactly as in the corpse. Upstream 2.0.0 used a broader `key in result`
    // guard that also flipped duplicate ordinary keys to first-write-wins; that
    // is an unrelated behaviour change the advisory does not require, so it is
    // deliberately NOT ported.
    //
    if (!has.call(result, key) && (key in result)) continue;
    result[key] = value;
  }

  return result;
}

/**
 * Transform a query string to an object.
 *
 * @param {Object} obj Object that should be transformed.
 * @param {String} prefix Optional prefix.
 * @returns {String}
 * @api public
 */
function querystringify(obj, prefix) {
  prefix = prefix || '';

  var pairs = [];

  //
  // Optionally prefix with a '?' if needed
  //
  if ('string' !== typeof prefix) prefix = '?';

  for (var key in obj) {
    if (has.call(obj, key)) {
      pairs.push(encodeURIComponent(key) +'='+ encodeURIComponent(obj[key]));
    }
  }

  return pairs.length ? prefix + pairs.join('&') : '';
}

//
// Expose the module.
//
exports.stringify = querystringify;
exports.parse = querystring;
