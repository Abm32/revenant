'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var qs = require('./index.js');

test('exposes stringify and parse', function () {
  assert.equal(typeof qs.stringify, 'function');
  assert.equal(typeof qs.parse, 'function');
  assert.equal(qs.parse.length, 1);
  assert.equal(qs.stringify.length, 2);
});

test('parse: well-formed pairs are URL-decoded', function () {
  assert.deepEqual(qs.parse('foo=bar&baz=qux'), { foo: 'bar', baz: 'qux' });
  assert.deepEqual(qs.parse('x=%20%2B&y=a%2Bb'), { x: ' +', y: 'a+b' });
});

test('parse: ignores a leading question mark', function () {
  assert.deepEqual(qs.parse('?foo=bar&baz=qux'), { foo: 'bar', baz: 'qux' });
});

test('parse: missing or empty values become empty strings', function () {
  assert.deepEqual(qs.parse('a&b=&=c&d'), { a: '', b: '', c: '', d: '' });
});

test('parse: empty input yields an empty object', function () {
  assert.deepEqual(qs.parse(''), {});
});

test('parse: throws URIError on malformed percent-encoding', function () {
  assert.throws(function () { qs.parse('bad=%'); }, URIError);
});

test('stringify: serializes own enumerable properties, URL-encoded', function () {
  assert.equal(qs.stringify({ a: 1, b: 'c d', c: 'x+y' }), 'a=1&b=c%20d&c=x%2By');
});

test('stringify: omitted or falsy prefix adds no prefix', function () {
  assert.equal(qs.stringify({ a: 1 }), 'a=1');
  assert.equal(qs.stringify({ a: 1 }, ''), 'a=1');
});

test('stringify: string prefix is prepended to non-empty output', function () {
  assert.equal(qs.stringify({ a: 1 }, '?'), '?a=1');
  assert.equal(qs.stringify({ a: 1 }, '#'), '#a=1');
});

test('stringify: non-string truthy prefix is coerced to "?"', function () {
  assert.equal(qs.stringify({ a: 1 }, 123), '?a=1');
});

test('stringify: object with no own enumerable props yields empty string', function () {
  assert.equal(qs.stringify({}), '');
  assert.equal(qs.stringify({}, '?'), '');
});

test('stringify: inherited properties are skipped', function () {
  var base = { inherited: 'nope' };
  var obj = Object.create(base);
  obj.own = 'yes';
  assert.equal(qs.stringify(obj), 'own=yes');
});

test('stringify: throws URIError on unpaired UTF-16 surrogate', function () {
  assert.throws(function () { qs.stringify({ a: '\uD800' }); }, URIError);
});

test('round-trip: stringify then parse recovers simple values', function () {
  var input = { name: 'ada', note: 'hello world', sym: 'a+b' };
  assert.deepEqual(qs.parse(qs.stringify(input)), input);
});

//
// Security: GHSA-hxcm-v35h-mg2x (Prototype Pollution).
//
test('parse: does not pollute Object.prototype via __proto__', function () {
  qs.parse('__proto__=polluted');
  assert.equal({}.polluted, undefined);
  var fresh = qs.parse('__proto__[x]=y');
  assert.equal({}.x, undefined);
  assert.ok(typeof fresh === 'object');
});

test('parse: result keeps a clean, intact prototype', function () {
  var r = qs.parse('__proto__=evil&a=b');
  assert.equal(Object.getPrototypeOf(r), Object.prototype);
  assert.equal(typeof ({}).hasOwnProperty, 'function');
});

test('parse: a __proto__ key never becomes an own property', function () {
  var r = qs.parse('__proto__=x&a=b');
  assert.equal(Object.prototype.hasOwnProperty.call(r, '__proto__'), false);
  assert.deepEqual(r, { a: 'b' });
});

test('parse: percent-encoded __proto__ is skipped, not captured', function () {
  var r = qs.parse('%5F%5Fproto%5F%5F=encoded');
  assert.equal(Object.prototype.hasOwnProperty.call(r, '__proto__'), false);
  assert.deepEqual(Object.keys(r), []);
  assert.equal({}.encoded, undefined);
});

test('parse: built-in Object.prototype keys cannot be overridden', function () {
  //
  // Every inherited property name satisfies `key in result`, so the ported
  // 2.0.0 guard skips it: the result gains no own key and the inherited
  // method is untouched.
  //
  ['toString', 'valueOf', 'hasOwnProperty', 'constructor',
   'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString'].forEach(function (name) {
    var r = qs.parse(name + '=evil');
    assert.equal(Object.prototype.hasOwnProperty.call(r, name), false);
    assert.deepEqual(Object.keys(r), []);
    assert.equal(typeof r[name], 'function');
  });
});

test('parse: a benign key next to a built-in key still survives', function () {
  assert.deepEqual(qs.parse('a=b&toString=evil&c=d'), { a: 'b', c: 'd' });
});

test('parse: __proto__ as a value (not a key) is unaffected', function () {
  assert.deepEqual(qs.parse('x=__proto__'), { x: '__proto__' });
});

//
// Ported 2.0.0 decode/first-wins behaviour (bundled with the security fix).
//
test('parse: a "+" in a key or value decodes to a space', function () {
  assert.deepEqual(qs.parse('a=b+c'), { a: 'b c' });
  assert.deepEqual(qs.parse('key=a+b+c'), { key: 'a b c' });
  // A percent-encoded plus (%2B) stays a literal plus, since the "+"-to-space
  // replacement runs on the raw match before decoding.
  assert.deepEqual(qs.parse('sp%2B=no+yes'), { 'sp+': 'no yes' });
});

test('parse: duplicate keys keep the first occurrence', function () {
  assert.deepEqual(qs.parse('x=1&x=2'), { x: '1' });
});
