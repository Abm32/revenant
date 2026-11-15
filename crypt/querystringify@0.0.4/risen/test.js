'use strict';

var test = require('node:test');
var assert = require('node:assert');
var qs = require('./');

test('exposes parse and stringify', function () {
  assert.strictEqual(typeof qs.parse, 'function');
  assert.strictEqual(typeof qs.stringify, 'function');
});

test('parse: basic pairs', function () {
  assert.deepStrictEqual(qs.parse('?foo=bar'), { foo: 'bar' });
  assert.deepStrictEqual(qs.parse('foo=bar'), { foo: 'bar' });
  assert.deepStrictEqual(qs.parse('foo=bar&bar=foo'), { foo: 'bar', bar: 'foo' });
  assert.deepStrictEqual(qs.parse('foo&bar=foo'), { foo: '', bar: 'foo' });
});

test('parse: empty input yields empty object', function () {
  assert.deepStrictEqual(qs.parse(''), {});
});

test('parse: decodes percent escapes', function () {
  assert.deepStrictEqual(qs.parse('foo=b%20ar'), { foo: 'b ar' });
});

test('parse: last value wins for duplicate ordinary keys', function () {
  assert.deepStrictEqual(qs.parse('a=1&a=2'), { a: '2' });
  assert.deepStrictEqual(qs.parse('a=1&b=2&a=9'), { a: '9', b: '2' });
});

test('parse: throws URIError on malformed escape', function () {
  assert.throws(function () { qs.parse('%'); }, URIError);
});

test('parse: does not override built-in properties (GHSA-hxcm-v35h-mg2x)', function () {
  var result = qs.parse('toString=x&valueOf=y&hasOwnProperty=z');
  assert.strictEqual(typeof result.toString, 'function');
  assert.strictEqual(typeof result.valueOf, 'function');
  assert.strictEqual(typeof result.hasOwnProperty, 'function');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(result, 'toString'), false);
});

test('parse: __proto__ string value does not pollute prototype', function () {
  var result = qs.parse('__proto__=polluted');
  assert.strictEqual(Object.getPrototypeOf(result), Object.prototype);
  assert.strictEqual(({}).polluted, undefined);
});

test('stringify: basic and prefix behaviour', function () {
  assert.strictEqual(qs.stringify({ foo: 'bar' }), 'foo=bar');
  assert.strictEqual(qs.stringify({ foo: 'bar' }, true), '?foo=bar');
  assert.strictEqual(qs.stringify({ foo: 'bar' }, '&'), '&foo=bar');
  assert.strictEqual(qs.stringify({}), '');
});
