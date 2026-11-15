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

  while (part = parser.exec(query)) {
    var key = decodeURIComponent(part[1])
      , value = decodeURIComponent(part[2]);

    //
    // Prevent prototype pollution (GHSA-hxcm-v35h-mg2x). A malicious query
    // string can carry keys such as `toString`, `valueOf`, `hasOwnProperty`
    // or `constructor` that resolve to built-in properties inherited from
    // `Object.prototype`. Writing `result[key] = value` for such a key would
    // override the built-in with an attacker-controlled own property.
    //
    // Skip assignment only when the key is NOT already one of our own keys
    // and yet still resolves on the result (i.e. it is an inherited built-in).
    // Ordinary keys keep the original "last value wins" behaviour, because an
    // already-assigned key is an own property and passes the guard.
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
