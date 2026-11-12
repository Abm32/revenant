'use strict';

//
// Test suite for the risen querystringify.
//
// There was no `test.js` in the corpse directory (the autopsy records that the
// published README and test.js were absent from the unpacked corpse), so these
// tests are written fresh from the corpse's observed behaviour (autopsy.md) plus
// the ported security fix for GHSA-hxcm-v35h-mg2x. They are run with Node.js's
// built-in test runner (`node --test`) so no third-party dev dependency is
// required on Node 22.
//
var test = require('node:test');
var assert = require('node:assert');
var qs = require('./index.js');

test('exposes parse and stringify', function () {
  assert.strictEqual(typeof qs.parse, 'function');
  assert.strictEqual(typeof qs.stringify, 'function');
});

test('parse: empty string -> empty object', function () {
  assert.deepStrictEqual(qs.parse(''), {});
});

test('parse: simple pair', function () {
  assert.deepStrictEqual(qs.parse('foo=bar'), { foo: 'bar' });
});

test('parse: key without value -> empty string', function () {
  assert.deepStrictEqual(qs.parse('foo'), { foo: '' });
});

test('parse: ignores a leading ?', function () {
  assert.deepStrictEqual(qs.parse('?foo=bar'), { foo: 'bar' });
});

test('parse: multiple pairs', function () {
  assert.deepStrictEqual(qs.parse('a=b&c=d'), { a: 'b', c: 'd' });
});

test('parse: decodes percent sequences', function () {
  assert.deepStrictEqual(qs.parse('x=%20'), { x: ' ' });
});

test('parse: does NOT convert + to space (corpse behaviour preserved)', function () {
  assert.deepStrictEqual(qs.parse('a=b+c'), { a: 'b+c' });
});

test('parse: duplicate ordinary key is last-write-wins (corpse behaviour preserved)', function () {
  assert.deepStrictEqual(qs.parse('a=1&a=2'), { a: '2' });
});

test('parse: throws URIError on malformed percent sequence', function () {
  assert.throws(function () { qs.parse('%E0%A4%A=x'); }, URIError);
});

//
// Security: GHSA-hxcm-v35h-mg2x prototype pollution guard.
//
test('parse: does not override built-in toString', function () {
  var result = qs.parse('toString=evil');
  assert.strictEqual(typeof result.toString, 'function');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(result, 'toString'), false);
});

test('parse: does not override built-in hasOwnProperty / valueOf / constructor', function () {
  ['hasOwnProperty=1', 'valueOf=2', 'constructor=3', 'isPrototypeOf=4',
   'propertyIsEnumerable=5', 'toLocaleString=6'].forEach(function (q) {
    var key = q.split('=')[0];
    var result = qs.parse(q);
    assert.strictEqual(Object.prototype.hasOwnProperty.call(result, key), false);
  });
});

test('parse: ordinary keys still win over a later built-in attempt', function () {
  assert.deepStrictEqual(qs.parse('foo=bar&toString=evil'), { foo: 'bar' });
});

test('parse: prototype (not inherited by a plain object) is an ordinary key', function () {
  assert.deepStrictEqual(qs.parse('prototype=5'), { prototype: '5' });
});

//
// stringify
//
test('stringify: object without prefix', function () {
  assert.strictEqual(qs.stringify({ foo: 'bar' }), 'foo=bar');
});

test('stringify: multiple keys', function () {
  assert.strictEqual(qs.stringify({ a: 1, b: 2 }), 'a=1&b=2');
});

test('stringify: empty object -> empty string', function () {
  assert.strictEqual(qs.stringify({}), '');
});

test('stringify: null / undefined -> empty string', function () {
  assert.strictEqual(qs.stringify(null), '');
  assert.strictEqual(qs.stringify(undefined), '');
});

test('stringify: string prefix is prepended', function () {
  assert.strictEqual(qs.stringify({ foo: 'bar' }, '?'), '?foo=bar');
});

test('stringify: truthy non-string prefix becomes ?', function () {
  assert.strictEqual(qs.stringify({ foo: 'bar' }, 123), '?foo=bar');
});

test('stringify: encodes characters that need encoding', function () {
  assert.strictEqual(qs.stringify({ x: 'a b' }), 'x=a%20b');
});

test('stringify: skips inherited (prototype-chain) properties', function () {
  function Parent() {}
  Parent.prototype.inherited = 'nope';
  var obj = new Parent();
  obj.own = 'yes';
  assert.strictEqual(qs.stringify(obj), 'own=yes');
});
