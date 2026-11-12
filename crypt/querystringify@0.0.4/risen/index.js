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
  for (; part = parser.exec(query);) {
    var key = decodeURIComponent(part[1])
      , value = decodeURIComponent(part[2]);

    //
    // Security fix for GHSA-hxcm-v35h-mg2x (Prototype Pollution). A plain
    // bracket assignment `result[key] = value` invokes the `__proto__`
    // accessor when `key === '__proto__'`, which both silently drops the
    // entry and exposes the result object's prototype chain to tampering.
    // We assign `__proto__` as an ordinary own, enumerable data property via
    // `Object.defineProperty`, so the key is captured as plain data and the
    // prototype can never be manipulated. All other keys keep the original
    // bracket-assignment behaviour, so output is unchanged except for inputs
    // that parse to a literal `__proto__` key (see exorcisms.json).
    //
    if ('__proto__' === key) {
      Object.defineProperty(result, key, {
        value: value,
        writable: true,
        enumerable: true,
        configurable: true
      });
    } else {
      result[key] = value;
    }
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
