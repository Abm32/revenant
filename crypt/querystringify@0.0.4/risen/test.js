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
